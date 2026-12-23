import { SIDEBAR_NAV } from './shared'

// Only the destinations the top bar does not already offer: Home lives on the
// brand/tab, and Bookmarks, My Profile and Sign out live in the avatar menu.
export default function LeftSidebar({
  activeView,
  onView,
}) {
  return (
    <aside className="left-sidebar" aria-label="Main navigation">
      <nav className="sidebar-nav">
        {SIDEBAR_NAV.map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              type="button"
              className={activeView === item.id ? 'is-active' : undefined}
              onClick={() => onView(item.id)}
              aria-current={activeView === item.id ? 'page' : undefined}
            >
              <Icon size={17} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>
    </aside>
  )
}
