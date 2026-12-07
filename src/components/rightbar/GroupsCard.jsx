import { useEffect, useState } from 'react'
import { ChevronRight, Users } from 'lucide-react'
import { api } from '../../lib/api'
import { countLabel } from '../dashboard/shared'
import { GROUPS_CHANGED } from '../groups/events'
import RailCard from './RailCard'

export default function GroupsCard({ onOpenGroups, onOpenGroup }) {
  const [data, setData] = useState(null)

  useEffect(() => {
    let alive = true
    function load() {
      api.groups()
        .then((res) => {
          if (alive) setData(res)
        })
        .catch(() => {})
    }
    load()
    window.addEventListener(GROUPS_CHANGED, load)
    return () => {
      alive = false
      window.removeEventListener(GROUPS_CHANGED, load)
    }
  }, [])

  if (!data) return null
  const groups = data.groups.slice(0, 4)

  return (
    <RailCard
      icon={Users}
      title="Your groups"
      action={
        <button type="button" className="rail-action" onClick={onOpenGroups}>
          See all
        </button>
      }
    >
      {data.invites.length > 0 && (
        <button type="button" className="rail-invite-banner" onClick={onOpenGroups}>
          {countLabel(data.invites.length, 'invitation')} waiting
          <ChevronRight size={14} />
        </button>
      )}
      {groups.length === 0 ? (
        <p className="rail-empty">
          {data.canCreate ? 'Start a group for a course or a project team.' : 'Groups you join appear here.'}
        </p>
      ) : (
        <ul className="rail-group-links">
          {groups.map((g) => (
            <li key={g.id}>
              <button type="button" onClick={() => onOpenGroup(g.id)}>
                <span className="rail-group-mark">{g.name.slice(0, 1).toUpperCase()}</span>
                <span className="rail-group-text">
                  <strong>{g.name}</strong>
                  <small>{countLabel(g.memberCount, 'member')}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </RailCard>
  )
}
