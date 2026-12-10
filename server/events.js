// Campus events. Anyone can organise one; an event can belong to a group,
// and then only that group's active members see it. Members RSVP as going or
// interested. Only the organiser edits; the organiser or an admin deletes.
import { pool } from './db.js'
import { createNotification } from './notifications.js'
import { parseId } from './validation.js'

const RSVP_STATUSES = new Set(['going', 'interested'])
const MAX_AHEAD_MS = 2 * 365 * 24 * 60 * 60 * 1000
// A little slack so an event created "now" from a slow form still passes.
const PAST_SLACK_MS = 5 * 60 * 1000

function fail(res, status, error) {
  return res.status(status).json({ error })
}

const clean = (value) => String(value ?? '').trim()

function parseTime(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

// Validates the editable fields. `existing` is the stored event when
// editing: its start may stay in the past, but a new start may not.
function readEventInput(body, existing = null) {
  const title = clean(body?.title).replace(/\s+/g, ' ')
  const description = clean(body?.description)
  const location = clean(body?.location)
  const startsAt = parseTime(body?.startsAt)
  const endsAt = parseTime(body?.endsAt)

  if (title.length < 3 || title.length > 120) return { error: 'Event title must be 3–120 characters.' }
  if (description.length > 1000) return { error: 'Keep the description under 1000 characters.' }
  if (location.length > 120) return { error: 'Keep the location under 120 characters.' }
  if (!startsAt) return { error: 'Pick a valid start date and time.' }
  if (endsAt === undefined) return { error: 'Pick a valid end date and time.' }

  const now = Date.now()
  const startChanged = !existing || existing.starts_at.getTime() !== startsAt.getTime()
  if (startChanged && startsAt.getTime() < now - PAST_SLACK_MS) {
    return { error: 'The event must start in the future.' }
  }
  if (startsAt.getTime() > now + MAX_AHEAD_MS) return { error: 'Events can be planned up to two years ahead.' }
  if (endsAt && endsAt.getTime() <= startsAt.getTime()) return { error: 'The event must end after it starts.' }

  return {
    title,
    description: description || null,
    location: location || null,
    startsAt,
    endsAt: endsAt || null,
  }
}

// Visible to the viewer ($1): campus events, and group events of groups
// they are an active member of.
const VISIBLE = `(e.group_id IS NULL OR EXISTS (
  SELECT 1 FROM group_members gm
  WHERE gm.group_id = e.group_id AND gm.user_id = $1 AND gm.status = 'active'
))`

const EVENT_COLUMNS = `
  e.id, e.title, e.description, e.location, e.starts_at, e.ends_at,
  e.created_at, e.updated_at, e.group_id, e.organizer_id,
  u.name AS organizer_name, u.role AS organizer_role,
  g.name AS group_name,
  (SELECT COUNT(*)::int FROM event_attendees a WHERE a.event_id = e.id AND a.status = 'going') AS going_count,
  (SELECT COUNT(*)::int FROM event_attendees a WHERE a.event_id = e.id AND a.status = 'interested') AS interested_count,
  (SELECT a.status FROM event_attendees a WHERE a.event_id = e.id AND a.user_id = $1) AS my_status`

const EVENT_FROM = `
  FROM events e
  JOIN users u ON u.id = e.organizer_id
  LEFT JOIN groups g ON g.id = e.group_id`

function shapeEvent(row) {
  const endsOrStarts = row.ends_at || row.starts_at
  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    location: row.location || '',
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isPast: new Date(endsOrStarts).getTime() < Date.now(),
    group: row.group_id ? { id: row.group_id, name: row.group_name } : null,
    organizer: { id: row.organizer_id, name: row.organizer_name, role: row.organizer_role },
    goingCount: row.going_count,
    interestedCount: row.interested_count,
    myStatus: row.my_status && row.my_status !== 'declined' ? row.my_status : null,
  }
}

async function loadVisibleEvent(eventId, viewerId) {
  const { rows } = await pool.query(
    `SELECT ${EVENT_COLUMNS} ${EVENT_FROM} WHERE e.id = $2 AND ${VISIBLE}`,
    [viewerId, eventId],
  )
  return rows[0] || null
}

async function eventWithAttendees(row, viewerId) {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.role, a.status
     FROM event_attendees a
     JOIN users u ON u.id = a.user_id
     WHERE a.event_id = $1 AND a.status IN ('going', 'interested')
     ORDER BY (a.status = 'going') DESC, a.created_at ASC
     LIMIT 200`,
    [row.id],
  )
  return {
    ...shapeEvent(row),
    canEdit: String(row.organizer_id) === String(viewerId),
    attendees: rows.map((r) => ({ id: r.id, name: r.name, role: r.role, status: r.status })),
  }
}

export function registerEventRoutes(app, { route, requireAuth, writeLimiter }) {
  // ?scope=upcoming (default, soonest first) | past (latest first)
  // ?groupId= only that group's events. ?limit= & ?offset= page the list.
  app.get('/api/events', requireAuth, route(async (req, res) => {
    const scope = req.query.scope === 'past' ? 'past' : 'upcoming'
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20))
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0)
    const params = [req.user.id]
    const filters = [VISIBLE]
    filters.push(
      scope === 'past'
        ? 'COALESCE(e.ends_at, e.starts_at) < now()'
        : 'COALESCE(e.ends_at, e.starts_at) >= now()',
    )
    if (req.query.groupId) {
      const groupId = parseId(req.query.groupId)
      if (!groupId) return fail(res, 400, 'That group id is invalid.')
      params.push(groupId)
      filters.push(`e.group_id = $${params.length}`)
    }
    if (req.query.mine === '1') {
      filters.push(`(e.organizer_id = $1 OR EXISTS (
        SELECT 1 FROM event_attendees a
        WHERE a.event_id = e.id AND a.user_id = $1 AND a.status IN ('going', 'interested')))`)
    }
    params.push(limit + 1, offset)
    const { rows } = await pool.query(
      `SELECT ${EVENT_COLUMNS} ${EVENT_FROM}
       WHERE ${filters.join(' AND ')}
       ORDER BY e.starts_at ${scope === 'past' ? 'DESC' : 'ASC'}, e.id ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    )
    const hasMore = rows.length > limit
    res.json({ events: (hasMore ? rows.slice(0, limit) : rows).map(shapeEvent), hasMore })
  }))

  app.get('/api/events/:id', requireAuth, route(async (req, res) => {
    const eventId = parseId(req.params.id)
    if (!eventId) return fail(res, 400, 'That event id is invalid.')
    const row = await loadVisibleEvent(eventId, req.user.id)
    if (!row) return fail(res, 404, 'That event no longer exists or is not visible to you.')
    res.json({ event: await eventWithAttendees(row, req.user.id) })
  }))

  app.post('/api/events', writeLimiter, requireAuth, route(async (req, res) => {
    const input = readEventInput(req.body)
    if (input.error) return fail(res, 400, input.error)

    let groupId = null
    if (req.body?.groupId) {
      groupId = parseId(req.body.groupId)
      if (!groupId) return fail(res, 400, 'That group id is invalid.')
      const { rows } = await pool.query(
        `SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2 AND status = 'active'`,
        [groupId, req.user.id],
      )
      if (!rows[0]) return fail(res, 403, 'You can only add events to groups you are a member of.')
    }

    const { rows } = await pool.query(
      `INSERT INTO events (organizer_id, group_id, title, description, location, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [req.user.id, groupId, input.title, input.description, input.location, input.startsAt, input.endsAt],
    )
    const row = await loadVisibleEvent(rows[0].id, req.user.id)
    res.status(201).json({ event: await eventWithAttendees(row, req.user.id) })
  }))

  app.put('/api/events/:id', writeLimiter, requireAuth, route(async (req, res) => {
    const eventId = parseId(req.params.id)
    if (!eventId) return fail(res, 400, 'That event id is invalid.')
    const existing = await loadVisibleEvent(eventId, req.user.id)
    if (!existing) return fail(res, 404, 'That event no longer exists.')
    if (String(existing.organizer_id) !== String(req.user.id)) {
      return fail(res, 403, 'Only the organiser can edit this event.')
    }
    const input = readEventInput(req.body, existing)
    if (input.error) return fail(res, 400, input.error)

    await pool.query(
      `UPDATE events
       SET title = $1, description = $2, location = $3, starts_at = $4, ends_at = $5, updated_at = now()
       WHERE id = $6`,
      [input.title, input.description, input.location, input.startsAt, input.endsAt, eventId],
    )
    const row = await loadVisibleEvent(eventId, req.user.id)
    res.json({ event: await eventWithAttendees(row, req.user.id) })
  }))

  // Attendees hear that it was cancelled before the event and its RSVPs go.
  app.delete('/api/events/:id', writeLimiter, requireAuth, route(async (req, res) => {
    const eventId = parseId(req.params.id)
    if (!eventId) return fail(res, 400, 'That event id is invalid.')
    const isAdmin = req.user.role === 'admin'
    const { rows } = await pool.query('SELECT id, title, organizer_id, starts_at, ends_at FROM events WHERE id = $1', [eventId])
    const event = rows[0]
    if (!event) return fail(res, 404, 'That event no longer exists.')
    if (!isAdmin && String(event.organizer_id) !== String(req.user.id)) {
      return fail(res, 403, 'Only the organiser can delete this event.')
    }

    const stillAhead = new Date(event.ends_at || event.starts_at).getTime() >= Date.now()
    if (stillAhead) {
      await pool.query(
        `INSERT INTO notifications (user_id, kind, subject_id, payload)
         SELECT a.user_id, 'event_cancelled', $1::bigint,
                jsonb_build_object('actorName', $3::text, 'title', $4::text)
         FROM event_attendees a
         WHERE a.event_id = $1 AND a.user_id <> $2 AND a.status IN ('going', 'interested')`,
        [eventId, event.organizer_id, req.user.name, event.title],
      )
    }
    await pool.query(`DELETE FROM notifications WHERE kind = 'event_going' AND subject_id = $1`, [eventId])
    await pool.query('DELETE FROM events WHERE id = $1', [eventId])
    res.json({ ok: true })
  }))

  // { status: 'going' | 'interested' | null } — null withdraws the RSVP.
  app.post('/api/events/:id/rsvp', writeLimiter, requireAuth, route(async (req, res) => {
    const eventId = parseId(req.params.id)
    if (!eventId) return fail(res, 400, 'That event id is invalid.')
    const status = req.body?.status ?? null
    if (status !== null && !RSVP_STATUSES.has(status)) {
      return fail(res, 400, 'Status must be going, interested or empty.')
    }
    const row = await loadVisibleEvent(eventId, req.user.id)
    if (!row) return fail(res, 404, 'That event no longer exists.')
    if (shapeEvent(row).isPast) return fail(res, 409, 'This event has already ended.')

    if (status === null) {
      await pool.query('DELETE FROM event_attendees WHERE event_id = $1 AND user_id = $2', [eventId, req.user.id])
    } else {
      await pool.query(
        `INSERT INTO event_attendees (event_id, user_id, status) VALUES ($1, $2, $3)
         ON CONFLICT (event_id, user_id) DO UPDATE SET status = EXCLUDED.status`,
        [eventId, req.user.id, status],
      )
    }

    // Tell the organiser the first time each person says they are going.
    if (status === 'going' && String(row.organizer_id) !== String(req.user.id)) {
      const { rows: already } = await pool.query(
        `SELECT 1 FROM notifications
         WHERE user_id = $1 AND kind = 'event_going' AND subject_id = $2 AND payload->>'actorId' = $3
         LIMIT 1`,
        [row.organizer_id, eventId, String(req.user.id)],
      )
      if (!already[0]) {
        await createNotification({
          userId: row.organizer_id,
          kind: 'event_going',
          subjectId: eventId,
          payload: { actorName: req.user.name, actorId: String(req.user.id), title: row.title },
        })
      }
    }

    const updated = await loadVisibleEvent(eventId, req.user.id)
    res.json({ event: await eventWithAttendees(updated, req.user.id) })
  }))
}
