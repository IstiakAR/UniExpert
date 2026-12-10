import { useEffect, useState } from 'react'
import { CalendarDays, Plus } from 'lucide-react'
import { api } from '../../lib/api'
import EmptyState from '../dashboard/EmptyState'
import EventCard from '../events/EventCard'
import EventForm from '../events/EventForm'
import '../events/events.css'

// The group's upcoming events; members can add one for the group.
export default function GroupEventsTab({ group, onOpenEvent }) {
  const [events, setEvents] = useState(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    let alive = true
    api.events({ scope: 'upcoming', groupId: group.id, limit: 50 })
      .then((res) => {
        if (alive) setEvents(res.events)
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
    return () => {
      alive = false
    }
  }, [group.id])

  return (
    <div className="group-tab">
      {creating ? (
        <EventForm
          fixedGroup={group}
          onCancel={() => setCreating(false)}
          onSaved={(event) => {
            setCreating(false)
            onOpenEvent(event.id)
          }}
        />
      ) : (
        <div className="account-settings-actions">
          <button type="button" className="button button--primary button--sm" onClick={() => setCreating(true)}>
            <Plus size={15} /> New group event
          </button>
        </div>
      )}
      {error && <p className="inline-error" role="alert">{error}</p>}
      {events === null ? (
        !error && <div className="loading-state">Loading events…</div>
      ) : events.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No upcoming events"
          message="Plan a study session or meetup that only this group's members can see."
        />
      ) : (
        <div className="event-list">
          {events.map((event) => (
            <EventCard key={event.id} event={event} onOpen={onOpenEvent} />
          ))}
        </div>
      )}
    </div>
  )
}
