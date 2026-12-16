const modes = ['video', 'audio', 'text']
const minute = 60_000
const campusCalendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit',
})

export const campusDate = (time) => campusCalendar.format(time)

export function parseModes(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > modes.length) return null
  const selected = modes.filter((mode) => input.includes(mode))
  return selected.length === input.length ? selected : null
}

export function makeSchedule(fields, now = Date.now()) {
  const { date, startTime, endTime, durationMinutes } = fields || {}
  const selectedModes = parseModes(fields?.modes)
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof startTime !== 'string' || !timePattern.test(startTime) ||
      typeof endTime !== 'string' || !timePattern.test(endTime) ||
      !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 60 ||
      !selectedModes) return null

  const start = Date.parse(`${date}T${startTime}:00+06:00`)
  const end = Date.parse(`${date}T${endTime}:00+06:00`)
  if (!Number.isFinite(start) || !Number.isFinite(end) || campusDate(start) !== date ||
      end <= now || end - start < durationMinutes * minute || start > now + 366 * 24 * 60 * minute) {
    return null
  }

  const slots = []
  const duration = durationMinutes * minute
  // Full sessions fit inside 60-minute blocks. Each block is followed by
  // a 10-minute break, even when the selected duration leaves spare time.
  for (let block = start; block < end; block += 70 * minute) {
    const limit = Math.min(block + 60 * minute, end)
    for (let slot = block; slot + duration <= limit; slot += duration) {
      slots.push({ startsAt: new Date(slot), endsAt: new Date(slot + duration) })
    }
  }
  return {
    date, startsAt: new Date(start), endsAt: new Date(end), durationMinutes,
    modes: selectedModes, slots,
  }
}
