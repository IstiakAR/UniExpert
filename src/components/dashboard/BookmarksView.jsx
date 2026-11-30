import { ArrowRight, Bookmark } from 'lucide-react'
import EmptyState from './EmptyState'
import PostCard from './PostCard'
import { sortPosts } from './shared'

export default function BookmarksView({
  user,
  posts,
  term,
  bookmarkedIds,
  openThreadId,
  onBrowse,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenThreadChange,
}) {
  const needle = term.trim().toLowerCase()
  const saved = sortPosts(
    posts.filter(
      (post) =>
        bookmarkedIds.includes(post.id) &&
        (!needle ||
          [post.body, post.author.name, post.tag]
            .filter(Boolean)
            .some((field) => field.toLowerCase().includes(needle))),
    ),
    'new',
  )

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>Bookmarks</h1>
          <p className="page-subtitle">
            Posts you saved on this device. They stay available while you are
            signed in.
          </p>
        </div>
      </section>

      {saved.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title={term.trim() ? 'No saved matches' : 'No bookmarks yet'}
          message={
            term.trim()
              ? `None of your saved posts match “${term.trim()}”.`
              : 'Save a post from the feed and it will appear here.'
          }
          action={
            <button
              type="button"
              className="button button--primary button--sm"
              onClick={onBrowse}
            >
              Browse posts
              <ArrowRight size={14} />
            </button>
          }
        />
      ) : (
        <div className="post-list">
          {saved.map((post) => (
            <PostCard
              key={`${post.id}-${openThreadId === post.id ? 'open' : 'closed'}`}
              post={post}
              user={user}
              bookmarked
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
