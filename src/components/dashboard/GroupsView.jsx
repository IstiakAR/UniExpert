import { ArrowRight, Lock, Plus, SearchX, Users } from 'lucide-react'
import { CATEGORIES, countLabel } from './shared'
import EmptyState from './EmptyState'

// Groups are private communities (the `groups` / `group_members` tables exist,
// but no API exposes them yet), so this page deliberately shows no invented
// membership. Categories are the public way to browse campus posts.
export default function GroupsView({ term, onOpenCategory }) {
  const needle = term.trim().toLowerCase()
  const categories = CATEGORIES.filter(
    (category) =>
      category.id !== 'all' &&
      (!needle || category.label.toLowerCase().includes(needle)),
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
            Private spaces for a course, a department or a project team. Join
            with an invite from the group owner.
          </p>
        </div>
      </section>

      <section className="group-empty-card">
        <span className="group-empty-icon">
          <Lock size={18} />
        </span>
        <div>
          <h2>You are not in a group yet</h2>
          <p>
            Groups are private, so they are never listed publicly. When an owner
            adds you, the group and its posts will appear here.
          </p>
        </div>
        <span className="group-empty-actions">
          <button type="button" className="button button--primary button--sm" disabled>
            <Plus size={14} /> Create a group
          </button>
          <span className="button-note">Invites only for now</span>
        </span>
      </section>

      <div className="group-section-head">
        <h2>
          <Users size={15} /> Browse by category
        </h2>
        <p>Categories are public — every campus post is filed under one.</p>
      </div>

      {categories.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No categories found"
          message={`Nothing matches “${term.trim()}”.`}
        />
      ) : (
        <div className="group-grid">
          {categories.map((category) => {
            const Icon = category.icon
            return (
              <article className="group-card" key={category.id}>
                <span className="group-card-icon">
                  <Icon size={18} />
                </span>
                <h2>{category.label}</h2>
                <p>{category.description}</p>
                <div className="group-card-foot">
                  <span>
                    {countLabel(category.tags?.length ?? 0, 'topic')}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenCategory(category.id)}
                  >
                    Open category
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
