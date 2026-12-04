import { ArrowRight, Clock, Flame, MessageSquare, Trophy } from 'lucide-react'
import Composer from './Composer'
import EmptyState from './EmptyState'
import PostCard from './PostCard'
import { CATEGORIES, GROUPS, sortPosts } from './shared'

const SORTS = [
  { id: 'hot', label: 'Hot', icon: Flame },
  { id: 'new', label: 'New', icon: Clock },
  { id: 'top', label: 'Top', icon: Trophy },
]

function greeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export default function FeedView({
  user,
  posts,
  term,
  view,
  category,
  groupTag,
  interests = [],
  sort,
  openThreadId,
  bookmarkedIds,
  onSort,
  onCreate,
  onClearGroup,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenThreadChange,
}) {
  const activeCategory = CATEGORIES.find((item) => item.id === category)
  const group = GROUPS.find((item) => item.tag === groupTag)
  const sortedPosts = sortPosts(posts, sort)
  const visiblePosts = interests.length
    ? sortedPosts
      .map((post, index) => {
        const text = `${post.tag || ''} ${post.body || ''}`.toLowerCase()
        const score = interests.reduce((total, interest) => {
          const subject = interest.toLowerCase()
          const aliases = {
            'artificial intelligence': ['artificial intelligence', 'ai'],
            'machine learning': ['machine learning', 'ml'],
            'uavs': ['uav', 'drone'],
            'networking & systems': ['networking', 'systems'],
            'generative ai': ['generative ai', 'gen ai', 'llm'],
          }[subject] || [subject]
          return total + (aliases.some((alias) => text.includes(alias)) ? 1 : 0)
        }, 0)
        return { post, index, score }
      })
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map(({ post }) => post)
    : sortedPosts
  const composerTag = groupTag || activeCategory?.tags?.[0] || 'General'

  const title =
    view === 'my-feed'
      ? 'My Feed'
      : group
        ? group.name
        : activeCategory?.label || 'All Posts'

  const subtitle =
    view === 'my-feed'
      ? 'Posts you have shared with the University of Dhaka community.'
      : interests.length
        ? 'Posts about your interests appear first, followed by the rest of campus.'
      : group
        ? `${group.note} Showing posts tagged ${group.tag}.`
        : category === 'all'
          ? `${greeting()}, ${user.name.split(' ')[0]}. Here is what is happening across campus.`
          : activeCategory?.description

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>{title}</h1>
          <p className="page-subtitle">{subtitle}</p>
        </div>
        {group && (
          <button
            type="button"
            className="button button--ghost button--sm"
            onClick={onClearGroup}
          >
            All Posts
            <ArrowRight size={14} />
          </button>
        )}
      </section>

      <Composer
        key={composerTag}
        user={user}
        defaultTag={composerTag}
        onCreate={onCreate}
      />

      <div className="feed-toolbar">
        <span className="feed-count">
          {title}
          <strong>{visiblePosts.length}</strong>
        </span>
        <div className="sort-group" role="group" aria-label="Sort posts">
          {SORTS.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                className={sort === item.id ? 'is-active' : undefined}
                onClick={() => onSort(item.id)}
                aria-pressed={sort === item.id}
              >
                <Icon size={13} />
                {item.label}
              </button>
            )
          })}
        </div>
      </div>

      {visiblePosts.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={term.trim() ? 'No matching posts' : 'Nothing here yet'}
          message={
            term.trim()
              ? `Nothing matches “${term.trim()}”. Try a different search.`
              : interests.length
                ? 'There are no recent posts for your interests yet. Add another subject in your profile to broaden your feed.'
              : view === 'my-feed'
                ? 'Share your first post with the University of Dhaka community.'
                : `Be the first to post in ${title}.`
          }
        />
      ) : (
        <div className="post-list">
          {visiblePosts.map((post) => (
            <PostCard
              key={`${post.id}-${openThreadId === post.id ? 'open' : 'closed'}`}
              post={post}
              user={user}
              bookmarked={bookmarkedIds.includes(post.id)}
              autoOpen={openThreadId === post.id}
              onLike={onLike}
              onComment={onComment}
              onBookmark={onBookmark}
              onShare={onShare}
              onOpenTag={onOpenTag}
              onOpenThreadChange={onOpenThreadChange}
            />
          ))}
        </div>
      )}
    </div>
  )
}
