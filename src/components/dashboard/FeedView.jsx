import { Clock, Flame, MessageSquare, Trophy } from 'lucide-react'
import Composer from './Composer'
import EmptyState from './EmptyState'
import PostCard from './PostCard'
import { CATEGORIES, sortPosts } from './shared'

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
  selectedTag = '',
  onSelectTag,
  feedMode = 'for-you',
  onFeedMode,
  interests = [],
  followedTags = [],
  sort,
  openThreadId,
  bookmarkedIds,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onSort,
  onCreate,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenPerson,
  onReport,
  onOpenThreadChange,
}) {
  const activeCategory = CATEGORIES.find((item) => item.id === category)
  const sortedPosts = sortPosts(posts, sort)
  const visiblePosts = (interests.length || followedTags.length)
    ? sortedPosts
      .map((post, index) => {
        const text = `${post.tag || ''} ${post.body || ''}`.toLowerCase()
        const interestScore = interests.reduce((total, interest) => {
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
        const tagScore = (post.tags || []).filter((slug) => followedTags.includes(slug)).length * 2
        return { post, index, score: interestScore + tagScore }
      })
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map(({ post }) => post)
    : sortedPosts
  const composerTag = activeCategory?.tags?.[0] || 'General'
  const domainHashtags = activeCategory?.hashtags || []
  const tagFilteredPosts = selectedTag
    ? visiblePosts.filter((p) => (p.tags || []).includes(selectedTag))
    : visiblePosts

  const title =
    view === 'my-feed'
      ? 'My Feed'
      : activeCategory?.label || 'All Posts'

  const subtitle =
    view === 'my-feed'
      ? 'Posts you have shared with the University of Dhaka community.'
      : interests.length
        ? 'Posts about your interests appear first, followed by the rest of campus.'
      : category === 'all'
          ? `${greeting()}, ${user.name.split(' ')[0]}. Here is what is happening across campus.`
          : ''

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>{title}</h1>
          {subtitle && <p className="page-subtitle">{subtitle}</p>}
        </div>

      </section>

      <Composer
        key={category || 'home'}
        user={user}
        defaultDomain={category === 'all' ? 'academics' : category}
        defaultTag={composerTag}
        onCreate={onCreate}
      />

      {domainHashtags.length > 0 && (
        <div className="domain-tag-bar" role="group" aria-label="Filter by tag">
          <button
            type="button"
            className={`domain-tag-chip${!selectedTag ? ' is-active' : ''}`}
            onClick={() => onSelectTag?.('')}
          >
            All
          </button>
          {domainHashtags.map((slug) => (
            <button
              key={slug}
              type="button"
              className={`domain-tag-chip${selectedTag === slug ? ' is-active' : ''}`}
              onClick={() => onSelectTag?.(selectedTag === slug ? '' : slug)}
            >
              #{slug}
            </button>
          ))}
        </div>
      )}

      <div className="feed-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
          <span className="feed-count">
            {title}
            <strong>{tagFilteredPosts.length}</strong>
          </span>
          {view === 'home' && category === 'all' && onFeedMode && (
            <div className="sort-group" role="group" aria-label="Home feed mode">
              <button
                type="button"
                className={feedMode === 'for-you' ? 'is-active' : undefined}
                onClick={() => onFeedMode('for-you')}
              >
                For You
              </button>
              <button
                type="button"
                className={feedMode === 'all' ? 'is-active' : undefined}
                onClick={() => onFeedMode('all')}
              >
                All University
              </button>
            </div>
          )}
        </div>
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

      {tagFilteredPosts.length === 0 ? (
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
          {tagFilteredPosts.map((post) => (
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
              onOpenPerson={onOpenPerson}
              onReport={onReport}
              onOpenThreadChange={onOpenThreadChange}
            />
          ))}
          {hasMore && onLoadMore && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '0.85rem' }}>
              <button
                type="button"
                className="button button--ghost"
                onClick={onLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading more…' : 'Load more posts'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
