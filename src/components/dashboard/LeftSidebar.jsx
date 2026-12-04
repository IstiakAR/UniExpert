import { LogOut, ShieldCheck } from 'lucide-react'
import { GROUPS, MAIN_NAV, groupPostCount } from './shared'

export default function LeftSidebar({
  user,
  activeView,
  onView,
  posts,
  onOpenGroup,
  onExploreGroups,
  onSignOut,
}) {
  return (
    <aside className="left-sidebar" aria-label="Main navigation">
      <nav className="sidebar-nav">
        {[...MAIN_NAV, ...(user?.role === 'admin' ? [{ id: 'role-requests', label: 'Role Requests', icon: ShieldCheck }] : [])].map((item) => {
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
          <h2>Your groups</h2>
        </div>
        <div className="sidebar-group-list">
          {GROUPS.slice(0, 5).map((group) => {
            const Icon = group.icon
            return (
              <button
                key={group.tag}
                type="button"
                onClick={() => onOpenGroup(group.tag)}
              >
                <span className="sidebar-group-icon">
                  <Icon size={14} />
                </span>
                <span className="sidebar-group-name">{group.name}</span>
                <span className="sidebar-group-count">
                  {groupPostCount(posts, group.tag)}
                </span>
              </button>
            )
          })}
        </div>
        <button
          type="button"
          className="sidebar-explore"
          onClick={onExploreGroups}
        >
          Explore all groups
        </button>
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
