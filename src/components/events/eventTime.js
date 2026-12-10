// Event times are stored in UTC and shown in the viewer's local time.

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const fullDayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'short' })

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

// For the calendar tile on a card: { month: 'Dec', day: 12 }.
export function dateTile(startsAt) {
  const d = new Date(startsAt)
  return { month: monthFmt.format(d), day: d.getDate() }
}

// "Fri, 12 Dec · 3:00 PM – 5:00 PM", or the full range across days.
export function formatEventWhen(startsAt, endsAt) {
  const start = new Date(startsAt)
  const day = start.getFullYear() === new Date().getFullYear() ? dayFmt : fullDayFmt
  if (!endsAt) return `${day.format(start)} · ${timeFmt.format(start)}`
  const end = new Date(endsAt)
  if (sameDay(start, end)) return `${day.format(start)} · ${timeFmt.format(start)} – ${timeFmt.format(end)}`
  return `${day.format(start)}, ${timeFmt.format(start)} – ${day.format(end)}, ${timeFmt.format(end)}`
}

// <input type="datetime-local"> works in local time without a zone.
export function toLocalInput(value) {
  if (!value) return ''
  const d = new Date(value)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function fromLocalInput(value) {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
