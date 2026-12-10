import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronRight, Plus, Users } from 'lucide-react'
import { api } from '../../lib/api'
import EmptyState from '../dashboard/EmptyState'
import { countLabel } from '../dashboard/shared'
import CreateGroupForm from './CreateGroupForm'
import GroupDetail from './GroupDetail'
import { announce, GROUPS_CHANGED, NOTIFICATIONS_CHANGED } from './events'
import './groups.css'

function InvitationCard({ group, busy, onRespond }) {
  return (
    <article className="group-invite">
      <span className="group-card-icon">
        <Users size={18} />
      </span>
      <div className="group-invite-body">
        <strong>{group.name}</strong>
        <small>
          {group.invitedBy ? `${group.invitedBy} invited you` : 'You were invited'} ·{' '}
          {countLabel(group.memberCount, 'member')}
        </small>
      </div>
      <div className="group-invite-actions">
        <button type="button" className="button button--ghost button--sm" disabled={busy} onClick={() => onRespond(group, false)}>
          Decline
        </button>
        <button type="button" className="button button--primary button--sm" disabled={busy} onClick={() => onRespond(group, true)}>
          <Check size={14} /> Accept
        </button>
      </div>
    </article>
  )
}

function GroupRow({ group, onOpen }) {
  return (
    <li>
      <button type="button" className="group-row" onClick={() => onOpen(group.id)}>
        <span className="group-card-icon">
          <Users size={18} />
        </span>
        <span className="group-row-body">
          <strong>{group.name}</strong>
          {group.description && <span>{group.description}</span>}
        </span>
        <small>{countLabel(group.memberCount, 'member')}</small>
        <ChevronRight size={16} />
      </button>
    </li>
  )
}

// Which group is open lives in the URL (#group-<id>), so the dashboard owns
// it: `openGroupId` shows that group, `onOpenGroup` opens one, `onBack`
// returns to the list.
export default function GroupsPage({ user, term, openGroupId = null, onOpenGroup, onOpenEvent, onBack }) {
  const [data, setData] = useState({ canCreate: false, groups: [], invites: [] })
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [creating, setCreating] = useState(false)
  const [busyInvite, setBusyInvite] = useState(null)

  const load = useCallback(() => {
    api.groups()
      .then((res) => {
        setData(res)
        setError('')
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoaded(true))
  }, [])

  useEffect(() => {
    load()
    window.addEventListener(GROUPS_CHANGED, load)
    return () => window.removeEventListener(GROUPS_CHANGED, load)
  }, [load])

  async function respond(group, accept) {
    setBusyInvite(group.id)
    setError('')
    try {
      await api.respondToGroupInvite(group.id, accept)
      setNotice(accept ? `You joined “${group.name}”.` : `Invitation to “${group.name}” declined.`)
      load()
      announce(NOTIFICATIONS_CHANGED)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyInvite(null)
    }
  }

  if (openGroupId) {
    return (
      <GroupDetail
        key={openGroupId}
        groupId={openGroupId}
        user={user}
        onBack={() => {
          onBack()
          load()
        }}
        onChanged={load}
        onOpenEvent={onOpenEvent}
      />
    )
  }

  const needle = term.trim().toLowerCase()
  const groups = data.groups.filter(
    (g) => !needle || `${g.name} ${g.description}`.toLowerCase().includes(needle),
  )

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>Groups</h1>
        </div>
        {data.canCreate && !creating && (
          <button type="button" className="button button--primary button--sm" onClick={() => setCreating(true)}>
            <Plus size={15} /> New group
          </button>
        )}
      </section>

      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      {creating && (
        <CreateGroupForm
          onCancel={() => setCreating(false)}
          onCreated={(group, invited) => {
            setCreating(false)
            setNotice(
              invited
                ? `“${group.name}” created. ${countLabel(invited, 'invitation')} sent.`
                : `“${group.name}” created.`,
            )
            load()
          }}
        />
      )}

      {data.invites.length > 0 && (
        <section className="group-section">
          <h2 className="group-subhead">Invitations · {data.invites.length}</h2>
          {data.invites.map((g) => (
            <InvitationCard key={g.id} group={g} busy={busyInvite === g.id} onRespond={respond} />
          ))}
        </section>
      )}

      {!loaded ? (
        <div className="loading-state">Loading groups…</div>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={Users}
          title={needle ? 'No matching groups' : 'You are not in a group yet'}
          message={
            needle
              ? `None of your groups match “${term.trim()}”.`
              : data.canCreate
                ? 'Create a group for a course, a project team or a study circle, and invite people to it.'
                : 'When someone adds you to a group, the invitation appears here and in your notifications.'
          }
        />
      ) : (
        <section className="group-section">
          <h2 className="group-subhead">Your groups · {groups.length}</h2>
          <ul className="group-list">
            {groups.map((g) => (
              <GroupRow key={g.id} group={g} onOpen={onOpenGroup} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
