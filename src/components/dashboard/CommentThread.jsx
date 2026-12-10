import { useEffect, useRef, useState } from 'react'
import { Flag, Send } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import { timeAgo } from './shared'

export default function CommentThread({ post, user, onComment, onReport }) {
  const [comments, setComments] = useState(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    let alive = true
    api
      .comments(post.id)
      .then(({ comments: rows }) => {
        if (alive) setComments(rows)
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
    return () => {
      alive = false
    }
  }, [post.id])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  async function submit(event) {
    event.preventDefault()
    if (busy || draft.trim().length < 2) return
    setBusy(true)
    setError('')
    try {
      const next = await onComment(post.id, draft.trim())
      setComments(next)
      setDraft('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="comment-thread" aria-label="Replies">
      {comments === null && !error && (
        <p className="thread-status">Loading replies…</p>
      )}

      {(comments ?? []).map((comment) => (
        <article className="comment" key={comment.id}>
          <Avatar name={comment.author.name} photo={comment.author.profilePhoto} size="xs" />
          <div className="comment-body">
            <div className="comment-meta">
              <strong>{comment.author.name}</strong>
              <span>{timeAgo(comment.createdAt)}</span>
              {onReport && comment.author.id !== user.id && (
                <button
                  type="button"
                  className="comment-report"
                  onClick={() => onReport('comment', comment.id)}
                  aria-label={`Report reply by ${comment.author.name}`}
                  title="Report reply"
                >
                  <Flag size={12} />
                </button>
              )}
            </div>
            <p>{comment.body}</p>
          </div>
        </article>
      ))}

      {comments !== null && comments.length === 0 && (
        <p className="thread-status">No replies yet — start the conversation.</p>
      )}

      <form className="reply-form" onSubmit={submit}>
        <Avatar name={user.name} photo={user.profileData?.profilePhoto} size="xs" />
        <input
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={`Reply as ${user.name.split(' ')[0]}…`}
          maxLength={400}
          aria-label="Write a reply"
        />
        <button
          type="submit"
          className="button button--primary button--sm"
          disabled={busy || draft.trim().length < 2}
        >
          <Send size={13} />
          {busy ? 'Sending…' : 'Reply'}
        </button>
      </form>
      {error && <p className="inline-error">{error}</p>}
    </section>
  )
}
