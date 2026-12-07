import { BadgeCheck, X } from 'lucide-react'
import Avatar from '../dashboard/Avatar'
import RolePill from './RolePill'
import { ROLE_LABELS } from './roles'

function MemberRow({ member, canRemove, busy, onRemove }) {
  const pending = member.status === 'invited'
  return (
    <li className="group-member">
      <Avatar name={member.name} size="sm" />
      <span className="group-member-name">
        <strong>
          {member.name}
          {member.verified && <BadgeCheck size={13} />}
        </strong>
        <small>{member.headline || ROLE_LABELS[member.role]}</small>
      </span>
      <RolePill role={member.role} />
      {pending && <span className="group-badge">Invited</span>}
      {canRemove && (
        <button
          type="button"
          className="icon-button"
          aria-label={pending ? `Withdraw invite to ${member.name}` : `Remove ${member.name}`}
          title={pending ? 'Withdraw invite' : 'Remove from group'}
          disabled={busy}
          onClick={() => onRemove(member)}
        >
          <X size={15} />
        </button>
      )}
    </li>
  )
}

export default function GroupMembersTab({ group, isCreator, busy, onRemove }) {
  const active = group.members.filter((m) => m.status === 'active')
  const invited = group.members.filter((m) => m.status === 'invited')

  return (
    <div className="group-tab">
      <section className="group-panel">
        <ul className="group-member-list">
          {active.map((m) => (
            <MemberRow
              key={m.id}
              member={m}
              canRemove={isCreator && m.id !== group.ownerId}
              busy={busy}
              onRemove={onRemove}
            />
          ))}
        </ul>
      </section>

      {invited.length > 0 && (
        <section className="group-panel">
          <h3 className="group-subhead">Waiting for a reply · {invited.length}</h3>
          <ul className="group-member-list">
            {invited.map((m) => (
              <MemberRow key={m.id} member={m} canRemove={isCreator} busy={busy} onRemove={onRemove} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
