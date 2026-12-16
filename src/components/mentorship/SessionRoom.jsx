import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { DoorOpen, SlidersHorizontal, Timer } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from '../dashboard/Avatar'
import RoomControls from './RoomControls'
import RoomConversation from './RoomConversation'
import SessionCall from './SessionCall'
import { sessionTime } from './sessionDisplay'

function formatCountdown(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export default function SessionRoom({ booking, access, deadline, userId, onClose }) {
  const [state, setState] = useState(null)
  const [connectionError, setConnectionError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [showControls, setShowControls] = useState(false)
  const [seconds, setSeconds] = useState(null)
  const [expiresAt, setExpiresAt] = useState(access.expiresAt)
  const deadlineRef = useRef(deadline)
  const leaveTimer = useRef(null)
  const { id, modes } = booking
  const { connectionId, hosting } = access
  const participants = state?.participants || []
  const expired = seconds === 0
  const endRoom = useEffectEvent((message) => onClose(message))

  const syncTime = useCallback((result, latency = 0) => {
    deadlineRef.current = performance.now() + Math.max(0, Date.parse(result.expiresAt) - result.serverTime - latency)
    setExpiresAt(result.expiresAt)
    setSeconds(Math.max(0, Math.ceil((deadlineRef.current - performance.now()) / 1000)))
  }, [])

  useEffect(() => {
    function tick() {
      setSeconds(Math.max(0, Math.ceil((deadlineRef.current - performance.now()) / 1000)))
    }
    const timer = window.setInterval(tick, 250)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    window.clearTimeout(leaveTimer.current)
    function disconnect() {
      api.leaveMentorshipRoom(id, connectionId).catch(() => {})
    }
    window.addEventListener('pagehide', disconnect)
    return () => {
      window.removeEventListener('pagehide', disconnect)
      leaveTimer.current = window.setTimeout(disconnect, 0)
    }
  }, [id, connectionId])

  useEffect(() => {
    let active = true
    let timer

    async function poll() {
      const start = performance.now()
      try {
        const result = await api.mentorshipRoom(id, connectionId)
        if (!active) return
        syncTime(result, (performance.now() - start) / 2)
        setState(result)
        setConnectionError('')
      } catch (err) {
        if (!active) return
        if ([401, 403, 404, 409, 410].includes(err.status)) return endRoom(err.message)
        setConnectionError('Reconnecting…')
      }
      timer = window.setTimeout(poll, 1000)
    }

    poll()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [id, connectionId, refresh, syncTime])

  function reload() {
    setRefresh((value) => value + 1)
  }

  return (
    <section className="room-shell" aria-label="Mentorship room">
      <header className="room-header">
        <div className="room-heading">
          <Avatar size="md" name={booking.otherName} />
          <div>
            <h2>{booking.title}</h2>
            <p>{sessionTime(booking.startsAt, expiresAt)} Dhaka</p>
          </div>
        </div>
        <div className="room-header-actions">
          <span className="room-timer" data-low-time={seconds !== null && seconds < 60} aria-label="Time remaining">
            <Timer size={17} /> {seconds === null ? '—' : formatCountdown(seconds)}
          </span>
          {hosting && (
            <button className="button button--ghost button--sm" type="button" aria-expanded={showControls}
              onClick={() => setShowControls(!showControls)}>
              <SlidersHorizontal size={16} /> Host controls
            </button>
          )}
          <button className="button button--ghost button--sm" type="button" onClick={() => onClose()}>
            <DoorOpen size={16} /> Leave room
          </button>
        </div>
      </header>
      <div className={`room-content${hosting && showControls && state ? ' room-content--with-controls' : ''}`}>
        <div className="room-main">
          <div className="room-presence">
            <span role="status">{connectionError || (participants.length ? `${participants.length} in the room` : 'Connecting…')}</span>
            {participants.filter((person) => person.id !== userId).map((person) => (
              <span key={person.id} className="room-participant">{person.name}{person.hosting ? ' · Host' : ''}</span>
            ))}
          </div>
          {!expired && <SessionCall booking={booking} access={access} participants={participants} userId={userId} disabled={!state} />}
          {modes.includes('text') ? (
            <RoomConversation id={id} access={access} state={state} userId={userId} enabled={!expired} onSent={reload} />
          ) : <p className="room-chat-empty">Chat and attachments are unavailable for this booking.</p>}
        </div>
        {hosting && showControls && state && !expired && (
          <RoomControls id={id} access={access} state={state} onUpdate={reload} onExtend={syncTime} />
        )}
      </div>
    </section>
  )
}
