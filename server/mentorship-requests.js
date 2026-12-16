import { query, transaction } from './db.js'
import { mentorEligibility, syncProfileAvailability } from './mentorship-availability.js'
import { checkSlot, invalidSession, lockParticipants, notifyConfirmedBooking, reserveSlot, sessionDetails, unavailableSlot } from './mentorship-bookings.js'
import { createNotification } from './notifications.js'
import { asString, parseId } from './validation.js'

const detailsQuery = `
  SELECT r.*, student.name AS student_name, student.campus AS student_campus,
         expert.name AS expert_name, expert.campus AS expert_campus,
         b.id AS booking_id, b.slot_id, b.title, b.description, b.modes,
         d.session_date, s.starts_at, s.ends_at,
         CASE WHEN r.status = 'pending' AND s.starts_at <= clock_timestamp()
              THEN 'expired' ELSE r.status END AS effective_status
  FROM requests r
  JOIN users student ON student.id = r.student_id
  JOIN users expert ON expert.id = r.expert_id
  LEFT JOIN mentorship_bookings b ON b.request_id = r.id
  LEFT JOIN mentorship_slots s ON s.id = b.slot_id
  LEFT JOIN mentorship_days d ON d.id = s.day_id
`

function shapeRequest(row) {
  return {
    id: row.id,
    message: row.message,
    status: row.effective_status,
    createdAt: row.created_at,
    student: { id: row.student_id, name: row.student_name, campus: row.student_campus },
    expert: { id: row.expert_id, name: row.expert_name, campus: row.expert_campus },
    session: row.booking_id ? {
      bookingId: row.booking_id, slotId: row.slot_id, date: row.session_date,
      startsAt: row.starts_at, endsAt: row.ends_at, title: row.title,
      description: row.description, modes: row.modes,
    } : null,
  }
}

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function reject(status, message) {
  throw new RequestError(status, message)
}

function requestWrite(route, action, status = 200) {
  return route(async (req, res) => {
    try {
      const request = await transaction(async (db) => {
        const id = await action(db, req)
        const { rows: [row] } = await db.query(`${detailsQuery} WHERE r.id = $1`, [id])
        return shapeRequest(row)
      })
      res.status(status).json({ request })
    } catch (err) {
      if (!(err instanceof RequestError)) throw err
      res.status(err.status).json({ error: err.message })
    }
  })
}

async function lockRequest(db, req, owner, forbidden) {
  const id = parseId(req.params.id)
  if (!id) reject(400, 'That request id is invalid.')
  const { rows: [initial] } = await db.query('SELECT * FROM requests WHERE id = $1', [id])
  if (!initial) reject(404, 'That request no longer exists.')
  if (initial[owner] !== req.user.id) reject(403, forbidden)
  await lockParticipants(db, initial.expert_id, initial.student_id)
  const { rows: [current] } = await db.query('SELECT * FROM requests WHERE id = $1 FOR UPDATE', [id])
  if (!current) reject(404, 'That request no longer exists.')
  return current
}

async function lockProposal(db, requestId) {
  const { rows: [proposal] } = await db.query(
    `SELECT b.id, b.slot_id, b.title, s.starts_at, d.room_created_at, d.from_profile
     FROM mentorship_bookings b
     JOIN mentorship_slots s ON s.id = b.slot_id JOIN mentorship_days d ON d.id = s.day_id
     WHERE b.request_id = $1 FOR UPDATE OF d`,
    [requestId],
  )
  return proposal
}

async function refreshReleasedSlot(db, mentorId, proposal) {
  if (!proposal?.from_profile) return
  const { rows: [mentor] } = await db.query(
    `SELECT profile_data->'mentorship' AS settings FROM users WHERE id = $1 AND ${mentorEligibility}`, [mentorId],
  )
  await syncProfileAvailability(db, mentorId, mentor?.settings)
}

async function expirePendingRequests(db, learnerId, mentorId) {
  await db.query(
    `UPDATE requests r SET status = 'expired'
     FROM mentorship_bookings b JOIN mentorship_slots s ON s.id = b.slot_id
     WHERE b.request_id = r.id AND r.student_id = $1 AND r.expert_id = $2
       AND r.status = 'pending' AND s.starts_at <= clock_timestamp()`,
    [learnerId, mentorId],
  )
}

async function ensureNoPendingRequest(db, learnerId, mentorId, allowedId = null) {
  await expirePendingRequests(db, learnerId, mentorId)
  const { rowCount } = await db.query(
    `SELECT 1 FROM requests WHERE student_id = $1 AND expert_id = $2
     AND status = 'pending' AND id IS DISTINCT FROM $3::bigint`,
    [learnerId, mentorId, allowedId],
  )
  if (rowCount) reject(409, 'You already have a pending request with this mentor.')
}

async function selectSlot(db, details, mentorId, learnerId, previousId) {
  const { slot, status, message } = await checkSlot(db, details, mentorId, learnerId, previousId)
  if (status) reject(status, message)
  return slot
}

async function holdSlot(db, details, learnerId, requestId, slot) {
  if (!(await reserveSlot(db, details, learnerId, requestId, slot.starts_at))) {
    reject(unavailableSlot.status, unavailableSlot.message)
  }
}

async function createRequest(db, req) {
  const expertId = parseId(req.body?.expertId)
  if (!expertId) reject(400, 'Pick a mentor to request.')
  const learnerId = req.user.id
  if (expertId === learnerId) reject(400, 'You cannot request mentorship from yourself.')
  const wantsSlot = req.body?.slotId != null
  const details = wantsSlot ? sessionDetails(req.body.slotId, req.body) : null
  if (wantsSlot && !details) reject(400, invalidSession)
  const message = details?.description || details?.title || asString(req.body?.message).trim()
  if (!details && message.length < 10) reject(400, 'Add a sentence about what you need help with.')
  if (message.length > 500) reject(400, 'Keep the note under 500 characters.')

  await lockParticipants(db, expertId, learnerId)
  const { rowCount } = await db.query(`SELECT 1 FROM users WHERE id = $1 AND ${mentorEligibility}`, [expertId])
  if (!rowCount) reject(404, 'That mentor could not be found.')
  await ensureNoPendingRequest(db, learnerId, expertId)
  const slot = details && await selectSlot(db, details, expertId, learnerId)
  const { rows: [created] } = await db.query(
    'INSERT INTO requests (student_id, expert_id, message) VALUES ($1, $2, $3) RETURNING id',
    [learnerId, expertId, message],
  )
  if (slot) await holdSlot(db, details, learnerId, created.id, slot)
  await createNotification({
    userId: expertId, kind: 'mentorship_request', subjectId: created.id, payload: { actorName: req.user.name },
  }, db)
  return created.id
}

async function respondToRequest(db, req) {
  const status = asString(req.body?.status)
  if (!['accepted', 'declined'].includes(status)) reject(400, 'Status must be accepted or declined.')
  const row = await lockRequest(db, req, 'expert_id', 'Only the requested mentor can respond.')
  if (row.status !== 'pending') reject(409, 'This request has already been answered.')
  const proposal = await lockProposal(db, row.id)
  if (Object.hasOwn(req.body, 'bookingId') && req.body.bookingId !== (proposal?.id ?? null)) {
    reject(409, 'The learner changed this request. Review the updated slot before responding.')
  }
  if (proposal && +proposal.starts_at <= Date.now()) reject(409, 'The requested slot has already started.')

  const { rowCount } = await db.query(
    `UPDATE requests SET status = $1 WHERE id = $2
       AND ($3::timestamptz IS NULL OR clock_timestamp() < $3)`,
    [status, row.id, proposal?.starts_at ?? null],
  )
  if (!rowCount) reject(409, 'The requested slot has already started.')
  if (proposal) {
    if (status === 'declined') {
      await db.query('DELETE FROM mentorship_bookings WHERE id = $1', [proposal.id])
      await refreshReleasedSlot(db, row.expert_id, proposal)
    } else {
      await notifyConfirmedBooking(db, {
        id: proposal.id, learnerId: row.student_id, title: proposal.title,
        startsAt: proposal.starts_at, roomCreatedAt: proposal.room_created_at,
      })
    }
  } else if (status === 'accepted') {
    // Older requests may already have a direct booking.
    await db.query(
      `WITH scheduled AS (
         SELECT b.id, count(*) OVER () AS matches FROM mentorship_bookings b
         JOIN mentorship_slots s ON s.id = b.slot_id JOIN mentorship_days d ON d.id = s.day_id
         WHERE b.mentee_id = $2 AND d.mentor_id = $3 AND b.request_id IS NULL
           AND s.starts_at >= $4 AND s.ends_at > now()
       )
       UPDATE mentorship_bookings b SET request_id = $1
       FROM scheduled WHERE b.id = scheduled.id AND scheduled.matches = 1`,
      [row.id, row.student_id, row.expert_id, row.created_at],
    )
  }
  await createNotification({
    userId: row.student_id, kind: 'mentorship_response', subjectId: row.id,
    payload: { actorName: req.user.name, status },
  }, db)
  return row.id
}

async function manageRequest(db, req, withdraw) {
  const row = await lockRequest(db, req, 'student_id', 'Only the learner who sent this request can change or withdraw it.')
  if (!['pending', 'accepted'].includes(row.status)) reject(409, 'This request is no longer active.')
  const previous = await lockProposal(db, row.id)
  if (previous && +previous.starts_at <= Date.now()) reject(409, 'The requested slot has already started.')
  let details
  let slot
  if (!withdraw) {
    details = sessionDetails(req.body?.slotId, req.body, previous?.title)
    if (!details) reject(400, invalidSession)
    if (details.id === previous?.slot_id) reject(400, 'Choose a different slot.')
    await ensureNoPendingRequest(db, row.student_id, row.expert_id, row.id)
    slot = await selectSlot(db, details, row.expert_id, row.student_id, previous?.id)
  }
  const { rowCount } = await db.query(
    `UPDATE requests SET status = $1, message = COALESCE($2, message) WHERE id = $3
       AND ($4::timestamptz IS NULL OR clock_timestamp() < $4)`,
    [withdraw ? 'withdrawn' : 'pending', details ? details.description || details.title : null, row.id, previous?.starts_at ?? null],
  )
  if (!rowCount) reject(409, 'The requested slot has already started.')
  if (previous) await db.query('DELETE FROM mentorship_bookings WHERE id = $1', [previous.id])
  if (slot) await holdSlot(db, details, row.student_id, row.id, slot)
  await refreshReleasedSlot(db, row.expert_id, previous)
  await createNotification({
    userId: row.expert_id, kind: withdraw ? 'mentorship_withdrawn' : 'mentorship_slot_changed', subjectId: row.id,
    payload: { actorName: req.user.name },
  }, db)
  return row.id
}

export function registerMentorshipRequestRoutes(app, { route, requireAuth, writeLimiter }) {
  app.get('/api/requests', requireAuth, route(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const [incoming, outgoing] = await Promise.all([
      query(`${detailsQuery} WHERE r.expert_id = $1 ORDER BY r.id DESC`, [req.user.id]),
      query(`${detailsQuery} WHERE r.student_id = $1 ORDER BY r.id DESC`, [req.user.id]),
    ])
    res.json({ incoming: incoming.rows.map(shapeRequest), outgoing: outgoing.rows.map(shapeRequest) })
  }))
  app.post('/api/requests', requireAuth, writeLimiter, requestWrite(route, createRequest, 201))
  app.patch('/api/requests/:id', requireAuth, requestWrite(route, respondToRequest))
  app.patch('/api/requests/:id/slot', requireAuth, writeLimiter, requestWrite(route, (db, req) => manageRequest(db, req, false)))
  app.delete('/api/requests/:id', requireAuth, writeLimiter, requestWrite(route, (db, req) => manageRequest(db, req, true)))
}
