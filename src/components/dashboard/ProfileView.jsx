import { MessageSquare, ThumbsUp } from 'lucide-react'
import Avatar from './Avatar'
import EmptyState from './EmptyState'
import PostCard from './PostCard'
import { sortPosts } from './shared'

function joined(value) {
  if (!value) return '—'
  const date = new Date(value.includes('T') ? value : `${value}Z`)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
      })
}

export default function ProfileView({
  user,
  posts,
  term,
  bookmarkedIds,
  openThreadId,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenThreadChange,
}) {
  const mine = sortPosts(
    posts.filter(
      (post) =>
        post.author?.id === user.id &&
        (!term.trim() ||
          [post.body, post.tag]
            .filter(Boolean)
            .some((field) => field.toLowerCase().includes(term.trim().toLowerCase()))),
    ),
    'new',
  )
  const upvotes = mine.reduce((total, post) => total + (post.likes || 0), 0)
  const replies = mine.reduce(
    (total, post) => total + (post.commentCount || 0),
    0,
  )

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>My Profile</h1>
          <p className="page-subtitle">
            Your activity in the University of Dhaka community.
          </p>
        </div>
      </section>

      <section className="profile-card">
        <Avatar name={user.name} size="lg" />
        <div className="profile-identity">
          <h2>{user.name}</h2>
          <p>{user.headline || 'University of Dhaka community member'}</p>
          <div className="profile-meta">
            <span>{user.email}</span>
            <span>{user.role === 'student' ? 'Student' : 'Alumni / Faculty'}</span>
            <span>Joined {joined(user.joinedAt)}</span>
          </div>
        </div>
      </section>

      <div className="profile-stats">
        <div>
          <strong>{mine.length}</strong>
          <span>Posts</span>
        </div>
        <div>
          <strong>{upvotes}</strong>
          <span>Upvotes received</span>
        </div>
        <div>
          <strong>{replies}</strong>
          <span>Replies</span>
        </div>
        <div>
          <strong>{bookmarkedIds.length}</strong>
          <span>Bookmarks</span>
        </div>
      </div>

      <div className="feed-toolbar">
        <span className="feed-count">
          Your posts
          <strong>{mine.length}</strong>
        </span>
      </div>

      {mine.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={term.trim() ? 'No matching posts' : 'No posts yet'}
          message={
            term.trim()
              ? `None of your posts match “${term.trim()}”.`
              : 'Posts you share will show up here.'
          }
        />
      ) : (
        <div className="post-list">
          {mine.map((post) => (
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

      <p className="profile-note">
        <ThumbsUp size={13} />
        Upvotes and replies are calculated from the current feed.
      </p>
    </div>
  )
}
