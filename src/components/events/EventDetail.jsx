import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Clock, MapPin, Pencil, Share2, Trash2, Users } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from '../dashboard/Avatar'
import EmptyState from '../dashboard/EmptyState'
import EventForm from './EventForm'
import RsvpButtons from './RsvpButtons'
import { formatEventWhen } from './eventTime'

export default function EventDetail({ eventId, user, onBack, onDeleted, onOpenPerson, onOpenGroup }) {
  const [event, setEvent] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    api.event(eventId)
      .then((res) => setEvent(res.event))
      .catch((err) => setError(err.message))
  }, [eventId])

  useEffect(() => {
    load()
  }, [load])

  async function rsvp(status) {
    setBusy(true)
    setError('')
    try {
      const res = await api.rsvpEvent(event.id, status)
      setEvent(res.event)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function share() {
    const link = `${window.location.origin}${window.location.pathname}#event-${event.id}`
    try {
      await navigator.clipboard.writeText(link)
      setNotice('Link to event copied.')
    } catch {
      setNotice(link)
    }
  }

  async function remove() {
    const ahead = !event.isPast && event.goingCount + event.interestedCount > 0
    const prompt = ahead
      ? `Delete “${event.title}”? People who RSVP’d will be told it was cancelled.`
      : `Delete “${event.title}”?`
    if (!window.confirm(prompt)) return
    setBusy(true)
    try {
      await api.deleteEvent(event.id)
      onDeleted(event)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const back = (
    <button type="button" className="back-link" onClick={onBack}>
      <ArrowLeft size={15} /> Events
    </button>
  )

  if (!event) {
    return (
      <div className="content-column">
        {back}
        {error ? (
          <EmptyState icon={CalendarDays} title="Event unavailable" message={error} />
        ) : (
          <div className="loading-state">
            <span className="spinner" /> Loading event…
          </div>
        )}
      </div>
    )
  }

  if (editing) {
    return (
      <div className="content-column">
        {back}
        <EventForm
          event={event}
          onCancel={() => setEditing(false)}
          onSaved={(saved) => {
            setEvent(saved)
            setEditing(false)
            setNotice('Event updated.')
          }}
        />
      </div>
    )
  }

  const going = event.attendees.filter((a) => a.status === 'going')
  const interested = event.attendees.filter((a) => a.status === 'interested')
  const canDelete = event.canEdit || user.role === 'admin'

  return (
    <div className="content-column">
      {back}

      <section className="event-hero">
        <p className="page-eyebrow">
          <span className="eyebrow-dot" />
          {event.isPast ? 'Past event' : 'Upcoming event'}
        </p>
        <h1>{event.title}</h1>
        <ul className="event-facts">
          <li>
            <Clock size={15} /> {formatEventWhen(event.startsAt, event.endsAt)}
          </li>
          {event.location && (
            <li>
              <MapPin size={15} /> {event.location}
            </li>
          )}
          <li>
            <Users size={15} />
            {event.group ? (
              <>
                Only members of{' '}
                <button type="button" className="event-inline-link" onClick={() => onOpenGroup(event.group.id)}>
                  {event.group.name}
                </button>
              </>
            ) : (
              'Open to everyone'
            )}
          </li>
        </ul>
        <p className="event-organizer">
          Organised by{' '}
          <button type="button" className="event-inline-link" onClick={() => onOpenPerson(event.organizer.id)}>
            {event.canEdit ? 'you' : event.organizer.name}
          </button>
        </p>

        <div className="event-hero-actions">
          {!event.isPast && <RsvpButtons status={event.myStatus} busy={busy} onChange={rsvp} />}
          <button type="button" className="button button--ghost button--sm" onClick={share}>
            <Share2 size={14} /> Share
          </button>
          {event.canEdit && (
            <button type="button" className="button button--ghost button--sm" onClick={() => setEditing(true)} disabled={busy}>
              <Pencil size={14} /> Edit
            </button>
          )}
          {canDelete && (
            <button type="button" className="button button--ghost button--sm is-danger" onClick={remove} disabled={busy}>
              <Trash2 size={14} /> Delete
            </button>
          )}
        </div>
      </section>

      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      {event.description && (
        <section className="event-section">
          <h2>About</h2>
          <p className="event-description">{event.description}</p>
        </section>
      )}

      <section className="event-section">
        <h2>
          Going · {event.goingCount}
          {event.interestedCount > 0 && <small> · {event.interestedCount} interested</small>}
        </h2>
        {going.length === 0 && interested.length === 0 ? (
          <p className="event-muted">Nobody has RSVP’d yet.</p>
        ) : (
          <ul className="event-attendees">
            {[...going, ...interested].map((a) => (
              <li key={a.id}>
                <button type="button" onClick={() => onOpenPerson(a.id)}>
                  <Avatar name={a.name} size="xs" />
                  <span>{a.name}</span>
                  {a.status === 'interested' && <small>interested</small>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
