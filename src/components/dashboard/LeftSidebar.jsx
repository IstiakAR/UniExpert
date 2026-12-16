import { LogOut } from 'lucide-react'
import { MAIN_NAV } from './shared'

export default function LeftSidebar({
  activeView,
  onView,
  onSignOut,
}) {
  return (
    <aside className="left-sidebar" aria-label="Main navigation">
      <nav className="sidebar-nav">
        {MAIN_NAV.map((item) => {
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

      <div className="sidebar-foot">
        <button type="button" onClick={onSignOut}>
          <LogOut size={15} />
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  )
}
