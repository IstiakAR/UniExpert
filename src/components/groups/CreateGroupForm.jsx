import { useState } from 'react'
import { X } from 'lucide-react'
import { api } from '../../lib/api'
import MemberPicker from './MemberPicker'

export default function CreateGroupForm({ onCancel, onCreated }) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [members, setMembers] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await api.createGroup({
        name: name.trim(),
        description: description.trim(),
        memberIds: members.map((m) => m.id),
      })
      onCreated(res.group, res.invited)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <form className="group-panel" onSubmit={submit}>
      <div className="group-panel-head">
        <h2>New group</h2>
        <button type="button" className="icon-button" aria-label="Cancel" onClick={onCancel}>
          <X size={16} />
        </button>
      </div>
      <label className="group-field">
        <span>Name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. CSE 2101 Study Circle"
          maxLength={60}
          required
        />
      </label>
      <label className="group-field">
        <span>
          Description <small>(optional)</small>
        </span>
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What is this group for?"
          maxLength={300}
          rows={2}
        />
      </label>
      <div className="group-field">
        <span>Add people</span>
        <MemberPicker selected={members} onChange={setMembers} />
        <small className="group-hint">Each person gets an invitation they can accept or decline.</small>
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="group-panel-foot">
        <button type="button" className="button button--ghost button--sm" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          className="button button--primary button--sm"
          disabled={busy || name.trim().length < 3}
        >
          {busy ? 'Creating…' : 'Create group'}
        </button>
      </div>
    </form>
  )
}
