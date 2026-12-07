import { useState } from 'react'
import { api } from '../../lib/api'
import MemberPicker from './MemberPicker'

// Only the group's creator sees this tab.
export default function AddPeopleTab({ group, onInvited }) {
  const [selected, setSelected] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function invite() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await api.addGroupMembers(group.id, selected.map((m) => m.id))
      setNotice(res.invited === 1 ? 'Invitation sent.' : `${res.invited} invitations sent.`)
      setSelected([])
      onInvited(res.group)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="group-tab">
      <section className="group-panel">
        <p className="group-hint">
          Search for students, alumni, experts or faculty. Each person gets an invitation they can accept or decline.
        </p>
        <MemberPicker
          selected={selected}
          onChange={setSelected}
          excludeIds={group.members.map((m) => m.id)}
        />
        {notice && <p className="notice" role="status">{notice}</p>}
        {error && <p className="inline-error" role="alert">{error}</p>}
        {selected.length > 0 && (
          <div className="group-panel-foot">
            <button type="button" className="button button--primary button--sm" disabled={busy} onClick={invite}>
              {busy ? 'Sending…' : selected.length === 1 ? 'Send invitation' : `Send ${selected.length} invitations`}
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
