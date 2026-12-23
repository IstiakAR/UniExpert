import { useEffect, useMemo, useState } from 'react'
import { Activity, Clock, Image as ImageIcon, RefreshCw, Trophy } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import Composer from './Composer'
import EmptyState from './EmptyState'
import PostCard from './PostCard'
import { sortPosts } from './shared'

const EMPTY_STATS = { posts: 0, likes: 0, replies: 0, media_posts: 0 }

const SORTS = [
  { id: 'new', label: 'Newest', icon: Clock },
  { id: 'top', label: 'Most liked', icon: Trophy },
]

function joinedLabel(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}

export default function ActivityView({
  user,
  term = '',
  onCreate,
  bookmarkedIds = [],
  openThreadId,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenPerson,
  onReport,
  onOpenThreadChange,
}) {
  const [posts, setPosts] = useState([])
  const [stats, setStats] = useState(EMPTY_STATS)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [sort, setSort] = useState('new')

  async function reloadFirstPage() {
    const data = await api.activity()
    setPosts(data.posts || [])
    setStats({ ...EMPTY_STATS, ...(data.stats || {}) })
    setHasMore(Boolean(data.hasMore))
  }

  // Initial load; `loading` starts true, and retry()/reloadFirstPage() cover
  // later refreshes without resetting inside the effect body.
  useEffect(() => {
    let alive = true
    api.activity()
      .then((data) => {
        if (!alive) return
        setError('')
        setPosts(data.posts || [])
        setStats({ ...EMPTY_STATS, ...(data.stats || {}) })
        setHasMore(Boolean(data.hasMore))
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [user.id])

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const data = await api.activity(25, posts.length)
      setPosts((current) => {
        const seen = new Set(current.map((post) => post.id))
        return [...current, ...(data.posts || []).filter((post) => !seen.has(post.id))]
      })
      setHasMore(Boolean(data.hasMore))
    } catch (err) {
      setError(err.message)
    } finally {
      setLoadingMore(false)
    }
  }

  async function retry() {
    setError('')
    setLoading(true)
    try {
      await reloadFirstPage()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  // Composer hands the new post to the dashboard; reload so the activity
  // list and its counters include it straight away.
  async function handleCreate(...args) {
    await onCreate(...args)
    await reloadFirstPage().catch(() => {})
  }

  async function handleLike(id) {
    const before = posts.find((post) => post.id === id)
    const result = await onLike?.(id)
    const fresh = result?.find((post) => post.id === id)
    if (fresh) {
      setPosts((current) => current.map((post) => (post.id === id ? fresh : post)))
      if (before) {
        setStats((current) => ({
          ...current,
          likes: Math.max(0, current.likes + ((fresh.likes || 0) - (before.likes || 0))),
        }))
      }
    } else {
      await reloadFirstPage().catch(() => {})
    }
  }

  async function handleComment(id, body) {
    const before = posts.find((post) => post.id === id)
    const comments = await onComment?.(id, body)
    if (!comments) return
    setPosts((current) =>
      current.map((post) =>
        post.id === id ? { ...post, commentCount: comments.length } : post,
      ),
    )
    if (before) {
      setStats((current) => ({
        ...current,
        replies: Math.max(0, current.replies + (comments.length - (before.commentCount || 0))),
      }))
    }
  }

  const needle = term.trim().toLowerCase()
  const filteredPosts = useMemo(
    () =>
      posts.filter((post) => {
        if (filter === 'media' && !(post.media?.length > 0)) return false
        if (!needle) return true
        return [post.body, post.tag, ...(post.tags || [])]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(needle))
      }),
    [posts, filter, needle],
  )
  const visiblePosts = useMemo(
    () => sortPosts(filteredPosts, sort === 'top' ? 'top' : 'new'),
    [filteredPosts, sort],
  )

  const postCount = stats.posts || 0

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            Your activity
          </p>
          <h1>My Activity</h1>
          <p className="page-subtitle">
            Every post you have shared with the University of Dhaka — with the likes and
            replies it earned.
          </p>
        </div>
      </section>

      <section className="activity-summary" aria-label="Activity summary">
        <div className="activity-identity">
          <Avatar name={user.name} photo={user.profileData?.profilePhoto} size="lg" />
          <div>
            <strong>{user.name}</strong>
            <span>{user.headline || user.department || 'University of Dhaka'}</span>
            {user.joinedAt && <small>Member since {joinedLabel(user.joinedAt)}</small>}
          </div>
        </div>
        <div className="profile-stats activity-stats">
          <div>
            <strong>{stats.posts}</strong>
            <span>Posts</span>
          </div>
          <div>
            <strong>{stats.likes}</strong>
            <span>Likes received</span>
          </div>
          <div>
            <strong>{stats.replies}</strong>
            <span>Replies received</span>
          </div>
        </div>
      </section>

      <Composer
        key="activity-composer"
        user={user}
        defaultDomain="academics"
        defaultTag="General"
        onCreate={handleCreate}
      />

      {error && (
        <div className="alert" role="alert">
          <span>{error}</span>
          <button type="button" onClick={retry}>
            <RefreshCw size={14} />
            Try again
          </button>
        </div>
      )}

      {loading ? (
        <div className="loading-state">
          <span className="spinner" /> Loading your activity…
        </div>
      ) : posts.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="Nothing shared yet"
          message="Use the box above to share your first post. Everything you post on campus, along with its likes and replies, will be tracked here."
        />
      ) : (
        <>
          <div className="feed-toolbar">
            <span className="feed-count">
              Showing <strong>{visiblePosts.length}</strong> of {postCount}{' '}
              {postCount === 1 ? 'post' : 'posts'}
            </span>
            <div className="sort-group" role="group" aria-label="Filter your posts">
              <button
                type="button"
                className={filter === 'all' ? 'is-active' : undefined}
                onClick={() => setFilter('all')}
                aria-pressed={filter === 'all'}
              >
                All posts
              </button>
              <button
                type="button"
                className={filter === 'media' ? 'is-active' : undefined}
                onClick={() => setFilter('media')}
                aria-pressed={filter === 'media'}
              >
                <ImageIcon size={13} /> With media
              </button>
            </div>
            <div className="sort-group" role="group" aria-label="Sort your posts">
              {SORTS.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={sort === item.id ? 'is-active' : undefined}
                    onClick={() => setSort(item.id)}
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
              icon={Activity}
              title={needle ? 'No matching posts' : 'No posts with media yet'}
              message={
                needle
                  ? `Nothing you shared matches “${term.trim()}”.`
                  : 'Posts with photos or videos will show up under this filter.'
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
                  onLike={handleLike}
                  onComment={handleComment}
                  onBookmark={onBookmark}
                  onShare={onShare}
                  onOpenTag={onOpenTag}
                  onOpenPerson={onOpenPerson}
                  onReport={onReport}
                  onOpenThreadChange={onOpenThreadChange}
                />
              ))}
              {hasMore && (
                <div className="activity-load-more">
                  <button
                    type="button"
                    className="button button--ghost"
                    onClick={loadMore}
                    disabled={loadingMore}
                  >
                    {loadingMore ? 'Loading more…' : 'Load older posts'}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
