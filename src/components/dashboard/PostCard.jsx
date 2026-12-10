import { useState } from 'react'
import {
  ArrowUp,
  Bookmark,
  MessageCircle,
  MessageSquareReply,
  Flag,
  Share2,
} from 'lucide-react'
import Avatar from './Avatar'
import CommentThread from './CommentThread'
import { DOMAIN_OPTIONS, postParts, timeAgo } from './shared'

export default function PostCard({
  post,
  user,
  bookmarked,
  autoOpen,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenPerson,
  onReport,
  onOpenThreadChange,
}) {
  const [threadOpen, setThreadOpen] = useState(Boolean(autoOpen))
  const { title, body } = postParts(post.body)
  const replies = post.commentCount || 0

  function toggleThread() {
    if (autoOpen) onOpenThreadChange?.(null)
    setThreadOpen((open) => !open)
  }

  function openThread() {
    if (autoOpen) onOpenThreadChange?.(null)
    setThreadOpen(true)
  }

  return (
    <article
      id={`post-${post.id}`}
      className={`post-card${threadOpen ? ' is-open' : ''}`}
    >
      <header className="post-head">
        <Avatar name={post.author.name} photo={post.author.profilePhoto} size="sm" />
        <div className="post-identity">
          {onOpenPerson && post.author?.id ? (
            <button type="button" className="post-author-btn" onClick={() => onOpenPerson(post.author.id)}>
              <strong>{post.author.name}</strong>
            </button>
          ) : (
            <strong>{post.author.name}</strong>
          )}
          <span>{post.groupId ? timeAgo(post.createdAt) : `University of Dhaka · ${timeAgo(post.createdAt)}`}</span>
        </div>
        {post.tag && (
          <button
            type="button"
            className="post-tag"
            onClick={() => onOpenTag(post.tag)}
            title={`Show ${post.tag} posts`}
          >
            {post.tag}
          </button>
        )}
      </header>

      <div className="post-copy">
        {title && <h3>{title}</h3>}
        {body && <p>{body}</p>}
      </div>

      {(post.domain || (post.tags && post.tags.length > 0)) && (
        <div className="post-hashtags">
          {post.domain && (
            <span className="post-domain-badge">
              {DOMAIN_OPTIONS.find((d) => d.id === post.domain)?.label || post.domain}
            </span>
          )}
          {(post.tags || []).map((slug) => (
            <button
              key={slug}
              type="button"
              className="post-hashtag-chip"
              onClick={() => onOpenTag?.(`#${slug}`)}
              title={`Open #${slug} page`}
            >
              #{slug}
            </button>
          ))}
        </div>
      )}

      {post.media?.length > 0 && <div className={`post-media-grid${post.media.length === 1 ? ' is-single' : ''}`}>
        {post.media.map((item, index) => item.type === 'video' ? (
          <video key={`${item.name}-${index}`} src={item.url || item.data} controls preload="metadata" aria-label={item.name || 'Post video'} />
        ) : (
          <img key={`${item.name}-${index}`} src={item.url || item.data} alt={item.name || 'Post image'} loading="lazy" />
        ))}
      </div>}

      <footer className="post-actions">
        <button
          type="button"
          className={`post-action post-vote${post.liked ? ' is-liked' : ''}`}
          onClick={() => onLike(post.id)}
          aria-pressed={post.liked}
          aria-label={post.liked ? 'Remove upvote' : 'Upvote'}
        >
          <ArrowUp size={15} strokeWidth={2.6} />
          <span>{post.likes}</span>
        </button>
        <button
          type="button"
          className={`post-action${threadOpen ? ' is-open' : ''}`}
          onClick={toggleThread}
          aria-expanded={threadOpen}
        >
          <MessageCircle size={15} />
          <span>
            {replies} {replies === 1 ? 'reply' : 'replies'}
          </span>
        </button>
        <button
          type="button"
          className="post-action"
          onClick={openThread}
        >
          <MessageSquareReply size={15} />
          <span>Reply</span>
        </button>
        {onBookmark && <button
          type="button"
          className={`post-action${bookmarked ? ' is-saved' : ''}`}
          onClick={() => onBookmark(post.id)}
          aria-pressed={bookmarked}
          aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark post'}
        >
          <Bookmark size={15} fill={bookmarked ? 'currentColor' : 'none'} />
          <span>{bookmarked ? 'Saved' : 'Save'}</span>
        </button>}
        {onReport && (
          <button
            type="button"
            className="post-action"
            onClick={() => onReport('post', post.id)}
            aria-label="Report post"
          >
            <Flag size={14} />
            <span>Report</span>
          </button>
        )}
        {onShare && <button
          type="button"
          className="post-action post-share"
          onClick={() => onShare(post)}
          aria-label="Copy link to post"
        >
          <Share2 size={15} />
          <span>Share</span>
        </button>}
      </footer>

      {threadOpen && (
        <CommentThread post={post} user={user} onComment={onComment} onReport={onReport} />
      )}
    </article>
  )
}
