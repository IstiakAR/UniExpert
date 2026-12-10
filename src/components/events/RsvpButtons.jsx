import { Check, Star } from 'lucide-react'

// Going / Interested toggles. Clicking the active one withdraws the RSVP.
export default function RsvpButtons({ status, busy, onChange }) {
  return (
    <div className="event-rsvp" role="group" aria-label="Your RSVP">
      <button
        type="button"
        className={`button button--sm ${status === 'going' ? 'button--primary' : 'button--ghost'}`}
        aria-pressed={status === 'going'}
        disabled={busy}
        onClick={() => onChange(status === 'going' ? null : 'going')}
      >
        <Check size={14} /> Going
      </button>
      <button
        type="button"
        className={`button button--sm ${status === 'interested' ? 'button--primary' : 'button--ghost'}`}
        aria-pressed={status === 'interested'}
        disabled={busy}
        onClick={() => onChange(status === 'interested' ? null : 'interested')}
      >
        <Star size={14} /> Interested
      </button>
    </div>
  )
}
