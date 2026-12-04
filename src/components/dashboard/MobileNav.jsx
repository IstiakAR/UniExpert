import { MOBILE_NAV } from './shared'

export default function MobileNav({ activeView, onView }) {
  return (
    <nav className="mobile-nav" aria-label="Mobile navigation">
      {MOBILE_NAV.map((item) => {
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
            <span>{item.short || item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
