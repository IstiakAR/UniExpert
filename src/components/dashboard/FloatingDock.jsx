import {
  ArrowUp,
  Bookmark,
  CalendarDays,
  Contact,
  GraduationCap,
  HelpCircle,
  Home,
  MessageSquare,
  User,
  Users,
} from 'lucide-react'

const DOCK_ITEMS = [
  { id: 'home', label: 'Home Feed', icon: Home },
  { id: 'help', label: 'Ask & Help Inbox', icon: HelpCircle },
  { id: 'people', label: 'People Directory', icon: Contact },
  { id: 'mentorship', label: 'Experts & Mentors', icon: GraduationCap },
  { id: 'groups', label: 'Campus Groups', icon: Users },
  { id: 'events', label: 'Campus Events', icon: CalendarDays },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { id: 'profile', label: 'My Profile', icon: User },
]

export default function FloatingDock({ activeView, onView, bookmarkCount = 0 }) {
  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <nav className="floating-dock-wrap" aria-label="Quick navigation dock">
      <div className="floating-dock">
        {DOCK_ITEMS.map((item) => {
          const Icon = item.icon
          const active = activeView === item.id
          return (
            <button
              key={item.id}
              type="button"
              className={`dock-item${active ? ' is-active' : ''}`}
              onClick={() => {
                onView(item.id)
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
            >
              <span className="dock-tooltip" aria-hidden="true">
                {item.label}
              </span>
              <span className="dock-icon">
                <Icon size={20} strokeWidth={2.1} />
                {item.id === 'bookmarks' && bookmarkCount > 0 && (
                  <span className="dock-badge">{bookmarkCount > 9 ? '9+' : bookmarkCount}</span>
                )}
              </span>
              <span className="dock-dot" aria-hidden="true" />
            </button>
          )
        })}

        <span className="dock-divider" aria-hidden="true" />

        <button
          type="button"
          className="dock-item"
          onClick={scrollToTop}
          aria-label="Back to top"
        >
          <span className="dock-tooltip" aria-hidden="true">
            Back to top
          </span>
          <span className="dock-icon">
            <ArrowUp size={19} strokeWidth={2.2} />
          </span>
        </button>
      </div>
    </nav>
  )
}
