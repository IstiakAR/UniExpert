import { useEffect, useState } from 'react'
import { ArrowLeft, BadgeCheck, Bell, Check, Clock, Hash, Users } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import EmptyState from './EmptyState'
import PostCard from './PostCard'
import { DOMAIN_OPTIONS } from './shared'

export default function TagView({
  slug,
  user,
  term = '',
  bookmarkedIds,
  onBack,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenPerson,
}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [followBusy, setFollowBusy] = useState(false)

  useEffect(() => {
    let alive = true
    api.tagPage(slug)
      .then((res) => {
        if (alive) {
          setError('')
          setData(res)
        }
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
  }, [slug])

  async function toggleFollow() {
    if (followBusy || !data) return
    setFollowBusy(true)
    try {
      const res = await api.toggleTagFollow(slug)
      setData((prev) =>
        prev
          ? {
              ...prev,
              tag: {
                ...prev.tag,
                following: res.following,
                follower_count: res.followerCount,
              },
            }
          : prev,
      )
    } finally {
      setFollowBusy(false)
    }
  }

  async function handleTagLike(postId) {
    const updated = await onLike(postId)
    if (updated) {
      const changed = updated.find((p) => p.id === postId)
      if (changed) {
        setData((prev) => prev ? { ...prev, posts: prev.posts.map((p) => (p.id === postId ? changed : p)) } : prev)
        return updated
      }
    }
    setData((prev) => prev ? {
      ...prev,
      posts: prev.posts.map((p) => {
        if (p.id !== postId) return p
        const liked = !p.liked
        return { ...p, liked, likes: Math.max(0, (p.likes || 0) + (liked ? 1 : -1)) }
      }),
    } : prev)
    return updated
  }

  async function handleTagComment(postId, body) {
    const comments = await onComment(postId, body)
    setData((prev) => prev ? {
      ...prev,
      posts: prev.posts.map((p) => (p.id === postId ? { ...p, commentCount: comments.length } : p)),
    } : prev)
    return comments
  }

  const domainObj = DOMAIN_OPTIONS.find((d) => d.id === data?.tag?.domain)
  const needle = term.trim().toLowerCase()
  const filteredPosts = (data?.posts || []).filter((post) =>
    !needle || [post.body, post.author?.name, post.tag].filter(Boolean).some((f) => f.toLowerCase().includes(needle))
  )

  return (
    <div className="content-column">
      <div className="tag-page-nav">
        <button type="button" className="button button--ghost button--sm" onClick={onBack}>
          <ArrowLeft size={14} /> Back to feed
        </button>
      </div>

      {loading ? (
        <div className="loading-state">
          <span className="spinner" />
          Loading #{slug}…
        </div>
      ) : error || !data ? (
        <EmptyState
          icon={Hash}
          title={`Tag #${slug} not found`}
          message={error || 'This tag has not been created yet.'}
        />
      ) : (
        <>
          <section className="page-head tag-page-head">
            <div>
              <p className="page-eyebrow">
                <span className="eyebrow-dot" />
                {domainObj?.label || data.tag.domain}
              </p>
              <h1>{data.tag.label}</h1>
              {data.tag.status === 'pending' && (
                <p className="tag-pending-note" role="note">
                  <Clock size={13} /> Awaiting admin approval. Only you can see this tag until it is approved.
                </p>
              )}
              <p className="page-subtitle">
                {data.tag.follower_count || 0} followers · {data.posts.length} posts ·{' '}
                {data.experts.length} verified experts
              </p>
            </div>
            <button
              type="button"
              className={`button ${data.tag.following ? 'button--ghost' : 'button--primary'}`}
              onClick={toggleFollow}
              disabled={followBusy}
            >
              {data.tag.following ? (
                <>
                  <Check size={15} /> Following
                </>
              ) : (
                <>
                  <Bell size={15} /> Follow tag
                </>
              )}
            </button>
          </section>

          {data.experts.length > 0 && (
            <section className="rail-card tag-experts-box">
              <div className="rail-card-head">
                <h2>
                  <Users size={15} /> Verified Experts for {data.tag.label}
                </h2>
              </div>
              <div className="tag-experts-grid">
                {data.experts.map((expert) => (
                  <button
                    type="button"
                    className="tag-expert-pill"
                    key={expert.id}
                    onClick={() => onOpenPerson?.(expert.id)}
                  >
                    <Avatar name={expert.name} size="xs" />
                    <div>
                      <strong>
                        {expert.name} <BadgeCheck size={13} color="#6d28d9" />
                      </strong>
                      <span>{expert.headline || expert.campus}</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {filteredPosts.length ? (
            <div className="post-list">
              {filteredPosts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  user={user}
                  bookmarked={bookmarkedIds.includes(post.id)}
                  onLike={handleTagLike}
                  onComment={handleTagComment}
                  onBookmark={onBookmark}
                  onShare={onShare}
                  onOpenTag={onOpenTag}
                  onOpenPerson={onOpenPerson}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Hash}
              title={needle ? 'No matching posts' : `No posts tagged ${data.tag.label} yet`}
              message={needle ? `Nothing matches "${term.trim()}" in ${data.tag.label}.` : 'Be the first to share a post with this tag!'}
            />
          )}
        </>
      )}
    </div>
  )
}
