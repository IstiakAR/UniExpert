import { useEffect, useState } from 'react'
import { BadgeCheck, Plus, Search, X } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from '../dashboard/Avatar'
import RolePill from './RolePill'
import { ROLE_LABELS } from './roles'

// Search-as-you-type people picker. `selected` is a list of user objects;
// `excludeIds` hides people who are already in the group.
export default function MemberPicker({ selected, onChange, excludeIds = [] }) {
  const [term, setTerm] = useState('')
  const [results, setResults] = useState([])

  useEffect(() => {
    const clean = term.trim()
    if (clean.length < 2) return undefined
    let alive = true
    const timer = setTimeout(() => {
      api.searchUsers(clean)
        .then((res) => {
          if (alive) setResults(res.users || [])
        })
        .catch(() => {
          if (alive) setResults([])
        })
    }, 220)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [term])

  const searching = term.trim().length >= 2
  const hidden = new Set([...excludeIds, ...selected.map((u) => u.id)])
  const visible = searching ? results.filter((u) => !hidden.has(u.id)) : []

  return (
    <div className="member-picker">
      {selected.length > 0 && (
        <div className="member-picker-chips">
          {selected.map((u) => (
            <span className="member-chip" key={u.id}>
              <Avatar name={u.name} size="xs" />
              {u.name}
              <button
                type="button"
                aria-label={`Remove ${u.name}`}
                onClick={() => onChange(selected.filter((item) => item.id !== u.id))}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <label className="member-picker-search">
        <Search size={14} />
        <input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Search people by name or email"
          aria-label="Search people to add"
        />
      </label>
      {visible.length > 0 && (
        <ul className="member-picker-results">
          {visible.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => {
                  onChange([...selected, u])
                  setTerm('')
                }}
              >
                <Avatar name={u.name} size="sm" />
                <span className="member-picker-name">
                  <strong>
                    {u.name}
                    {u.verified && <BadgeCheck size={13} />}
                  </strong>
                  <small>{u.headline || ROLE_LABELS[u.role]}</small>
                </span>
                <RolePill role={u.role} />
                <Plus size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {searching && visible.length === 0 && (
        <p className="member-picker-empty">No one matches “{term.trim()}”.</p>
      )}
    </div>
  )
}
