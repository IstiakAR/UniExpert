import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  LayoutGrid,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { CATEGORIES, countLabel, postParts, timeAgo, trendingScore } from './shared'

function RailCard({ icon: Icon, title, action, children }) {
  return (
    <section className="rail-card">
      <div className="rail-card-head">
        <Icon size={16} />
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function PostRow({ post, onOpenPost }) {
  const { title } = postParts(post.body)
  return (
    <button type="button" className="rail-post" onClick={() => onOpenPost(post)}>
      <span className="rail-post-title">{title || post.body}</span>
      <span className="rail-post-meta">
        {post.tag || 'General'} · {timeAgo(post.createdAt)} ·{' '}
        {countLabel(post.likes || 0, 'upvote')}
      </span>
    </button>
  )
}

export default function RightSidebar({
  posts,
  stats,
  category,
  onOpenCategory,
  onOpenPost,
}) {
  const trending = [...posts]
    .sort((a, b) => trendingScore(b) - trendingScore(a))
    .slice(0, 3)

  const newest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  const events = posts
    .filter((post) => post.domain === 'campus-life' || post.tag === 'Events' || (post.tags || []).includes('event'))
    .sort(newest)
    .slice(0, 2)
  const careers = posts
    .filter((post) =>
      ['career', 'higher-studies'].includes(post.domain) ||
      ['Internships', 'Jobs', 'Careers', 'Research'].includes(post.tag) ||
      (post.tags || []).some((t) => ['job', 'internship', 'scholarship'].includes(t)),
    )
    .sort((a, b) => trendingScore(b) - trendingScore(a))
    .slice(0, 2)
  const highlights = [...posts]
    .sort((a, b) => (b.commentCount || 0) - (a.commentCount || 0))
    .slice(0, 2)

  let context = {
    title: 'Community Highlights',
    icon: Sparkles,
    rows: highlights,
    empty: 'Discussion highlights will appear as the community grows.',
    category: null,
  }

  if (category === 'campus-life') {
    context = {
      title: 'Campus Life & Events',
      icon: CalendarDays,
      rows: events,
      empty: 'No campus life or event posts yet.',
      category: 'campus-life',
    }
  } else if (['career', 'higher-studies'].includes(category)) {
    context = {
      title: 'Career & Higher Studies',
      icon: BriefcaseBusiness,
      rows: careers,
      empty: 'No opportunity posts yet.',
      category,
    }
  }

  return (
    <aside className="discovery-sidebar" aria-label="Discovery">
      <RailCard icon={TrendingUp} title="Trending on DU">
        {trending.length === 0 ? (
          <p className="rail-empty">Trending posts appear as the feed grows.</p>
        ) : (
          <div className="rail-post-list">
            {trending.map((post) => (
              <PostRow key={post.id} post={post} onOpenPost={onOpenPost} />
            ))}
          </div>
        )}
      </RailCard>

      <RailCard icon={LayoutGrid} title="Browse Categories">
        <div className="rail-group-list">
          {CATEGORIES.filter((item) => item.id !== 'all').map((item) => {
            const Icon = item.icon
            const total = posts.filter((post) =>
              (item.tags || []).includes(post.tag || 'General'),
            ).length
            return (
              <button
                type="button"
                className="rail-group"
                key={item.id}
                onClick={() => onOpenCategory(item.id)}
              >
                <span className="rail-group-icon">
                  <Icon size={15} />
                </span>
                <span className="rail-group-body">
                  <strong>{item.label}</strong>
                  <span>{item.description}</span>
                  <small>{countLabel(total, 'post')}</small>
                </span>
                <ArrowRight size={14} />
              </button>
            )
          })}
        </div>
      </RailCard>

      <RailCard
        icon={context.icon}
        title={context.title}
        action={
          context.category ? (
            <button
              type="button"
              className="rail-action"
              onClick={() => onOpenCategory(context.category)}
            >
              See all
            </button>
          ) : null
        }
      >
        {context.rows.length === 0 ? (
          <p className="rail-empty">{context.empty}</p>
        ) : (
          <div className="rail-post-list">
            {context.rows.map((post) => (
              <PostRow key={post.id} post={post} onOpenPost={onOpenPost} />
            ))}
          </div>
        )}
      </RailCard>

      <p className="rail-footnote">
        {countLabel(stats?.posts ?? 0, 'post')} ·{' '}
        {countLabel(stats?.students ?? 0, 'student')} from the University of
        Dhaka
      </p>
    </aside>
  )
}
