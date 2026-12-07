import { useEffect, useState } from 'react'
import { BadgeCheck, UserRoundCheck } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from '../dashboard/Avatar'
import RailCard from './RailCard'

// A few verified mentors, linking to the mentorship page.
export default function MentorsCard({ userId, onOpenMentorship }) {
  const [mentors, setMentors] = useState([])

  useEffect(() => {
    let alive = true
    api.experts()
      .then((res) => {
        if (alive) setMentors((res.experts || []).filter((m) => m.id !== userId).slice(0, 3))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [userId])

  if (mentors.length === 0) return null

  return (
    <RailCard
      icon={UserRoundCheck}
      title="Mentors"
      action={
        <button type="button" className="rail-action" onClick={onOpenMentorship}>
          Find more
        </button>
      }
    >
      <ul className="rail-mentor-list">
        {mentors.map((m) => (
          <li key={m.id}>
            <button type="button" onClick={onOpenMentorship}>
              <Avatar name={m.name} size="sm" />
              <span className="rail-mentor-text">
                <strong>
                  {m.name}
                  <BadgeCheck size={12} />
                </strong>
                <small>{m.expertise || m.headline}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </RailCard>
  )
}
