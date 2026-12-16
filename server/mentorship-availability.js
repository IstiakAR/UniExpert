import { query, transaction } from './db.js'
import { campusDate, makeSchedule } from './mentorship-schedule.js'

export const mentorEligibility = `status = 'verified' AND (
  role = 'expert' OR (role IN ('faculty', 'alumni') AND profile_data->'mentorship'->>'enabled' = 'true')
)`

const dayLength = 86_400_000
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', weekday: 'long' })
const bookableDays = 28

export function profileScheduleForDate(settings, date, now) {
  const plan = makeSchedule({
    date, startTime: settings.startTime, endTime: settings.endTime,
    durationMinutes: settings.durationMinutes ?? 30, modes: settings.modes ?? ['text'],
  }, now)
  return plan?.slots.some((slot) => +slot.startsAt > now) ? plan : null
}

function profileAvailability(settings, now) {
  if (!settings?.enabled) return []
  const dates = new Set()
  if (settings.fixedDate) dates.add(settings.fixedDate)
  for (let offset = 0; offset < bookableDays; offset++) {
    const time = now + offset * dayLength
    if (settings.days?.includes(weekday.format(time))) dates.add(campusDate(time))
  }
  return [...dates].sort().map((date) => profileScheduleForDate(settings, date, now)).filter(Boolean)
}

// Call while holding the mentor's user-row lock, which is also taken by bookings.
export async function syncProfileAvailability(db, mentorId, settings, now = Date.now()) {
  const plans = profileAvailability(settings, now)
  await db.query(
    `DELETE FROM mentorship_days d
     WHERE d.mentor_id = $1 AND d.from_profile AND d.ends_at > clock_timestamp()
       AND d.room_created_at IS NULL AND NOT (d.session_date = ANY($2::date[]))
       AND NOT EXISTS (
         SELECT 1 FROM mentorship_slots s JOIN mentorship_bookings b ON b.slot_id = s.id WHERE s.day_id = d.id
       )`,
    [mentorId, plans.map((plan) => plan.date)],
  )
  // Keep the original room and bookings for dates already in use. Remove
  // vacant slots on those dates when the profile no longer offers them.
  await db.query(
    `DELETE FROM mentorship_slots s USING mentorship_days d
     WHERE d.id = s.day_id AND d.mentor_id = $1 AND d.from_profile AND d.ends_at > clock_timestamp()
       AND (d.room_created_at IS NOT NULL OR EXISTS (
         SELECT 1 FROM mentorship_slots booked JOIN mentorship_bookings b ON b.slot_id = booked.id
         WHERE booked.day_id = d.id
       ))
       AND NOT EXISTS (SELECT 1 FROM mentorship_bookings b WHERE b.slot_id = s.id)
       AND NOT EXISTS (
         SELECT 1 FROM jsonb_to_recordset($2) AS p(date date, modes text[], slots jsonb)
         CROSS JOIN LATERAL jsonb_to_recordset(p.slots) AS entry("startsAt" timestamptz, "endsAt" timestamptz)
         WHERE p.date = d.session_date AND d.modes <@ p.modes
           AND entry."startsAt" = s.starts_at AND entry."endsAt" = s.ends_at
       )`,
    [mentorId, JSON.stringify(plans)],
  )
  if (!plans.length) return

  const { rows: editable } = await db.query(
    `INSERT INTO mentorship_days AS d (mentor_id, session_date, starts_at, ends_at, duration_minutes, modes, from_profile)
     SELECT $1, date, "startsAt", "endsAt", "durationMinutes", modes, TRUE
     FROM jsonb_to_recordset($2) AS p(date date, "startsAt" timestamptz, "endsAt" timestamptz, "durationMinutes" int, modes text[])
     ON CONFLICT (mentor_id, session_date) DO UPDATE
       SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at,
           duration_minutes = EXCLUDED.duration_minutes, modes = EXCLUDED.modes
       WHERE d.from_profile AND d.room_created_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM mentorship_slots s JOIN mentorship_bookings b ON b.slot_id = s.id WHERE s.day_id = d.id
       )
     RETURNING id, session_date`,
    [mentorId, JSON.stringify(plans)],
  )
  const byDate = new Map(plans.map((plan) => [plan.date, plan]))
  const slots = editable.flatMap((day) => byDate.get(day.session_date).slots.map((slot) => ({ ...slot, dayId: day.id })))
  if (!slots.length) return

  const slotRows = `jsonb_to_recordset($2) AS p("dayId" bigint, "startsAt" timestamptz, "endsAt" timestamptz)`
  await db.query(
    `DELETE FROM mentorship_slots s WHERE s.day_id = ANY($1::bigint[])
       AND NOT EXISTS (SELECT 1 FROM ${slotRows}
                       WHERE p."dayId" = s.day_id AND p."startsAt" = s.starts_at AND p."endsAt" = s.ends_at)`,
    [editable.map((day) => day.id), JSON.stringify(slots)],
  )
  await db.query(
    `INSERT INTO mentorship_slots (day_id, starts_at, ends_at)
     SELECT "dayId", "startsAt", "endsAt" FROM jsonb_to_recordset($1)
       AS p("dayId" bigint, "startsAt" timestamptz, "endsAt" timestamptz)
     WHERE "startsAt" > clock_timestamp()
     ON CONFLICT (day_id, starts_at) DO NOTHING`,
    [JSON.stringify(slots)],
  )
}

export async function ensureProfileAvailability(mentorId) {
  const now = Date.now()
  const date = campusDate(now)
  const needsRefresh = `id = $1 AND mentorship_generated_on IS DISTINCT FROM $2
    AND profile_data->'mentorship'->>'enabled' = 'true' AND ${mentorEligibility}`
  const { rowCount } = await query(`SELECT 1 FROM users WHERE ${needsRefresh}`, [mentorId, date])
  if (!rowCount) return

  await transaction(async (db) => {
    const { rows: [mentor] } = await db.query(
      `UPDATE users SET mentorship_generated_on = $2 WHERE ${needsRefresh}
       RETURNING profile_data->'mentorship' AS settings`,
      [mentorId, date],
    )
    if (mentor) await syncProfileAvailability(db, mentorId, mentor.settings, now)
  })
}
