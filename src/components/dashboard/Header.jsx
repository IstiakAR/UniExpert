import { useEffect, useRef, useState } from 'react'
import { Bell, ChevronDown, GraduationCap, LogOut, Search } from 'lucide-react'
import Avatar from './Avatar'
import { CATEGORIES, postParts, timeAgo } from './shared'

export default function Header({
  user,
  query,
  onQuery,
  placeholder,
  activeCategory,
  onCategory,
  onOpenHome,
  recentPosts,
  onOpenPost,
  onOpenProfile,
  onOpenBookmarks,
  onSignOut,
}) {
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const actionsRef = useRef(null)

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
                setNotificationsOpen((open) => !open)
                setProfileOpen(false)
              }}
            >
              <Bell size={18} />
            </button>

            {notificationsOpen && (
              <div className="header-popover" role="dialog" aria-label="Notifications">
                <div className="popover-head">
                  <h3>Notifications</h3>
                  <button
                    type="button"
                    onClick={() => setNotificationsOpen(false)}
                    aria-label="Close notifications"
                  >
                    ×
                  </button>
                </div>
                <p className="popover-note">
                  Notifications are not connected to an API yet. Latest posts
                  from the feed:
                </p>
                {recentPosts.length === 0 ? (
                  <p className="popover-empty">Nothing new right now.</p>
                ) : (
                  <div className="popover-list">
                    {recentPosts.map((post) => {
                      const { title } = postParts(post.body)
                      return (
                        <button
                          type="button"
                          className="popover-item"
                          key={post.id}
                          onClick={() => {
                            onOpenPost(post)
                            setNotificationsOpen(false)
                          }}
                        >
                          <span className="popover-item-title">
                            {title || post.body}
                          </span>
                          <span className="popover-item-meta">
                            {post.tag || 'General'} · {timeAgo(post.createdAt)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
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
