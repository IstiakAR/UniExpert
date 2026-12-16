import { query, transaction } from './db.js'
import { parseId } from './validation.js'
import { campusDate, makeSchedule } from './mentorship-schedule.js'
import { registerMentorshipRoomRoutes } from './mentorship-room.js'
import { ensureProfileAvailability, mentorEligibility } from './mentorship-availability.js'
import { checkSlot, invalidSession, lockParticipants, notifyConfirmedBooking, reserveSlot, sessionDetails, unavailableSlot } from './mentorship-bookings.js'

const path = '/api/mentorship'
const invalidSchedule = 'Choose an availability window within the next year in Dhaka, a 5–60 minute session that fits, and at least one communication mode.'
const duplicateDay = 'You already published availability for that day.'
const noUpcomingSlots = 'Choose a time range with at least one full session that has yet to start.'

const slotRows = `
  SELECT d.id, d.session_date AS date, d.starts_at AS "startsAt", d.ends_at AS "endsAt",
         d.duration_minutes AS "durationMinutes", d.modes, d.room_created_at AS "roomCreatedAt",
         s.id AS slot_id, s.starts_at AS slot_start, s.ends_at AS slot_end,
         CASE WHEN b.id IS NOT NULL AND (r.id IS NULL OR r.status = 'accepted') THEN 'booked'
              WHEN s.starts_at <= now() THEN 'closed'
              WHEN r.status = 'pending' OR EXISTS (
                SELECT 1 FROM mentorship_bookings live
                JOIN mentorship_slots original ON original.id = live.slot_id
                WHERE original.day_id = d.id AND live.room_ends_at > s.starts_at
                  AND original.ends_at <= s.starts_at
              ) THEN 'reserved' ELSE 'available' END AS slot_status
  FROM mentorship_days d
  LEFT JOIN mentorship_slots s ON s.day_id = d.id
  LEFT JOIN mentorship_bookings b ON b.slot_id = s.id
  LEFT JOIN requests r ON r.id = b.request_id
`

function shapeDays(rows) {
  const days = new Map()
  for (const { slot_id, slot_start, slot_end, slot_status, ...day } of rows) {
    if (!days.has(day.id)) days.set(day.id, { ...day, slots: [] })
    if (slot_id) days.get(day.id).slots.push({ id: slot_id, startsAt: slot_start, endsAt: slot_end, status: slot_status })
  }
  return [...days.values()]
}

function error(res, status, message) {
  return res.status(status).json({ error: message })
}

async function lockMentor(client, id) {
  const { rowCount } = await client.query(
    `SELECT id FROM users WHERE id = $1 AND ${mentorEligibility} FOR NO KEY UPDATE`,
    [id],
  )
  return Boolean(rowCount)
}

async function addUpcomingSlots(client, dayId, slots) {
  const { rowCount } = await client.query(
    `INSERT INTO mentorship_slots (day_id, starts_at, ends_at)
     SELECT $1, starts_at, ends_at FROM unnest($2::timestamptz[], $3::timestamptz[]) AS slot(starts_at, ends_at)
     WHERE starts_at > clock_timestamp() ON CONFLICT (day_id, starts_at) DO NOTHING`,
    [dayId, slots.map((slot) => slot.startsAt), slots.map((slot) => slot.endsAt)],
  )
  return rowCount
}

export function registerMentorshipRoutes(app, { route, requireAuth, writeLimiter }) {
  app.use(path, requireAuth, (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  app.get(`${path}/mentors/:id/slots`, route(async (req, res) => {
    const id = parseId(req.params.id)
    if (id) await ensureProfileAvailability(id)
    const { rows } = await query(
      `${slotRows}
       WHERE d.mentor_id = $1 AND d.ends_at > now()
         AND EXISTS (SELECT 1 FROM users WHERE id = d.mentor_id AND ${mentorEligibility})
       ORDER BY d.session_date, s.starts_at`,
      [id],
    )
    res.json({ days: shapeDays(rows) })
  }))

  app.get(`${path}/dashboard`, route(async (req, res) => {
    const userId = req.user.id
    await ensureProfileAvailability(userId)
    const [days, bookings, acceptedRequests] = await Promise.all([
      query(`${slotRows} WHERE d.mentor_id = $1 AND d.ends_at > now()
             ORDER BY d.session_date, s.starts_at`, [userId]),
      query(
        `SELECT b.id, b.title, b.description, b.modes, (d.mentor_id = $1) AS hosting,
                d.room_created_at AS "roomCreatedAt", d.session_date AS date, b.request_id AS "requestId",
                s.starts_at AS "startsAt", COALESCE(b.room_ends_at, s.ends_at) AS "endsAt",
                (approved.id IS NOT NULL) AS guest,
                CASE WHEN d.mentor_id = $1 THEN mentee.name ELSE mentor.name END AS "otherName",
                CASE WHEN COALESCE(b.room_ends_at, s.ends_at) <= now() THEN
                       CASE WHEN learner.user_id IS NOT NULL AND host.user_id IS NOT NULL
                            THEN 'completed' ELSE 'missed' END
                     WHEN s.starts_at <= now() THEN 'in progress'
                     ELSE 'confirmed' END AS status
         FROM mentorship_bookings b
         JOIN mentorship_slots s ON s.id = b.slot_id
         JOIN mentorship_days d ON d.id = s.day_id
         JOIN users mentor ON mentor.id = d.mentor_id
         JOIN users mentee ON mentee.id = b.mentee_id
         LEFT JOIN requests r ON r.id = b.request_id
         LEFT JOIN mentorship_room_guests g ON g.booking_id = b.id AND g.user_id = $1
         LEFT JOIN requests approved ON approved.id = g.request_id AND approved.status = 'accepted'
         LEFT JOIN mentorship_room_members learner ON learner.booking_id = b.id AND learner.user_id = b.mentee_id
         LEFT JOIN mentorship_room_members host ON host.booking_id = b.id AND host.user_id = d.mentor_id
         WHERE (r.id IS NULL OR r.status = 'accepted')
           AND (b.mentee_id = $1 OR d.mentor_id = $1 OR (
             approved.id IS NOT NULL AND s.starts_at <= now() AND COALESCE(b.room_ends_at, s.ends_at) > now()
           ))
         ORDER BY (COALESCE(b.room_ends_at, s.ends_at) <= now()),
                  CASE WHEN COALESCE(b.room_ends_at, s.ends_at) > now() THEN s.starts_at END,
                  s.starts_at DESC, b.id`,
        [userId],
      ),
      query(
        `SELECT r.id, r.message, r.expert_id AS "mentorId", r.expert_id = $1 AS hosting,
                CASE WHEN r.expert_id = $1 THEN learner.name ELSE mentor.name END AS "otherName"
         FROM requests r JOIN users learner ON learner.id = r.student_id JOIN users mentor ON mentor.id = r.expert_id
         WHERE r.status = 'accepted' AND $1 IN (r.student_id, r.expert_id)
           AND NOT EXISTS (SELECT 1 FROM mentorship_bookings b WHERE b.request_id = r.id)
         ORDER BY r.id DESC`,
        [userId],
      ),
    ])
    const serverTime = Date.now()
    res.json({
      today: campusDate(serverTime),
      serverTime,
      days: shapeDays(days.rows),
      acceptedRequests: acceptedRequests.rows,
      bookings: bookings.rows.map((booking) => booking.guest ? { ...booking, description: '' } : booking),
    })
  }))

  app.post(`${path}/days`, writeLimiter, route(async (req, res) => {
    const schedule = makeSchedule(req.body)
    if (!schedule) return error(res, 400, invalidSchedule)

    const result = await transaction(async (client) => {
      if (!(await lockMentor(client, req.user.id))) {
        return { status: 403, message: 'Join the verified mentor directory to publish slots.' }
      }
      const { rows: [day] } = await client.query(
        `INSERT INTO mentorship_days (mentor_id, session_date, starts_at, ends_at, duration_minutes, modes)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (mentor_id, session_date) DO NOTHING RETURNING id`,
        [req.user.id, schedule.date, schedule.startsAt, schedule.endsAt, schedule.durationMinutes, schedule.modes],
      )
      if (!day) return { status: 409, message: duplicateDay }
      const slotCount = await addUpcomingSlots(client, day.id, schedule.slots)
      if (!slotCount) {
        await client.query('DELETE FROM mentorship_days WHERE id = $1', [day.id])
        return { status: 400, message: noUpcomingSlots }
      }
      return { id: day.id, slotCount }
    })
    if (result.status) return error(res, result.status, result.message)
    res.status(201).json(result)
  }))

  app.put(`${path}/days/:id`, writeLimiter, route(async (req, res) => {
    const id = parseId(req.params.id)
    const schedule = makeSchedule(req.body)
    if (!schedule) return error(res, 400, invalidSchedule)

    const result = await transaction(async (client) => {
      if (!(await lockMentor(client, req.user.id))) {
        return { status: 403, message: 'Join the verified mentor directory to edit slots.' }
      }
      const { rows: [day] } = await client.query(
        `SELECT session_date, room_created_at, ends_at, from_profile FROM mentorship_days
         WHERE id = $1 AND mentor_id = $2 FOR UPDATE`,
        [id, req.user.id],
      )
      if (!day) return { status: 404, message: 'That schedule could not be found.' }
      if (day.from_profile) return { status: 409, message: 'Edit weekly availability in My Profile.' }
      if (+day.ends_at <= Date.now() || +schedule.endsAt <= Date.now()) {
        return { status: 409, message: 'This schedule has ended.' }
      }
      if (day.room_created_at && day.session_date !== schedule.date) {
        return { status: 409, message: 'Keep the same date once the room has been created.' }
      }

      const { rows: booked } = await client.query(
        `SELECT s.starts_at, s.ends_at, b.modes FROM mentorship_slots s
         JOIN mentorship_bookings b ON b.slot_id = s.id WHERE s.day_id = $1`,
        [id],
      )
      const slotsByStart = new Map(schedule.slots.map((slot) => [+slot.startsAt, +slot.endsAt]))
      const changesBooking = booked.some((slot) => slotsByStart.get(+slot.starts_at) !== +slot.ends_at ||
        !slot.modes.every((mode) => schedule.modes.includes(mode)))
      if (changesBooking) {
        return { status: 409, message: 'Keep the confirmed session times, lengths, and communication modes in this schedule.' }
      }
      if (!booked.length && !schedule.slots.some((slot) => +slot.startsAt > Date.now())) {
        return { status: 400, message: noUpcomingSlots }
      }
      const { rowCount } = await client.query(
        'SELECT 1 FROM mentorship_days WHERE mentor_id = $1 AND session_date = $2 AND id <> $3',
        [req.user.id, schedule.date, id],
      )
      if (rowCount) return { status: 409, message: duplicateDay }
      await client.query(
        `UPDATE mentorship_days SET session_date = $2, starts_at = $3, ends_at = $4,
                                    duration_minutes = $5, modes = $6 WHERE id = $1`,
        [id, schedule.date, schedule.startsAt, schedule.endsAt, schedule.durationMinutes, schedule.modes],
      )
      // Keep slot IDs when the times match so previously loaded booking pages
      // cannot silently book a different time. The day lock serializes bookings.
      await client.query(
        `DELETE FROM mentorship_slots s WHERE s.day_id = $1
         AND NOT EXISTS (SELECT 1 FROM mentorship_bookings b WHERE b.slot_id = s.id)
         AND NOT EXISTS (
           SELECT 1 FROM unnest($2::timestamptz[], $3::timestamptz[]) AS slot(starts_at, ends_at)
           WHERE slot.starts_at = s.starts_at AND slot.ends_at = s.ends_at
         )`,
        [id, schedule.slots.map((slot) => slot.startsAt), schedule.slots.map((slot) => slot.endsAt)],
      )
      await addUpcomingSlots(client, id, schedule.slots)
      return { id }
    })
    if (result.status) return error(res, result.status, result.message)
    res.json(result)
  }))

  app.delete(`${path}/days/:id`, writeLimiter, route(async (req, res) => {
    const id = parseId(req.params.id)
    const removed = await transaction(async (client) => {
      const { rowCount } = await client.query(
        `SELECT id FROM mentorship_days WHERE id = $1 AND mentor_id = $2 FOR UPDATE`,
        [id, req.user.id],
      )
      if (!rowCount) return null
      const result = await client.query(
        `DELETE FROM mentorship_days d WHERE d.id = $1 AND NOT d.from_profile AND d.ends_at > clock_timestamp()
         AND d.room_created_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM mentorship_slots s JOIN mentorship_bookings b ON b.slot_id = s.id WHERE s.day_id = d.id
         )`,
        [id],
      )
      return Boolean(result.rowCount)
    })
    if (removed === null) return error(res, 404, 'That schedule could not be found.')
    if (!removed) return error(res, 409, 'Remove availability before it ends, while it has no bookings or room.')
    res.json({ ok: true })
  }))

  app.post(`${path}/slots/:id/book`, writeLimiter, route(async (req, res) => {
    const details = sessionDetails(req.params.id, req.body)
    const requestId = parseId(req.body?.requestId)
    if (!details) return error(res, 400, invalidSession)
    if (req.body?.requestId != null && !requestId) return error(res, 400, 'That mentorship request is invalid.')

    const result = await transaction(async (client) => {
      const mentee = req.user.id
      const { rows: [owner] } = await client.query(
        `SELECT d.mentor_id FROM mentorship_days d JOIN mentorship_slots s ON s.day_id = d.id WHERE s.id = $1`,
        [details.id],
      )
      if (!owner) return { status: 404, message: 'That slot could not be found.' }
      if (owner.mentor_id === mentee) return { status: 400, message: 'Choose a slot with another mentor.' }

      await lockParticipants(client, owner.mentor_id, mentee)
      const checked = await checkSlot(client, details, owner.mentor_id, mentee)
      if (!checked.slot) return checked
      const { slot } = checked

      const { rows: [accepted] } = await client.query(
        `SELECT r.id FROM requests r
         WHERE r.student_id = $1 AND r.expert_id = $2 AND r.status = 'accepted'
           AND ($3::bigint IS NULL OR r.id = $3)
           AND NOT EXISTS (SELECT 1 FROM mentorship_bookings b WHERE b.request_id = r.id)
         ORDER BY r.id DESC LIMIT 1`,
        [mentee, owner.mentor_id, requestId],
      )
      if (requestId && !accepted) return { status: 409, message: 'That request is unavailable or already has a booked time.' }
      const booking = await reserveSlot(client, details, mentee, accepted?.id ?? null, slot.starts_at)
      if (!booking) return unavailableSlot
      await notifyConfirmedBooking(client, {
        id: booking.id, mentorId: owner.mentor_id, learnerId: mentee, title: details.title,
        startsAt: slot.starts_at, roomCreatedAt: slot.room_created_at,
      })
      return { id: booking.id }
    })
    if (result.status) return error(res, result.status, result.message)
    res.status(201).json({ id: result.id })
  }))

  app.post(`${path}/days/:id/room`, writeLimiter, route(async (req, res) => {
    const id = parseId(req.params.id)
    const room = await transaction(async (client) => {
      const { rows: [day] } = await client.query(
        `SELECT room_created_at FROM mentorship_days WHERE id = $1 AND mentor_id = $2 FOR UPDATE`,
        [id, req.user.id],
      )
      if (!day) return null
      if (day.room_created_at) return day.room_created_at
      const { rows: [opened] } = await client.query(
        `UPDATE mentorship_days SET room_created_at = clock_timestamp()
         WHERE id = $1 AND session_date = (clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
           AND starts_at <= clock_timestamp() AND ends_at > clock_timestamp()
         RETURNING room_created_at`,
        [id],
      )
      if (!opened) return false
      await client.query(
        `INSERT INTO notifications (user_id, kind, subject_id, mentorship_booking_id, payload)
         SELECT b.mentee_id, 'mentorship_room_ready', b.id, b.id, jsonb_build_object('title', b.title)
         FROM mentorship_bookings b JOIN mentorship_slots s ON s.id = b.slot_id
         LEFT JOIN requests r ON r.id = b.request_id
         WHERE s.day_id = $1 AND (r.id IS NULL OR r.status = 'accepted')`,
        [id],
      )
      return opened.room_created_at
    })
    if (room === null) return error(res, 404, 'That schedule could not be found.')
    if (!room) return error(res, 409, 'Create the room during your scheduled availability in Dhaka time.')
    res.json({ roomCreatedAt: room })
  }))

  registerMentorshipRoomRoutes(app, { path, route, writeLimiter })
}
