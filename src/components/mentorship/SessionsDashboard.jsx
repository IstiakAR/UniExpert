import { useState } from 'react'
import { CalendarDays, DoorOpen, History } from 'lucide-react'
import { api } from '../../lib/api'
import MentorSchedule from './MentorSchedule'
import SessionRoom from './SessionRoom'
import { modeLabels, sessionDate, sessionTime, useMentorshipPolling } from './sessionDisplay'

function BookingCard({ booking, highlighted, onJoin, actions }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = booking.status === 'in progress'
  const canJoin = active && booking.roomCreatedAt

  async function join() {
    if (busy || !canJoin) return
    setBusy(true)
    setError('')
    const started = performance.now()
    try {
      const access = await api.joinMentorshipRoom(booking.id)
      const remaining = Date.parse(access.expiresAt) - access.serverTime - (performance.now() - started)
      onJoin({ booking, access, deadline: performance.now() + Math.max(0, remaining) })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className={`session-entry${highlighted ? ' session-entry--focused' : ''}`}>
      <div className="session-entry-heading">
        <h3>{booking.title}</h3>
        <span className="session-tag" data-status={booking.status}>{booking.status}</span>
      </div>
      <p>{booking.hosting ? 'Hosting' : 'Attending'} · {booking.otherName}</p>
      <p>{sessionDate(booking.date)} · {sessionTime(booking.startsAt, booking.endsAt)} Dhaka</p>
      <p>{booking.modes.map((mode) => modeLabels[mode]).join(' · ')}</p>
      {booking.description && <p className="session-description">{booking.description}</p>}
      {actions && <div className="session-actions">{actions}</div>}
      {active && !booking.roomCreatedAt && <p className="session-note">The mentor has yet to open the room.</p>}
      {booking.status === 'confirmed' && booking.roomCreatedAt && (
        <p className="session-note">Room ready. You can enter when your session starts.</p>
      )}
      {canJoin && (
        <div className="session-actions">
          <button className="button button--primary button--sm" type="button" onClick={join} disabled={busy}>
            <DoorOpen size={15} /> {busy ? 'Joining…' : 'Join room'}
          </button>
        </div>
      )}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </article>
  )
}

export default function SessionsDashboard({ user, bookingId, requestRefresh, isMentor, requestActions }) {
  const [refresh, setRefresh] = useState(0)
  const [notice, setNotice] = useState('')
  const [room, setRoom] = useState(null)
  const { data, error } = useMentorshipPolling(api.mentorshipDashboard, refresh + requestRefresh, room ? 15000 : 4000)
  const focused = data?.bookings.find((booking) => booking.id === bookingId)
  const otherBookings = data?.bookings.filter((booking) => booking.id !== bookingId) || []
  const current = otherBookings.filter((booking) => ['confirmed', 'in progress'].includes(booking.status))
  const history = otherBookings.filter((booking) => ['completed', 'missed'].includes(booking.status))
  const focusedIsPast = ['completed', 'missed'].includes(focused?.status)
  const hasSchedule = Boolean(data?.days.length)
  const accepted = data?.acceptedRequests || []

  function reload() {
    setRefresh((value) => value + 1)
  }

  if (room) {
    return <SessionRoom {...room} userId={user.id} onClose={(message) => {
      setRoom(null)
      setNotice(message || '')
      reload()
    }} />
  }

  return (
    <div className="session-dashboard">
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="session-notice" role="status">{notice}</p>}
      {!data && !error && <p role="status">Loading your sessions…</p>}
      {data && bookingId && !focused && <p className="session-empty">That booking is unavailable.</p>}
      {focused && (
        <section className="session-panel">
          <h2>Selected booking</h2>
          <BookingCard booking={focused} highlighted onJoin={setRoom}
            actions={focused.status === 'confirmed' && requestActions(focused.requestId)} />
        </section>
      )}
      {data && (hasSchedule || accepted.length > 0 || current.length > 0 || !focused || focusedIsPast) && (
        <section className="session-panel">
          <h2><CalendarDays size={18} /> Upcoming and active</h2>
          {current.map((booking) => (
            <BookingCard key={booking.id} booking={booking} onJoin={setRoom}
              actions={booking.status === 'confirmed' && requestActions(booking.requestId)} />
          ))}
          {accepted.map((request) => (
            <article className="session-entry" key={request.id}>
              <div className="session-entry-heading">
                <h3>{request.otherName}</h3>
                <span className="session-tag" data-status="confirmed">Accepted · Awaiting booking</span>
              </div>
              <p className="session-description">{request.message}</p>
              {request.hosting ? (
                <p>The learner can request a time from your availability.</p>
              ) : (
                <div className="session-actions">{requestActions(request.id)}</div>
              )}
            </article>
          ))}
          {hasSchedule ? (
            <MentorSchedule days={data.days} bookings={data.bookings} today={data.today}
              serverTime={data.serverTime} onRefresh={reload} />
          ) : isMentor ? (
            <a className="session-note" href="#profile">Set mentor availability in My Profile.</a>
          ) : current.length === 0 && accepted.length === 0 && (!focused || focusedIsPast) && (
            <p className="session-empty">You have no upcoming bookings.</p>
          )}
        </section>
      )}
      {data && (history.length > 0 || !focusedIsPast) && (
        <section className="session-panel">
          <h2><History size={18} /> Session history</h2>
          {history.length === 0 && <p className="session-empty">Your past sessions will appear here.</p>}
          {history.map((booking) => <BookingCard key={booking.id} booking={booking} onJoin={setRoom} />)}
        </section>
      )}
    </div>
  )
}
