import { MAIN_NAV } from './shared'
import { ShieldCheck } from 'lucide-react'

export default function MobileNav({ activeView, onView, user }) {
  return (
    <nav className="mobile-nav" aria-label="Mobile navigation">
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
            <Icon size={18} />
            <span>{item.id === 'role-requests' ? 'Review' : item.label === 'My Profile' ? 'Profile' : item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
