import { ArrowRight, SearchX } from 'lucide-react'
import EmptyState from './EmptyState'
import { GROUPS, countLabel, groupPostCount } from './shared'

export default function GroupsView({ posts, term, activeTag, onOpenGroup }) {
  const needle = term.trim().toLowerCase()
  const groups = GROUPS.filter((group) =>
    [group.name, group.note, group.tag]
      .join(' ')
      .toLowerCase()
      .includes(needle),
  )

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>Groups</h1>
          <p className="page-subtitle">
            Communities for DU students, alumni and researchers. Open a group
            to filter the feed.
          </p>
        </div>
      </section>

      {groups.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No groups found"
          message={`Nothing matches “${term.trim()}”.`}
        />
      ) : (
        <div className="group-grid">
          {groups.map((group) => {
            const Icon = group.icon
            const total = groupPostCount(posts, group.tag)
            return (
              <article
                className={`group-card${activeTag === group.tag ? ' is-active' : ''}`}
                key={group.tag}
              >
                <span className="group-card-icon">
                  <Icon size={18} />
                </span>
                <h2>{group.name}</h2>
                <p>{group.note}</p>
                <div className="group-card-foot">
                  <span>{countLabel(total, 'post')}</span>
                  <button
                    type="button"
                    onClick={() => onOpenGroup(group.tag)}
                  >
                    View group
                    <ArrowRight size={14} />
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
