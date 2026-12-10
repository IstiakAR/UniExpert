import { useState } from 'react'
import { Bell, CheckCheck, X } from 'lucide-react'
import { api } from '../../lib/api'
import { timeAgo } from '../dashboard/shared'
import { announce, GROUPS_CHANGED } from '../groups/events'
import { describeNotification } from './describeNotification'
import './notifications.css'

export default function NotificationsPanel({
  notifications,
  unreadCount,
  hasMore = false,
  onRefresh,
  onLoadMore,
  onMarkedRead,
  onClose,
  onNavigate,
}) {
  const [filter, setFilter] = useState('all')
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)

  async function loadMore() {
    if (loadingMore) return
    setLoadingMore(true)
    setError('')
    try {
      await onLoadMore()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoadingMore(false)
    }
  }

  const list = filter === 'unread' ? notifications.filter((n) => !n.readAt) : notifications

  async function open(n, target, href) {
    if (!n.readAt) {
      await api.markNotificationsRead(n.id).catch(() => {})
      onMarkedRead?.(n.id)
      onRefresh()
    }
    if (href) {
      // The dashboard opens #post-<id> links on hashchange; fire it by hand
      // when the same link is clicked twice.
      if (window.location.hash === href) window.dispatchEvent(new HashChangeEvent('hashchange'))
      else window.location.assign(href)
      onClose()
    } else if (target) {
      onNavigate(target)
      onClose()
    }
  }

  async function respond(n, accept) {
    setBusyId(n.id)
    setError('')
    try {
      await api.respondToGroupInvite(n.subjectId, accept)
      announce(GROUPS_CHANGED)
      onRefresh()
    } catch (err) {
      setError(err.message)
      onRefresh()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="notif-panel" role="dialog" aria-label="Notifications">
      <div className="notif-head">
        <h3>Notifications</h3>
        <div className="notif-head-actions">
          {unreadCount > 0 && (
            <button
              type="button"
              className="notif-text-button"
              onClick={async () => {
                await api.markNotificationsRead().catch(() => {})
                onMarkedRead?.(null)
                onRefresh()
              }}
            >
              <CheckCheck size={14} /> Mark all read
            </button>
          )}
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close notifications">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="notif-tabs" role="tablist">
        {[
          ['all', 'All'],
          ['unread', `Unread${unreadCount ? ` · ${unreadCount}` : ''}`],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={filter === id}
            className={filter === id ? 'is-active' : undefined}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="notif-error" role="alert">{error}</p>}

      {list.length === 0 ? (
        <div className="notif-empty">
          <span>
            <Bell size={20} />
          </span>
          <strong>{filter === 'unread' ? 'You are all caught up' : 'No notifications yet'}</strong>
          <small>Group invitations, answers and account updates show up here.</small>
        </div>
      ) : (
        <ul className="notif-list">
          {list.map((n) => {
            const info = describeNotification(n)
            const Icon = info.icon
            const pendingInvite = n.kind === 'group_invite' && n.inviteStatus === 'invited'
            return (
              <li key={n.id} className={`notif-item${!n.readAt ? ' is-unread' : ''}`}>
                <button type="button" className="notif-main" onClick={() => open(n, info.view, info.href)}>
                  <span className={`notif-icon notif-icon--${info.tone}`}>
                    <Icon size={16} />
                  </span>
                  <span className="notif-body">
                    <span className="notif-text">
                      {info.actor && <b>{info.actor} </b>}
                      {info.text}
                    </span>
                    <span className="notif-time">{timeAgo(n.createdAt)}</span>
                  </span>
                  {!n.readAt && <span className="notif-dot" aria-label="Unread" />}
                </button>

                {n.kind === 'group_invite' && (
                  <div className="notif-actions">
                    {pendingInvite ? (
                      <>
                        <button
                          type="button"
                          className="button button--primary button--sm"
                          disabled={busyId === n.id}
                          onClick={() => respond(n, true)}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="button button--ghost button--sm"
                          disabled={busyId === n.id}
                          onClick={() => respond(n, false)}
                        >
                          Decline
                        </button>
                      </>
                    ) : (
                      <span className="notif-state">
                        {n.inviteStatus === 'active' ? 'You joined this group' : 'Invitation closed'}
                      </span>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {hasMore && onLoadMore && (
        <button type="button" className="notif-load-more" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : 'Load older notifications'}
        </button>
      )}
    </div>
  )
}
