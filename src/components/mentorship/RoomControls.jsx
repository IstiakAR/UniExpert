import { useState } from 'react'
import { Clock3, UserPlus } from 'lucide-react'
import { api } from '../../lib/api'

export default function RoomControls({ id, access, state, onUpdate, onExtend }) {
  const [minutes, setMinutes] = useState('5')
  const [capacity, setCapacity] = useState(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const { connectionId } = access
  const approved = state.approved
  const invitedCount = approved.filter((learner) => learner.invited).length

  async function run(action) {
    if (saving) return
    setSaving(true)
    setMessage(null)
    try {
      setMessage({ text: await action() })
      onUpdate()
    } catch (err) {
      setMessage({ text: err.message, error: true })
    } finally {
      setSaving(false)
    }
  }

  return (
    <aside className="room-controls" aria-label="Host controls">
      <h3>Host controls</h3>
      {!!message && <p className={message.error ? 'inline-error' : 'session-note'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      <form className="room-control-form" onSubmit={(event) => {
        event.preventDefault()
        run(async () => {
          const result = await api.extendMentorshipRoom(id, connectionId, Number(minutes))
          onExtend(result)
          return `Added ${minutes} min to the session.`
        })
      }}>
        <label>Add minutes <input type="number" min="1" max="30" value={minutes} required onChange={(event) => setMinutes(event.target.value)} /></label>
        <button type="submit" className="button button--ghost button--sm" disabled={saving}><Clock3 size={14} /> Add time</button>
      </form>
      <form className="room-control-form" onSubmit={(event) => {
        event.preventDefault()
        run(async () => {
          const result = await api.changeRoomCapacity(id, connectionId, Number(capacity ?? state.capacity))
          setCapacity(null)
          return `Room limit set to ${result.capacity} learners.`
        })
      }}>
        <label>Learner limit <input type="number" min={invitedCount + 1} max={state.maxGuests}
          value={capacity ?? state.capacity} required onChange={(event) => setCapacity(event.target.value)} /></label>
        <button type="submit" className="button button--ghost button--sm" disabled={saving || !capacity}>Save limit</button>
      </form>
      <p className="session-note">{invitedCount} invited · One place reserved for the booked learner</p>
      <div className="room-approval-list">
        <h3>Approved requests</h3>
        {approved.length ? (
          <ul>
            {approved.map((learner) => (
              <li key={learner.id}>
                <span>{learner.name}</span>
                <button type="button" className="button button--ghost button--sm"
                  disabled={saving || (!learner.invited && invitedCount + 1 >= state.capacity)}
                  onClick={() => run(async () => {
                    await api.inviteMentorshipGuest(id, connectionId, learner.id, !learner.invited)
                    return learner.invited ? 'Invitation removed.' : 'Invitation sent.'
                  })}>
                  {!learner.invited && <UserPlus size={14} />} {learner.invited ? 'Remove' : 'Invite'}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="session-note">No other approved learners.</p>}
      </div>
    </aside>
  )
}
