import { mentorEligibility } from './mentorship-availability.js'
import { parseModes } from './mentorship-schedule.js'
import { asString, parseId } from './validation.js'

export function sessionDetails(slotId, body, defaultTitle = 'Mentorship session') {
  const id = parseId(slotId)
  const title = body?.title == null ? defaultTitle : asString(body.title).trim()
  const description = asString(body?.description).trim()
  const modes = parseModes(body?.modes)
  if (!id || !title || title.length > 120 || description.length > 500 || !modes) return null
  return { id, title, description, modes }
}

export const invalidSession = 'Choose a slot and at least one communication mode. Descriptions can be up to 500 characters.'
export const unavailableSlot = { status: 409, message: 'That slot is reserved or overlaps another session.' }

// Serialize changes involving either participant, including when they host
// another session. Use the same lock order for requests and direct bookings.
export async function lockParticipants(db, ...userIds) {
  await db.query('SELECT id FROM users WHERE id = ANY($1::bigint[]) ORDER BY id FOR NO KEY UPDATE', [userIds])
}

export async function overlapsSessions(db, userIds, startsAt, endsAt, exceptBookingId = null) {
  const { rowCount } = await db.query(
    `SELECT 1 FROM mentorship_bookings b
     JOIN mentorship_slots s ON s.id = b.slot_id JOIN mentorship_days d ON d.id = s.day_id
     LEFT JOIN requests r ON r.id = b.request_id
     WHERE s.starts_at < $3 AND COALESCE(b.room_ends_at, s.ends_at) > $2
       AND b.id IS DISTINCT FROM $4::bigint
       AND (r.id IS NULL OR r.status = 'accepted' OR (r.status = 'pending' AND s.starts_at > clock_timestamp()))
       AND (b.mentee_id = ANY($1::bigint[]) OR d.mentor_id = ANY($1::bigint[]) OR EXISTS (
         SELECT 1 FROM mentorship_room_guests g JOIN requests a ON a.id = g.request_id
         WHERE g.booking_id = b.id AND g.user_id = ANY($1::bigint[]) AND a.status = 'accepted'
       ))
     LIMIT 1`,
    [userIds, startsAt, endsAt, exceptBookingId],
  )
  return Boolean(rowCount)
}

export async function checkSlot(db, details, mentorId, learnerId, previousBookingId = null) {
  const { rows: [slot] } = await db.query(
    `SELECT d.room_created_at, d.modes, s.starts_at, s.ends_at
     FROM mentorship_slots s JOIN mentorship_days d ON d.id = s.day_id
     WHERE s.id = $1 AND d.mentor_id = $2
       AND EXISTS (SELECT 1 FROM users WHERE id = d.mentor_id AND ${mentorEligibility})
     FOR UPDATE OF d`,
    [details.id, mentorId],
  )
  if (!slot) return { status: 404, message: 'That slot could not be found for this mentor.' }
  if (+slot.starts_at <= Date.now()) return { status: 409, message: 'That slot has already started.' }
  if (!details.modes.every((mode) => slot.modes.includes(mode))) {
    return { status: 400, message: 'Choose from the mentor’s available communication modes.' }
  }
  const overlaps = await overlapsSessions(db, [mentorId, learnerId], slot.starts_at, slot.ends_at, previousBookingId)
  return overlaps ? unavailableSlot : { slot }
}

export async function reserveSlot(db, details, learnerId, requestId, startsAt) {
  const { rows: [booking] } = await db.query(
    `INSERT INTO mentorship_bookings (slot_id, mentee_id, title, description, modes, request_id)
     SELECT $1, $2, $3, $4, $5, $6 WHERE clock_timestamp() < $7
     ON CONFLICT (slot_id) DO NOTHING RETURNING id`,
    [details.id, learnerId, details.title, details.description, details.modes, requestId, startsAt],
  )
  return booking
}

export async function notifyConfirmedBooking(db, { id, mentorId, learnerId, title, startsAt, roomCreatedAt }) {
  if (mentorId) {
    await db.query(
      `INSERT INTO notifications (user_id, kind, subject_id, mentorship_booking_id, payload)
       VALUES ($1, 'mentorship_booked', $2, $2, jsonb_build_object('title', $3::text))`,
      [mentorId, id, title],
    )
  }
  await db.query(
    `INSERT INTO notifications (user_id, kind, subject_id, mentorship_booking_id, payload, created_at)
     VALUES ($1, 'mentorship_reminder', $2, $2, jsonb_build_object('title', $3::text, 'startsAt', $4::timestamptz),
             GREATEST(now(), $4::timestamptz - interval '10 minutes'))`,
    [learnerId, id, title, startsAt],
  )
  if (roomCreatedAt) {
    await db.query(
      `INSERT INTO notifications (user_id, kind, subject_id, mentorship_booking_id, payload)
       VALUES ($1, 'mentorship_room_ready', $2, $2, jsonb_build_object('title', $3::text))`,
      [learnerId, id, title],
    )
  }
}
