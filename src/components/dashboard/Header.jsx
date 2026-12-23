import { useEffect, useRef, useState } from 'react'
import { Bell, ChevronDown, GraduationCap, LogOut, MessageSquare, Search, Settings } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import NotificationsPanel from '../notifications/NotificationsPanel'
import { NOTIFICATIONS_CHANGED } from '../groups/events'
import { CATEGORIES, MESSAGES_CHANGED } from './shared'

export default function Header({
  user,
  query,
  onQuery,
  placeholder,
  activeCategory,
  onCategory,
  onOpenHome,
  onNavigate,
  onOpenPost,
  onOpenTag,
  onOpenPerson,
  onOpenProfile,
  onOpenSettings,
  onOpenBookmarks,
  onOpenMessages,
  onSignOut,
  activeView,
}) {
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [unreadMessages, setUnreadMessages] = useState(0)
  const [notificationsHasMore, setNotificationsHasMore] = useState(false)
  const olderLoadedRef = useRef(false)
  const actionsRef = useRef(null)
  const searchRef = useRef(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchResults, setSearchResults] = useState(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) return undefined
    let active = true
    const timer = window.setTimeout(() => {
      api.globalSearch(trimmed)
        .then((res) => {
          if (active) setSearchResults(res)
        })
        .catch(() => {})
    }, 220)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [query])

  // Refresh the newest page but keep any older pages already loaded.
  function refreshNotifications() {
    api.notifications()
      .then((res) => {
        const fresh = res.notifications || []
        setNotifications((prev) => {
          const last = fresh.at(-1)
          if (!last || !olderLoadedRef.current) return fresh
          const seen = new Set(fresh.map((n) => n.id))
          return [...fresh, ...prev.filter((n) => !seen.has(n.id) &&
            (n.createdAt < last.createdAt || (n.createdAt === last.createdAt && n.id < last.id)))]
        })
        // Once older pages are loaded, "load older" depends on those, not on
        // the newest page.
        if (!olderLoadedRef.current) setNotificationsHasMore(Boolean(res.hasMore))
        setUnreadCount(res.unreadCount || 0)
      })
      .catch(() => {})
  }

  async function loadOlderNotifications() {
    const last = notifications[notifications.length - 1]
    if (!last) return
    const res = await api.notifications({ before: last.id })
    olderLoadedRef.current = true
    setNotifications((prev) => {
      const seen = new Set(prev.map((n) => String(n.id)))
      return [...prev, ...(res.notifications || []).filter((n) => !seen.has(String(n.id)))]
    })
    setNotificationsHasMore(Boolean(res.hasMore))
    setUnreadCount(res.unreadCount || 0)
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

  // Unread direct messages shown on the header message button. The messenger
  // page fires MESSAGES_CHANGED after reading or sending so the badge is fresh.
  useEffect(() => {
    let alive = true
    function refreshMessages() {
      api.conversations()
        .then((res) => {
          if (!alive) return
          const total = (res.conversations || []).reduce(
            (sum, conversation) => sum + (conversation.unreadCount || 0),
            0,
          )
          setUnreadMessages(total)
        })
        .catch(() => {})
    }
    refreshMessages()
    const timer = setInterval(refreshMessages, 30000)
    window.addEventListener(MESSAGES_CHANGED, refreshMessages)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener(MESSAGES_CHANGED, refreshMessages)
    }
  }, [])

  useEffect(() => {
    function closeOnOutside(event) {
      if (!actionsRef.current?.contains(event.target)) {
        setNotificationsOpen(false)
        setProfileOpen(false)
      }
      if (!searchRef.current?.contains(event.target)) {
        setSearchOpen(false)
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

        <div className="header-search-wrap" ref={searchRef}>
          <label className="header-search">
            <Search size={17} />
            <input
              value={query}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setSearchOpen(false)
              }}
              onChange={(event) => {
                onQuery(event.target.value)
                setSearchOpen(true)
                if (event.target.value.trim().length < 2) setSearchResults(null)
              }}
              placeholder={placeholder || 'Search UniExpert'}
              aria-label="Search UniExpert"
            />
          </label>
          {searchOpen && query.trim().length >= 2 && searchResults && (
            <div className="header-search-popover" role="listbox" aria-label="Global search results">
              {searchResults.tags?.length > 0 && (
                <div className="gsearch-group">
                  <small>Tags</small>
                  <div className="gsearch-chips">
                    {searchResults.tags.slice(0, 6).map((t) => (
                      <button
                        key={t.slug}
                        type="button"
                        className="post-hashtag-chip"
                        onClick={() => {
                          onOpenTag?.(`#${t.slug}`)
                          setSearchOpen(false)
                        }}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {searchResults.people?.length > 0 && (
                <div className="gsearch-group">
                  <small>People</small>
                  {searchResults.people.slice(0, 4).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="popover-item"
                      onClick={() => {
                        onOpenPerson?.(p.id)
                        setSearchOpen(false)
                      }}
                    >
                      <span className="popover-item-title">{p.name}</span>
                      <span className="popover-item-meta">{p.role}{p.department ? ` · ${p.department}` : ''}</span>
                    </button>
                  ))}
                </div>
              )}
              {searchResults.questions?.length > 0 && (
                <div className="gsearch-group">
                  <small>Help Questions</small>
                  {searchResults.questions.slice(0, 4).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      className="popover-item"
                      onClick={() => {
                        onNavigate?.('help')
                        setSearchOpen(false)
                      }}
                    >
                      <span className="popover-item-title">{q.title}</span>
                      <span className="popover-item-meta">{q.domain} · {q.status}</span>
                    </button>
                  ))}
                </div>
              )}
              {searchResults.posts?.length > 0 && (
                <div className="gsearch-group">
                  <small>Posts</small>
                  {searchResults.posts.slice(0, 4).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="popover-item"
                      onClick={() => {
                        onOpenPost?.(p)
                        setSearchOpen(false)
                      }}
                    >
                      <span className="popover-item-title">{p.body.slice(0, 80)}</span>
                      <span className="popover-item-meta">{p.author_name}</span>
                    </button>
                  ))}
                </div>
              )}
              {!searchResults.tags?.length && !searchResults.people?.length && !searchResults.questions?.length && !searchResults.posts?.length && (
                <p className="popover-empty">No matches for &ldquo;{query.trim()}&rdquo;.</p>
              )}
            </div>
          )}
        </div>

        <div className="header-actions" ref={actionsRef}>
          <div className="header-action-wrap">
            <button
              type="button"
              className={`header-icon-button${activeView === 'messages' ? ' is-active' : ''}`}
              aria-label={
                unreadMessages > 0
                  ? `Messages, ${unreadMessages} unread`
                  : 'Messages'
              }
              aria-current={activeView === 'messages' ? 'page' : undefined}
              title="Messages"
              onClick={onOpenMessages}
            >
              <MessageSquare size={18} />
              {unreadMessages > 0 && (
                <span className="header-message-badge">
                  {unreadMessages > 9 ? '9+' : unreadMessages}
                </span>
              )}
            </button>
          </div>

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
                hasMore={notificationsHasMore}
                onLoadMore={loadOlderNotifications}
                onMarkedRead={(id) => {
                  const now = new Date().toISOString()
                  setNotifications((prev) =>
                    prev.map((n) => (!n.readAt && (id === null || String(n.id) === String(id)) ? { ...n, readAt: now } : n)),
                  )
                }}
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
              <Avatar name={user.name} photo={user.profileData?.profilePhoto} size="sm" />
              <ChevronDown size={14} />
            </button>

            {profileOpen && (
              <div className="header-popover header-popover--menu" role="menu">
                <div className="profile-menu-head">
                  <Avatar name={user.name} photo={user.profileData?.profilePhoto} size="md" />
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
                  onClick={() => {
                    onOpenSettings()
                    setProfileOpen(false)
                  }}
                >
                  <Settings size={15} /> Settings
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
