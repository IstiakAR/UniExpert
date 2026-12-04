import { LogOut } from 'lucide-react'
import { CATEGORIES, MAIN_NAV } from './shared'

export default function LeftSidebar({
  activeView,
  onView,
  onCategory,
  activeCategory,
  onSignOut,
}) {
  const categories = CATEGORIES.filter((item) => item.id !== 'all')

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

      <section className="sidebar-groups">
        <div className="sidebar-section-head">
          <h2>Categories</h2>
        </div>
        <div className="sidebar-group-list">
          {categories.map((category) => {
            const Icon = category.icon
            return (
              <button
                key={category.id}
                type="button"
                className={
                  activeView === 'home' && activeCategory === category.id
                    ? 'is-active'
                    : undefined
                }
                onClick={() => onCategory(category.id)}
              >
                <span className="sidebar-group-icon">
                  <Icon size={14} />
                </span>
                <span className="sidebar-group-name">{category.label}</span>
              </button>
            )
          })}
        </div>
      </section>

      <div className="sidebar-foot">
        <button type="button" onClick={onSignOut}>
          <LogOut size={15} />
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  )
}
