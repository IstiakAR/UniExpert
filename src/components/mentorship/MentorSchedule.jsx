import { useState } from 'react'
import { DoorOpen } from 'lucide-react'
import { api } from '../../lib/api'
import { modeLabels, sessionDate, sessionTime } from './sessionDisplay'

function AvailabilityWindow({ day, bookings, serverTime, onRefresh }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const inWindow = Date.parse(day.startsAt) <= serverTime && serverTime < Date.parse(day.endsAt)
  const booked = day.slots.filter((slot) => slot.status === 'booked').length
  const reserved = day.slots.filter((slot) => slot.status === 'reserved').length
  const available = day.slots.filter((slot) => slot.status === 'available').length

  async function createRoom() {
    setBusy(true)
    setError('')
    try {
      await api.openMentorshipRoom(day.id)
      setNotice('Room created. Confirmed participants have been notified.')
    } catch (err) {
      setError(err.message)
    } finally {
      onRefresh()
      setBusy(false)
    }
  }

  return (
    <article className="session-entry">
      <div className="session-entry-heading">
        <h3>{sessionDate(day.date)}</h3>
        <span className="session-tag" data-status="confirmed">
          {day.roomCreatedAt ? 'Room created' : inWindow ? 'Availability active' : 'Availability scheduled'}
        </span>
      </div>
      <p>{sessionTime(day.startsAt, day.endsAt)} Dhaka · {day.durationMinutes} min per slot</p>
      <p>{booked} booked · {reserved > 0 && `${reserved} reserved · `}{available} available · {day.modes.map((mode) => modeLabels[mode]).join(' · ')}</p>
      {day.slots.length > 0 && (
        <details className="session-schedule-details">
          <summary>View time slots</summary>
          <ul>
            {day.slots.map((slot) => (
              <li key={slot.id}>{sessionTime(slot.startsAt, slot.endsAt)} <span>{slot.status}</span></li>
            ))}
          </ul>
        </details>
      )}
      <details className="session-schedule-details session-day-bookings">
        <summary>View bookings</summary>
        {bookings.length ? (
          <ul className="session-day-bookings-list">
            {bookings.map((booking) => (
              <li key={booking.id}>
                <div className="session-entry-heading">
                  <strong>{booking.otherName}</strong>
                  <time dateTime={booking.startsAt}>{sessionTime(booking.startsAt, booking.endsAt)} Dhaka</time>
                </div>
                <p className="session-description">{booking.description || 'No discussion notes provided.'}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="session-note">No booked sessions for this date.</p>
        )}
      </details>
      {!day.roomCreatedAt && (
        <>
          {!inWindow && <p className="session-note">Room creation opens at the start of this window.</p>}
          <div className="session-actions">
            <button type="button" className="button button--primary button--sm"
              disabled={busy || !inWindow} onClick={createRoom}>
              <DoorOpen size={15} /> {busy ? 'Creating…' : 'Create room'}
            </button>
          </div>
        </>
      )}
      {notice && <p className="session-notice" role="status">{notice}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </article>
  )
}

export default function MentorSchedule({ days, bookings, today, serverTime, onRefresh }) {
  const [first, ...later] = days
  const bookingsByDate = new Map()
  for (const booking of bookings) {
    if (!booking.hosting) continue
    if (!bookingsByDate.has(booking.date)) bookingsByDate.set(booking.date, [])
    bookingsByDate.get(booking.date).push(booking)
  }
  for (const dayBookings of bookingsByDate.values()) {
    dayBookings.sort((firstBooking, nextBooking) => Date.parse(firstBooking.startsAt) - Date.parse(nextBooking.startsAt))
  }

  return (
    <div className="session-agenda">
      <h3>Mentor availability</h3>
      <AvailabilityWindow key={first.id} day={first} bookings={bookingsByDate.get(first.date) || []}
        serverTime={serverTime} onRefresh={onRefresh} />
      {later.length > 0 && (
        <details className="session-schedule-details">
          <summary>{first.date === today ? 'Later availability' : 'More availability'} ({later.length})</summary>
          <div className="session-agenda">
            {later.map((day) => (
              <AvailabilityWindow key={day.id} day={day} bookings={bookingsByDate.get(day.date) || []}
                serverTime={serverTime} onRefresh={onRefresh} />
            ))}
          </div>
        </details>
      )}
    </div>
  )
}
