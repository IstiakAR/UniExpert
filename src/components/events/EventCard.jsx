import { MapPin, Users } from 'lucide-react'
import RsvpButtons from './RsvpButtons'
import { dateTile, formatEventWhen } from './eventTime'

export default function EventCard({ event, busy, onOpen, onRsvp }) {
  const tile = dateTile(event.startsAt)
  return (
    <article className={`event-card${event.isPast ? ' is-past' : ''}`}>
      <button type="button" className="event-card-main" onClick={() => onOpen(event.id)}>
        <span className="event-date-tile" aria-hidden="true">
          <small>{tile.month}</small>
          <strong>{tile.day}</strong>
        </span>
        <span className="event-card-body">
          <strong className="event-card-title">{event.title}</strong>
          <span className="event-card-when">{formatEventWhen(event.startsAt, event.endsAt)}</span>
          <span className="event-card-meta">
            {event.location && (
              <span>
                <MapPin size={12} /> {event.location}
              </span>
            )}
            {event.group && (
              <span className="event-group-badge">
                <Users size={12} /> {event.group.name}
              </span>
            )}
            <span>by {event.organizer.name}</span>
          </span>
          <span className="event-card-counts">
            {event.goingCount} going · {event.interestedCount} interested
          </span>
        </span>
      </button>
      {!event.isPast && onRsvp && (
        <RsvpButtons status={event.myStatus} busy={busy} onChange={(status) => onRsvp(event, status)} />
      )}
    </article>
  )
}
