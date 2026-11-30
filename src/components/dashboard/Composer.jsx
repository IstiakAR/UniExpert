import { useState } from 'react'
import { Send } from 'lucide-react'
import Avatar from './Avatar'
import { TAGS } from './shared'

export default function Composer({ user, defaultTag, onCreate }) {
  const [body, setBody] = useState('')
  const [tag, setTag] = useState(defaultTag || 'General')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (busy || body.trim().length < 3) return
    setBusy(true)
    setError('')
    try {
      await onCreate(body.trim(), tag)
      setBody('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="composer" onSubmit={submit}>
      <div className="composer-head">
        <Avatar name={user.name} size="sm" />
        <span>
          Share with <strong>University of Dhaka</strong>
        </span>
      </div>
      <textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Ask a question, share an opportunity, start a study group…"
        maxLength={600}
        rows={3}
        aria-label="Write a post"
      />
      <div className="composer-foot">
        <select
          className="select"
          value={tag}
          onChange={(event) => setTag(event.target.value)}
          aria-label="Post topic"
        >
          {TAGS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <span className="composer-count">{body.length}/600</span>
        <button
          type="submit"
          className="button button--primary button--sm"
          disabled={busy || body.trim().length < 3}
        >
          <Send size={14} />
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>
      {error && <p className="inline-error">{error}</p>}
    </form>
  )
}
