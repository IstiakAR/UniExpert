import { useEffect, useState } from 'react'
import { CalendarDays, Plus } from 'lucide-react'
import { api } from '../../lib/api'
import EmptyState from '../dashboard/EmptyState'
import EventCard from './EventCard'
import EventDetail from './EventDetail'
import EventForm from './EventForm'
import './events.css'

const TABS = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'mine', label: 'My events' },
  { id: 'past', label: 'Past' },
]

function queryFor(tab) {
  return tab === 'past' ? { scope: 'past' } : tab === 'mine' ? { scope: 'upcoming', mine: true } : { scope: 'upcoming' }
}

// Which event is open lives in the URL (#event-<id>), so the dashboard owns
// it: `openEventId` shows that event, `onOpenEvent` opens one, `onBack`
// returns to the list.
export default function EventsPage({ user, term = '', openEventId = null, onOpenEvent, onBack, onOpenPerson, onOpenGroup }) {
  const [tab, setTab] = useState('upcoming')
  const [events, setEvents] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (openEventId) return undefined
    let alive = true
    api.events(queryFor(tab))
      .then((res) => {
        if (!alive) return
        setEvents(res.events)
        setHasMore(Boolean(res.hasMore))
        setError('')
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
    return () => {
      alive = false
    }
  }, [tab, openEventId, reloadKey])

  function switchTab(next) {
    if (next === tab) return
    setEvents(null)
    setTab(next)
  }

  async function loadMore() {
    setLoadingMore(true)
    try {
      const res = await api.events({ ...queryFor(tab), offset: events.length })
      setEvents((prev) => {
        const seen = new Set(prev.map((e) => String(e.id)))
        return [...prev, ...res.events.filter((e) => !seen.has(String(e.id)))]
      })
      setHasMore(Boolean(res.hasMore))
    } catch (err) {
      setError(err.message)
    } finally {
      setLoadingMore(false)
    }
  }

  async function rsvp(event, status) {
    setBusyId(event.id)
    setError('')
    try {
      const res = await api.rsvpEvent(event.id, status)
      setEvents((prev) => prev.map((e) => (e.id === event.id ? { ...e, ...res.event } : e)))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  if (openEventId) {
    return (
      <EventDetail
        key={openEventId}
        eventId={openEventId}
        user={user}
        onBack={onBack}
        onOpenPerson={onOpenPerson}
        onOpenGroup={onOpenGroup}
        onDeleted={(event) => {
          setNotice(`“${event.title}” was deleted.`)
          setReloadKey((k) => k + 1)
          onBack()
        }}
      />
    )
  }

  const needle = term.trim().toLowerCase()
  const shown = (events || []).filter(
    (e) =>
      !needle ||
      [e.title, e.description, e.location, e.organizer.name, e.group?.name]
        .filter(Boolean)
        .some((field) => field.toLowerCase().includes(needle)),
  )

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>Events</h1>
          <p className="page-subtitle">Talks, workshops, meetups and group sessions on and around campus.</p>
        </div>
        {!creating && (
          <button type="button" className="button button--primary button--sm" onClick={() => setCreating(true)}>
            <Plus size={15} /> New event
          </button>
        )}
      </section>

      {creating && (
        <EventForm
          onCancel={() => setCreating(false)}
          onSaved={(event) => {
            setCreating(false)
            onOpenEvent(event.id)
          }}
        />
      )}

      <div className="mentor-tabs" role="tablist" aria-label="Events">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'is-active' : undefined}
            onClick={() => switchTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      {events === null ? (
        !error && (
          <div className="loading-state">
            <span className="spinner" /> Loading events…
          </div>
        )
      ) : shown.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={
            needle
              ? 'No matching events'
              : tab === 'past'
                ? 'No past events yet'
                : tab === 'mine'
                  ? 'Nothing on your calendar'
                  : 'No upcoming events'
          }
          message={
            needle
              ? `Nothing matches “${term.trim()}”.`
              : tab === 'mine'
                ? 'Events you organise or RSVP to show up here.'
                : 'Organise a study session, a talk or a meetup and invite the campus.'
          }
        />
      ) : (
        <div className="event-list">
          {shown.map((event) => (
            <EventCard key={event.id} event={event} busy={busyId === event.id} onOpen={onOpenEvent} onRsvp={rsvp} />
          ))}
        </div>
      )}

      {hasMore && !needle && (
        <button type="button" className="button button--ghost button--sm event-load-more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load more events'}
        </button>
      )}
    </div>
  )
}
