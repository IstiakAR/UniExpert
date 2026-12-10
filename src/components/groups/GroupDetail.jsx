import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, Flag, LogOut, MessageSquare, Trash2, UserPlus, Users } from 'lucide-react'
import { api } from '../../lib/api'
import { promptReport } from '../../lib/report'
import EmptyState from '../dashboard/EmptyState'
import { countLabel } from '../dashboard/shared'
import AddPeopleTab from './AddPeopleTab'
import GroupEventsTab from './GroupEventsTab'
import GroupMembersTab from './GroupMembersTab'
import GroupPostsTab from './GroupPostsTab'

export default function GroupDetail({ groupId, user, onBack, onChanged, onOpenEvent }) {
  const [group, setGroup] = useState(null)
  const [tab, setTab] = useState('posts')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const load = useCallback(() => {
    api.group(groupId)
      .then((res) => setGroup(res.group))
      .catch((err) => setError(err.message))
  }, [groupId])

  useEffect(() => {
    load()
  }, [load])

  if (!group) {
    return (
      <div className="content-column">
        <button type="button" className="back-link" onClick={onBack}>
          <ArrowLeft size={15} /> Groups
        </button>
        {error ? (
          <EmptyState icon={Users} title="Group unavailable" message={error} />
        ) : (
          <div className="loading-state">Loading group…</div>
        )}
      </div>
    )
  }

  const isCreator = group.ownerId === user.id
  const memberCount = group.members.filter((m) => m.status === 'active').length

  async function run(action) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function removeMember(member) {
    const prompt =
      member.status === 'invited'
        ? `Withdraw the invitation to ${member.name}?`
        : `Remove ${member.name} from the group?`
    if (!window.confirm(prompt)) return
    run(async () => {
      await api.removeGroupMember(group.id, member.id)
      onChanged()
      load()
    })
  }

  function leave() {
    if (!window.confirm(`Leave “${group.name}”?`)) return
    run(async () => {
      await api.removeGroupMember(group.id, user.id)
      onChanged()
      onBack()
    })
  }

  async function report() {
    const message = await promptReport('group', group.id)
    if (message) setNotice(message)
  }

  function destroy() {
    if (!window.confirm(`Delete “${group.name}” for everyone? Its posts are deleted too.`)) return
    run(async () => {
      await api.deleteGroup(group.id)
      onChanged()
      onBack()
    })
  }

  const tabs = [
    { id: 'posts', label: 'Posts', icon: MessageSquare },
    { id: 'events', label: 'Events', icon: CalendarDays },
    { id: 'members', label: 'Members', icon: Users, count: memberCount },
    ...(isCreator ? [{ id: 'add', label: 'Add people', icon: UserPlus }] : []),
  ]

  return (
    <div className="content-column">
      <button type="button" className="back-link" onClick={onBack}>
        <ArrowLeft size={15} /> Groups
      </button>

      <section className="group-hero">
        <span className="group-hero-icon">
          <Users size={22} />
        </span>
        <div className="group-hero-body">
          <h1>{group.name}</h1>
          {group.description && <p>{group.description}</p>}
          <small>
            {countLabel(memberCount, 'member')} · Created by {isCreator ? 'you' : group.ownerName}
          </small>
        </div>
        {isCreator ? (
          <button type="button" className="button button--ghost button--sm is-danger" disabled={busy} onClick={destroy}>
            <Trash2 size={14} /> Delete group
          </button>
        ) : (
          <div className="group-hero-actions">
            <button type="button" className="button button--ghost button--sm" disabled={busy} onClick={report}>
              <Flag size={14} /> Report
            </button>
            <button type="button" className="button button--ghost button--sm" disabled={busy} onClick={leave}>
              <LogOut size={14} /> Leave
            </button>
          </div>
        )}
      </section>

      {notice && <p className="thread-status" role="status">{notice}</p>}

      <nav className="group-tabs" role="tablist" aria-label="Group sections">
        {tabs.map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? 'is-active' : undefined}
              onClick={() => setTab(item.id)}
            >
              <Icon size={15} />
              {item.label}
              {item.count !== undefined && <span className="group-tab-count">{item.count}</span>}
            </button>
          )
        })}
      </nav>

      {error && <p className="inline-error" role="alert">{error}</p>}

      {tab === 'posts' && <GroupPostsTab group={group} user={user} />}
      {tab === 'events' && <GroupEventsTab group={group} onOpenEvent={onOpenEvent} />}
      {tab === 'members' && (
        <GroupMembersTab group={group} isCreator={isCreator} busy={busy} onRemove={removeMember} />
      )}
      {tab === 'add' && isCreator && (
        <AddPeopleTab
          group={group}
          onInvited={(next) => {
            setGroup(next)
            onChanged()
          }}
        />
      )}
    </div>
  )
}
