import {
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react'
import {
  GROUPS,
  countLabel,
  groupPostCount,
  postParts,
  timeAgo,
  trendingScore,
} from './shared'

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
  onOpenGroup,
  onOpenCategory,
  onOpenPost,
}) {
  const trending = [...posts]
    .sort((a, b) => trendingScore(b) - trendingScore(a))
    .slice(0, 3)

  const popularGroups = [...GROUPS]
    .sort((a, b) => groupPostCount(posts, b.tag) - groupPostCount(posts, a.tag))
    .slice(0, 4)

  const newest = (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
  const events = posts.filter((post) => post.tag === 'Events').sort(newest).slice(0, 2)
  const careers = posts
    .filter((post) =>
      ['Internships', 'Jobs', 'Careers', 'Research'].includes(post.tag),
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

  if (category === 'events') {
    context = {
      title: 'Events',
      icon: CalendarDays,
      rows: events,
      empty: 'No event posts yet.',
      category: 'events',
    }
  } else if (['internships', 'jobs', 'opportunities'].includes(category)) {
    context = {
      title: 'Career Opportunities',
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

      <RailCard icon={Users} title="Popular Groups">
        <div className="rail-group-list">
          {popularGroups.map((group) => {
            const Icon = group.icon
            return (
              <button
                type="button"
                className="rail-group"
                key={group.tag}
                onClick={() => onOpenGroup(group.tag)}
              >
                <span className="rail-group-icon">
                  <Icon size={15} />
                </span>
                <span className="rail-group-body">
                  <strong>{group.name}</strong>
                  <span>{group.note}</span>
                  <small>
                    {countLabel(groupPostCount(posts, group.tag), 'post')}
                  </small>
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
