import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { fromLocalInput, toLocalInput } from './eventTime'

// Create (no `event`) or edit (`event` given) an event. On create the
// audience is everyone or one of the user's groups; `fixedGroup` locks it
// to one group (used from a group's page). The audience cannot change later.
export default function EventForm({ event = null, fixedGroup = null, onCancel, onSaved }) {
  const editing = Boolean(event)
  const [title, setTitle] = useState(event?.title || '')
  const [description, setDescription] = useState(event?.description || '')
  const [location, setLocation] = useState(event?.location || '')
  const [startsAt, setStartsAt] = useState(toLocalInput(event?.startsAt))
  const [endsAt, setEndsAt] = useState(toLocalInput(event?.endsAt))
  const [groupId, setGroupId] = useState(fixedGroup ? String(fixedGroup.id) : '')
  const [groups, setGroups] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (editing || fixedGroup) return undefined
    let alive = true
    api.groups()
      .then((res) => {
        if (alive) setGroups(res.groups || [])
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [editing, fixedGroup])

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    setError('')
    const fields = {
      title: title.trim(),
      description: description.trim(),
      location: location.trim(),
      startsAt: fromLocalInput(startsAt),
      endsAt: fromLocalInput(endsAt),
    }
    if (!fields.startsAt) {
      setError('Pick a start date and time.')
      return
    }
    if (fields.endsAt && fields.endsAt <= fields.startsAt) {
      setError('The event must end after it starts.')
      return
    }
    setBusy(true)
    try {
      const res = editing
        ? await api.updateEvent(event.id, fields)
        : await api.createEvent({ ...fields, groupId: groupId || null })
      onSaved(res.event)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const minStart = editing ? undefined : toLocalInput(new Date())

  return (
    <form className="help-ask-form event-form" onSubmit={submit}>
      <h2 className="event-form-title">{editing ? 'Edit event' : 'New event'}</h2>
      <label className="help-field">
        <span>Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={120} required />
      </label>
      <div className="event-form-row">
        <label className="help-field">
          <span>Starts</span>
          <input
            type="datetime-local"
            value={startsAt}
            min={minStart}
            onChange={(e) => setStartsAt(e.target.value)}
            required
          />
        </label>
        <label className="help-field">
          <span>Ends (optional)</span>
          <input
            type="datetime-local"
            value={endsAt}
            min={startsAt || minStart}
            onChange={(e) => setEndsAt(e.target.value)}
          />
        </label>
      </div>
      <label className="help-field">
        <span>Location (optional)</span>
        <input
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          maxLength={120}
          placeholder="e.g. TSC Auditorium, or an online link"
        />
      </label>
      <label className="help-field">
        <span>Description (optional)</span>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={4} />
      </label>
      {!editing && (
        <label className="help-field">
          <span>Who can see it</span>
          {fixedGroup ? (
            <input value={`Members of ${fixedGroup.name}`} disabled />
          ) : (
            <select value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">Everyone on UniExpert</option>
              {groups.map((g) => (
                <option key={g.id} value={String(g.id)}>
                  Members of {g.name}
                </option>
              ))}
            </select>
          )}
        </label>
      )}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="account-settings-actions">
        <button type="submit" className="button button--primary button--sm" disabled={busy}>
          {busy ? 'Saving…' : editing ? 'Save changes' : 'Create event'}
        </button>
        <button type="button" className="button button--ghost button--sm" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}
