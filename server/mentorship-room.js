import { createHmac, randomUUID } from 'node:crypto'
import { config } from './config.js'
import { query, transaction } from './db.js'
import { lockParticipants, overlapsSessions } from './mentorship-bookings.js'
import { createNotification } from './notifications.js'
import { POST_MEDIA_EXTENSIONS } from './posts/media.js'
import { asString, cleanDataUrl, parseId } from './validation.js'

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const attachmentTypes = new Set(POST_MEDIA_EXTENSIONS.keys())
const attachmentLimit = Math.min(config.maxUploadBytes, 3 * 1024 * 1024)
const maxGuests = 6

function iceServers(booking, userId) {
  const servers = [{ urls: 'stun:stun.l.google.com:19302' }]
  const urls = process.env.MENTORSHIP_TURN_URL?.split(',').map((url) => url.trim()).filter(Boolean)
  const secret = process.env.MENTORSHIP_TURN_SECRET
  if (urls?.length && secret) {
    const username = `${Math.ceil(+booking.day_ends_at / 1000)}:mentorship-${userId}`
    const credential = createHmac('sha1', secret).update(username).digest('base64')
    servers.push({ urls, username, credential })
  }
  return servers
}

async function findBooking(db, req, lock = false) {
  const { rows: [booking] } = await db.query(
    `SELECT b.id, b.title, b.modes, b.mentee_id, b.room_capacity, d.mentor_id, d.room_created_at,
            d.ends_at AS day_ends_at, s.starts_at, COALESCE(b.room_ends_at, s.ends_at) AS ends_at,
            CASE WHEN approved.id IS NOT NULL THEN g.invited_at END AS invited_at
     FROM mentorship_bookings b
     JOIN mentorship_slots s ON s.id = b.slot_id JOIN mentorship_days d ON d.id = s.day_id
     LEFT JOIN requests r ON r.id = b.request_id
     LEFT JOIN mentorship_room_guests g ON g.booking_id = b.id AND g.user_id = $2
     LEFT JOIN requests approved ON approved.id = g.request_id AND approved.status = 'accepted'
     WHERE b.id = $1 AND ($2 IN (b.mentee_id, d.mentor_id) OR approved.id IS NOT NULL)
       AND (r.id IS NULL OR r.status = 'accepted') ${lock ? 'FOR UPDATE OF b' : ''}`,
    [parseId(req.params.id), req.user.id],
  )
  return booking
}

const fail = (status, error) => ({ status, data: { error } })
const ok = (data, status = 200) => ({ status, data })

function accessProblem(booking) {
  const now = Date.now()
  if (!booking) return fail(404, 'That booking could not be found.')
  if (+booking.ends_at <= now) return fail(410, 'This session has ended.')
  if (+booking.starts_at > now) return fail(409, 'Your session has not started.')
  if (!booking.room_created_at) return fail(409, 'The mentor has not opened the room yet.')
  return null
}

async function currentMembers(db, booking, viewerId) {
  const { rows } = await db.query(
    `SELECT m.user_id, m.session_id, m.connection_id, m.media_id, u.name
     FROM mentorship_room_members m JOIN sessions s ON s.id = m.session_id
     JOIN users u ON u.id = m.user_id
     LEFT JOIN mentorship_room_guests g ON g.booking_id = m.booking_id AND g.user_id = m.user_id
     LEFT JOIN requests a ON a.id = g.request_id AND a.status = 'accepted'
     WHERE m.booking_id = $1 AND s.user_id = m.user_id
       AND s.expires_at > EXTRACT(EPOCH FROM clock_timestamp()) * 1000
       AND (m.user_id = $2 OR m.seen_at > clock_timestamp() - interval '20 seconds')
       AND (m.user_id IN ($3, $4) OR a.id IS NOT NULL)
     ORDER BY m.user_id`,
    [booking.id, viewerId, booking.mentor_id, booking.mentee_id],
  )
  return rows
}

async function invitedUsers(db, bookingId) {
  const { rows } = await db.query(
    `SELECT g.user_id FROM mentorship_room_guests g JOIN requests r ON r.id = g.request_id
     WHERE g.booking_id = $1 AND r.status = 'accepted'`,
    [bookingId],
  )
  return rows.map((row) => row.user_id)
}

async function approvalList(db, booking) {
  const { rows } = await db.query(
    `SELECT u.id, u.name, (g.user_id IS NOT NULL) AS invited
     FROM users u LEFT JOIN mentorship_room_guests g ON g.booking_id = $1 AND g.user_id = u.id
       AND EXISTS (SELECT 1 FROM requests a WHERE a.id = g.request_id AND a.status = 'accepted')
     WHERE u.id <> $2 AND EXISTS (
       SELECT 1 FROM requests r WHERE r.student_id = u.id AND r.expert_id = $3 AND r.status = 'accepted'
     )
     ORDER BY invited DESC, u.name, u.id`,
    [booking.id, booking.mentee_id, booking.mentor_id],
  )
  return rows
}

export function registerMentorshipRoomRoutes(app, { path, route, writeLimiter }) {
  const room = `${path}/bookings/:id/room`

  app.post(`${room}/join`, writeLimiter, route(async (req, res) => {
    const result = await transaction(async (db) => {
      const booking = await findBooking(db, req, true)
      const problem = accessProblem(booking)
      if (problem) return problem
      const hosting = req.user.id === booking.mentor_id
      const connectionId = randomUUID()
      await db.query(
        `INSERT INTO mentorship_room_members (booking_id, user_id, session_id, connection_id, seen_at)
         VALUES ($1, $2, $3, $4, clock_timestamp())
         ON CONFLICT (booking_id, user_id) DO UPDATE
         SET session_id = EXCLUDED.session_id, connection_id = EXCLUDED.connection_id,
             media_id = NULL, seen_at = EXCLUDED.seen_at`,
        [booking.id, req.user.id, req.sessionId, connectionId],
      )
      return accessProblem(booking) || ok({
        connectionId, hosting, expiresAt: booking.ends_at, serverTime: Date.now(), attachmentLimit,
        iceServers: booking.modes.some((mode) => mode !== 'text') ? iceServers(booking, req.user.id) : [],
      })
    })
    res.status(result.status).json(result.data)
  }))

  function withRoom(handler, { write = false, hostOnly = false, lockSchedule } = {}) {
    return route(async (req, res) => {
      const read = async (db) => {
        let lockedUsers = []
        if (lockSchedule) {
          const initial = await findBooking(db, req)
          const problem = accessProblem(initial)
          if (problem) return problem
          if (req.user.id !== initial.mentor_id) return fail(403, 'Only the host can manage the room.')
          lockedUsers = lockSchedule === 'extend'
            ? [initial.mentor_id, initial.mentee_id, ...await invitedUsers(db, initial.id)]
            : [initial.mentor_id, parseId(req.params.userId)].filter(Boolean)
          await lockParticipants(db, ...lockedUsers)
        }
        const booking = await findBooking(db, req, write)
        const problem = accessProblem(booking)
        if (problem) return problem
        if (hostOnly && req.user.id !== booking.mentor_id) return fail(403, 'Only the host can manage the room.')
        const members = await currentMembers(db, booking, req.user.id)
        const member = members.find((item) => item.user_id === req.user.id)
        if (!member || member.session_id !== req.sessionId ||
            member.connection_id !== req.get('X-Mentorship-Connection')) {
          return fail(403, 'Join this session again to access the room.')
        }
        return accessProblem(booking) || handler({ db, booking, member, members, req, lockedUsers })
      }
      const result = write ? await transaction(read) : await read({ query })
      if (result.attachment) {
        res.set('Content-Type', result.attachment.attachment_type)
        res.set('X-Content-Type-Options', 'nosniff')
        return res.send(result.attachment.attachment_data)
      }
      res.status(result.status).json(result.data)
    })
  }

  app.get(room, withRoom(async ({ db, booking, member, members }) => {
    const [messages, signals, approved] = await Promise.all([
      booking.modes.includes('text')
        ? db.query(
          `SELECT m.id, m.sender_id AS "senderId", u.name AS "senderName", m.body,
                  m.created_at AS "createdAt",
                  CASE WHEN m.attachment_type IS NOT NULL
                    THEN jsonb_build_object('name', m.attachment_name, 'type', m.attachment_type)
                  END AS attachment
           FROM mentorship_room_messages m JOIN users u ON u.id = m.sender_id
           WHERE m.booking_id = $1 AND ($2::timestamptz IS NULL OR m.created_at >= $2)
           ORDER BY m.id DESC LIMIT 75`,
          [booking.id, booking.invited_at],
        )
        : { rows: [] },
      member.media_id
        ? db.query(
          `SELECT sender_media_id, sdp FROM mentorship_room_signals
           WHERE booking_id = $1 AND recipient_media_id = $2 AND sender_media_id = ANY($3::uuid[])`,
          [booking.id, member.media_id, members.map((other) => other.media_id).filter(Boolean)],
        )
        : { rows: [] },
      member.user_id === booking.mentor_id ? approvalList(db, booking) : [],
      db.query(
        `UPDATE mentorship_room_members SET seen_at = clock_timestamp()
         WHERE booking_id = $1 AND user_id = $2 AND connection_id = $3
           AND seen_at < clock_timestamp() - interval '4 seconds'`,
        [booking.id, member.user_id, member.connection_id],
      ),
    ])
    const descriptions = new Map(signals.rows.map((signal) => [signal.sender_media_id, signal.sdp]))
    const participants = members.map((person) => ({
      id: person.user_id, name: person.name, hosting: person.user_id === booking.mentor_id,
      mediaId: person.media_id, sdp: descriptions.get(person.media_id) || null,
    }))
    const peer = participants.find((person) => person.id !== member.user_id)

    return accessProblem(booking) || ok({
      peerPresent: Boolean(peer),
      peerMediaId: peer?.mediaId || null,
      messages: messages.rows.reverse(),
      sdp: peer?.sdp || null,
      participants, approved, capacity: booking.room_capacity, maxGuests,
      expiresAt: booking.ends_at, serverTime: Date.now(),
    })
  }))

  app.delete(room, withRoom(async ({ db, booking, member }) => {
    await db.query(
      `UPDATE mentorship_room_members SET session_id = NULL, media_id = NULL WHERE booking_id = $1 AND user_id = $2`,
      [booking.id, member.user_id],
    )
    return ok({ ok: true })
  }, { write: true }))

  app.post(`${room}/messages`, writeLimiter, withRoom(async ({ db, booking, member, req }) => {
    const body = asString(req.body?.body).trim()
    if (!booking.modes.includes('text')) return fail(403, 'Text chat is unavailable for this session.')
    let attachment
    let bytes
    if (req.body?.attachment) {
      attachment = cleanDataUrl(req.body.attachment.data, attachmentTypes, Math.ceil(attachmentLimit * 4 / 3) + 64)
      bytes = attachment && Buffer.from(attachment.data.split(',')[1], 'base64')
      if (!bytes?.length || bytes.length > attachmentLimit) return fail(400, 'Choose a supported photo or video within the attachment size limit.')
    }
    if ((!body && !attachment) || body.length > 2000) return fail(400, 'Enter a message of up to 2,000 characters or add an attachment.')
    const name = attachment ? asString(req.body.attachment.name).trim().slice(0, 120) || 'Attachment' : null
    await db.query(
      `INSERT INTO mentorship_room_messages (booking_id, sender_id, body, attachment_name, attachment_type, attachment_data, created_at)
       SELECT $1, $2, $3, $4, $5, $6, clock_timestamp() WHERE clock_timestamp() < $7`,
      [booking.id, member.user_id, body, name, attachment?.mimeType ?? null, bytes ?? null, booking.ends_at],
    )
    return accessProblem(booking) || ok({ ok: true }, 201)
  }, { write: true }))

  app.get(`${room}/messages/:messageId/attachment`, withRoom(async ({ db, booking, req }) => {
    const { rows: [attachment] } = await db.query(
      `SELECT attachment_type, attachment_data FROM mentorship_room_messages
       WHERE booking_id = $1 AND id = $2 AND attachment_data IS NOT NULL
         AND ($3::timestamptz IS NULL OR created_at >= $3)`,
      [booking.id, parseId(req.params.messageId), booking.invited_at],
    )
    return accessProblem(booking) || (attachment ? { attachment } : fail(404, 'That attachment could not be found.'))
  }))

  app.post(`${room}/media`, writeLimiter, withRoom(async ({ db, booking, member, req }) => {
    if (!booking.modes.some((mode) => mode !== 'text')) {
      return fail(403, 'Calls are unavailable for this session.')
    }
    if (typeof req.body?.enabled !== 'boolean') return fail(400, 'Choose whether to connect media.')
    const mediaId = req.body.enabled ? randomUUID() : null
    await db.query(
      `UPDATE mentorship_room_members SET media_id = $3 WHERE booking_id = $1 AND user_id = $2`,
      [booking.id, member.user_id, mediaId],
    )
    return accessProblem(booking) || ok({ mediaId })
  }, { write: true }))

  app.post(`${room}/signal`, writeLimiter, withRoom(async ({ db, booking, member, members, req }) => {
    const { senderMediaId, recipientMediaId, sdp } = req.body || {}
    if (!member.media_id || senderMediaId !== member.media_id ||
        typeof recipientMediaId !== 'string' || !uuid.test(recipientMediaId) ||
        typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > 32_000) {
      return fail(400, 'Invalid call connection details.')
    }
    const peer = members.find((person) => person.user_id !== member.user_id && person.media_id === recipientMediaId)
    if (!peer) return fail(409, 'The other participant changed their call connection.')
    await db.query(
      `INSERT INTO mentorship_room_signals (booking_id, sender_media_id, recipient_media_id, sdp)
       SELECT $1, $2, $3, $4 WHERE clock_timestamp() < $5 ON CONFLICT DO NOTHING`,
      [booking.id, member.media_id, peer.media_id, sdp, booking.ends_at],
    )
    return accessProblem(booking) || ok({ ok: true })
  }, { write: true }))

  app.patch(`${room}/capacity`, writeLimiter, withRoom(async ({ db, booking, req }) => {
    const { capacity } = req.body || {}
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > maxGuests) {
      return fail(400, `Choose between 1 and ${maxGuests} learners.`)
    }
    if ((await invitedUsers(db, booking.id)).length >= capacity) return fail(409, 'Remove an invitation before reducing the limit.')
    await db.query('UPDATE mentorship_bookings SET room_capacity = $2 WHERE id = $1', [booking.id, capacity])
    return ok({ capacity })
  }, { write: true, hostOnly: true }))

  app.post(`${room}/extend`, writeLimiter, withRoom(async ({ db, booking, req, lockedUsers }) => {
    const { minutes } = req.body || {}
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30) return fail(400, 'Add between 1 and 30 minutes.')
    const nextEnd = new Date(+booking.ends_at + minutes * 60_000)
    if (+nextEnd > +booking.day_ends_at) return fail(409, 'This room must end within your scheduled availability.')
    const users = [booking.mentor_id, booking.mentee_id, ...await invitedUsers(db, booking.id)]
    if (users.some((id) => !lockedUsers.includes(id))) return fail(409, 'The invitation list changed. Try again.')
    if (await overlapsSessions(db, users, booking.ends_at, nextEnd, booking.id)) {
      return fail(409, 'The extra time overlaps another booking or reservation.')
    }
    const problem = accessProblem(booking)
    if (problem) return problem
    await db.query('UPDATE mentorship_bookings SET room_ends_at = $2 WHERE id = $1', [booking.id, nextEnd])
    return ok({ expiresAt: nextEnd, serverTime: Date.now() })
  }, { write: true, hostOnly: true, lockSchedule: 'extend' }))

  app.post(`${room}/guests/:userId`, writeLimiter, withRoom(async ({ db, booking, req }) => {
    const userId = parseId(req.params.userId)
    if (!userId || [booking.mentor_id, booking.mentee_id].includes(userId)) return fail(400, 'Choose another approved learner.')
    const { rows: [request] } = await db.query(
      `SELECT id FROM requests WHERE expert_id = $1 AND student_id = $2 AND status = 'accepted'
       ORDER BY id DESC LIMIT 1`,
      [booking.mentor_id, userId],
    )
    if (!request) return fail(404, 'That learner has no approved request.')
    const invited = await invitedUsers(db, booking.id)
    if (invited.includes(userId)) return ok({ invited: true })
    if (invited.length + 1 >= booking.room_capacity) return fail(409, 'Increase the learner limit or remove an invitation.')
    if (await overlapsSessions(db, [userId], new Date(), booking.ends_at, booking.id)) {
      return fail(409, 'This learner already has a booking or reservation during the room.')
    }
    const problem = accessProblem(booking)
    if (problem) return problem
    await db.query(
      `INSERT INTO mentorship_room_guests (booking_id, user_id, request_id)
       VALUES ($1, $2, $3) ON CONFLICT (booking_id, user_id) DO UPDATE
       SET request_id = EXCLUDED.request_id, invited_at = clock_timestamp()`,
      [booking.id, userId, request.id],
    )
    await createNotification({
      userId, subjectId: booking.id, kind: 'mentorship_room_invite', payload: { actorName: req.user.name },
    }, db)
    return ok({ invited: true })
  }, { write: true, hostOnly: true, lockSchedule: 'invite' }))

  app.delete(`${room}/guests/:userId`, writeLimiter, withRoom(async ({ db, booking, req }) => {
    const userId = parseId(req.params.userId)
    const { rowCount } = await db.query('DELETE FROM mentorship_room_guests WHERE booking_id = $1 AND user_id = $2', [booking.id, userId])
    if (rowCount) await db.query('DELETE FROM mentorship_room_members WHERE booking_id = $1 AND user_id = $2', [booking.id, userId])
    return ok({ invited: false })
  }, { write: true, hostOnly: true }))
}
