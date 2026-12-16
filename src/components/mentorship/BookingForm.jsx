import { useCallback, useState } from 'react'
import { ArrowLeft, CalendarDays } from 'lucide-react'
import { api } from '../../lib/api'
import ModePicker from './ModePicker'
import { sessionDate, sessionTime, useMentorshipPolling } from './sessionDisplay'

export default function BookingForm({ mentor, mentorshipRequest, mode, onClose, onComplete }) {
  const current = mentorshipRequest?.session
  const [date, setDate] = useState(current?.date ?? '')
  const [slotId, setSlotId] = useState(null)
  const [description, setDescription] = useState(current?.description ?? mentorshipRequest?.message ?? '')
  const [modes, setModes] = useState(current?.modes || [])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [refresh, setRefresh] = useState(0)
  const load = useCallback(() => api.mentorSlots(mentor.id), [mentor.id])
  const { data, error } = useMentorshipPolling(load, refresh)
  const days = data?.days || []
  const day = days.find((item) => item.date === date) || days[0]
  const slot = day?.slots.find((item) => item.id === slotId)
  const selectedModes = modes.filter((item) => day?.modes.includes(item))
  const changing = mode === 'change'

  async function submit(event) {
    event.preventDefault()
    if (busy || slot?.status !== 'available') return
    setNotice('')
    setBusy(true)
    try {
      const fields = { slotId: slot.id, description, modes: selectedModes }
      const { request } = changing
        ? await api.changeRequestSlot(mentorshipRequest.id, fields)
        : await api.createRequest({ ...fields, expertId: mentor.id })
      onComplete(request)
    } catch (err) {
      setNotice(err.message)
      setRefresh((current) => current + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="session-panel">
      <button className="button button--ghost button--sm session-back" type="button" onClick={onClose}>
        <ArrowLeft size={15} /> Back
      </button>
      <header className="session-panel-heading">
        <CalendarDays size={21} aria-hidden="true" />
        <div>
          <h2>{changing ? current ? 'Change slot with' : 'Choose a slot with' : 'Request mentorship from'} {mentor.name}</h2>
          <p>All times are in Dhaka. Availability updates automatically.</p>
          {current && <p>Current slot · {sessionDate(current.date)} · {sessionTime(current.startsAt, current.endsAt)}</p>}
        </div>
      </header>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading time slots…</p>}
      {data && !day && <p className="session-empty">This mentor has no upcoming slots.</p>}
      {day && (
        <form className="session-form" onSubmit={submit}>
          <label>
            Session date
            <select value={day.date} onChange={(event) => {
              setDate(event.target.value)
              setSlotId(null)
              setNotice('')
            }}>
              {days.map((item) => <option value={item.date} key={item.id}>{sessionDate(item.date)}</option>)}
            </select>
          </label>
          <fieldset className="session-slot-picker">
            <legend>{day.durationMinutes}-minute slots</legend>
            <div className="session-slot-grid">
              {day.slots.map((item) => (
                <label className="session-slot" key={item.id} data-status={item.status}>
                  <input
                    type="radio" name="mentorship-slot" value={item.id}
                    checked={slotId === item.id} disabled={item.status !== 'available'}
                    onChange={() => {
                      setSlotId(item.id)
                      setNotice('')
                    }}
                  />
                  <span>
                    <strong>{sessionTime(item.startsAt, item.endsAt)}</strong>
                    <small>{item.status}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {slot && slot.status !== 'available' && (
            <p className="session-empty" role="status">That slot is no longer available. Choose another time.</p>
          )}
          {slot?.status === 'available' && (
            <>
              <ModePicker modes={day.modes} selected={selectedModes} onChange={setModes} />
              <label>
                What would you like to discuss? <span className="session-optional">(optional)</span>
                <textarea rows={3} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} />
              </label>
              {changing && mentorshipRequest.status === 'accepted' && (
                <p className="session-note">Your mentor will need to approve the new time.</p>
              )}
              <button className="button button--primary" disabled={!selectedModes.length || busy || Boolean(error)}>
                {busy ? 'Saving…' : changing && current ? 'Change slot' : 'Send request'}
              </button>
            </>
          )}
          {notice && <p className="inline-error" role="alert">{notice}</p>}
        </form>
      )}
    </section>
  )
}
