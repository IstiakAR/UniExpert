import { useEffect, useRef, useState } from 'react'
import { Bell, ChevronDown, GraduationCap, LogOut, Search } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import NotificationsPanel from '../notifications/NotificationsPanel'
import { NOTIFICATIONS_CHANGED } from '../groups/events'
import { CATEGORIES } from './shared'

export default function Header({
  user,
  query,
  onQuery,
  placeholder,
  activeCategory,
  onCategory,
  onOpenHome,
  onNavigate,
  onOpenProfile,
  onOpenBookmarks,
  onSignOut,
}) {
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const actionsRef = useRef(null)

  function refreshNotifications() {
    api.notifications()
      .then((res) => {
        setNotifications(res.notifications || [])
        setUnreadCount(res.unreadCount || 0)
      })
      .catch(() => {})
  }

  // Poll so invitations show up without a reload; refresh at once when
  // another part of the page answers an invite.
  useEffect(() => {
    refreshNotifications()
    const timer = setInterval(refreshNotifications, 30000)
    window.addEventListener(NOTIFICATIONS_CHANGED, refreshNotifications)
    return () => {
      clearInterval(timer)
      window.removeEventListener(NOTIFICATIONS_CHANGED, refreshNotifications)
    }
  }, [])

  useEffect(() => {
    function closeOnOutside(event) {
      if (!actionsRef.current?.contains(event.target)) {
        setNotificationsOpen(false)
        setProfileOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOnOutside)
    return () => document.removeEventListener('pointerdown', closeOnOutside)
  }, [])

  return (
    <header className="top-header">
      <div className="header-inner">
        <button
          type="button"
          className="header-brand"
          onClick={onOpenHome}
          aria-label="UniExpert home"
        >
          <span className="header-brand-mark">
            <GraduationCap size={20} strokeWidth={2.2} />
          </span>
          <span className="header-brand-name">
            Uni<span>Expert</span>
          </span>
          <span className="header-brand-tag">DU</span>
        </button>

        <nav className="header-nav" aria-label="Feed sections">
          {CATEGORIES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={activeCategory === item.id ? 'is-active' : undefined}
              onClick={() => onCategory(item.id)}
              aria-current={activeCategory === item.id ? 'page' : undefined}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <label className="header-search">
          <Search size={17} />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder={placeholder || 'Search UniExpert'}
            aria-label="Search UniExpert"
          />
        </label>

        <div className="header-actions" ref={actionsRef}>
          <div className="header-action-wrap">
            <button
              type="button"
              className="header-icon-button"
              aria-label="Notifications"
              aria-expanded={notificationsOpen}
              onClick={() => {
                const next = !notificationsOpen
                setNotificationsOpen(next)
                setProfileOpen(false)
                if (next) refreshNotifications()
              }}
            >
              <Bell size={18} />
              {unreadCount > 0 && <span className="header-bell-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>}
            </button>

            {notificationsOpen && (
              <NotificationsPanel
                notifications={notifications}
                unreadCount={unreadCount}
                onRefresh={refreshNotifications}
                onClose={() => setNotificationsOpen(false)}
                onNavigate={onNavigate}
              />
            )}
          </div>

          <div className="header-action-wrap">
            <button
              type="button"
              className="header-profile-button"
              aria-label="Open profile menu"
              aria-expanded={profileOpen}
              onClick={() => {
                setProfileOpen((open) => !open)
                setNotificationsOpen(false)
              }}
            >
              <Avatar name={user.name} size="sm" />
              <ChevronDown size={14} />
            </button>

            {profileOpen && (
              <div className="header-popover header-popover--menu" role="menu">
                <div className="profile-menu-head">
                  <Avatar name={user.name} size="md" />
                  <div>
                    <strong>{user.name}</strong>
                    <span>University of Dhaka</span>
                  </div>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onOpenProfile()
                    setProfileOpen(false)
                  }}
                >
                  My Profile
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onOpenBookmarks()
                    setProfileOpen(false)
                  }}
                >
                  Bookmarks
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="is-danger"
                  onClick={onSignOut}
                >
                  <LogOut size={15} />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}
