import { useEffect, useMemo, useRef, useState } from 'react'
import { MessageSquare, SearchX, Send } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import EmptyState from './EmptyState'

// There is no messaging API yet: the database has conversations/messages
// tables, but the server exposes no routes for them. Until that exists this
// page keeps threads in localStorage so the UI can be reviewed, and says so
// plainly rather than pretending messages were delivered.

const storageKey = (userId) => `uniexpert:preview-messages:${userId}`

// Ids for local-only preview rows. Kept outside the component so the render
// path stays pure.
function localId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

function loadThreads(userId) {
  try {
    const raw = window.localStorage.getItem(storageKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveThreads(userId, threads) {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(threads))
  } catch {
    // Storage full or disabled: the preview just will not persist.
  }
}

function timeLabel(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const today = new Date()
  const sameDay = date.toDateString() === today.toDateString()
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function preview(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  return clean.length > 46 ? `${clean.slice(0, 46)}…` : clean
}

export default function MessengerView({ user, term = '' }) {
  const [threads, setThreads] = useState(() => loadThreads(user.id))
  const [activeId, setActiveId] = useState(null)
  const [draft, setDraft] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [people, setPeople] = useState([])
  const [pickerError, setPickerError] = useState('')
  const scrollRef = useRef(null)

  // People you could message: the same verified mentor directory the
  // mentorship page uses. Any real "start a chat" needs a server route.
  useEffect(() => {
    let alive = true
    api.experts()
      .then((data) => {
        if (alive) setPeople((data.experts || []).filter((person) => person.id !== user.id))
      })
      .catch(() => {
        if (alive) setPickerError('Could not load people to message.')
      })
    return () => {
      alive = false
    }
  }, [user.id])

  useEffect(() => {
    saveThreads(user.id, threads)
  }, [threads, user.id])

  const visibleThreads = useMemo(() => {
    const needle = term.trim().toLowerCase()
    if (!needle) return threads
    return threads.filter((thread) =>
      [thread.name, thread.headline, ...thread.messages.map((m) => m.body)]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(needle)),
    )
  }, [threads, term])

  const active = useMemo(
    () => threads.find((thread) => thread.id === activeId) ?? null,
    [threads, activeId],
  )

  useEffect(() => {
    const pane = scrollRef.current
    if (pane) pane.scrollTop = pane.scrollHeight
  }, [activeId, active?.messages?.length])

  function startThread(person) {
    const existing = threads.find((thread) => thread.personId === person.id)
    if (existing) {
      setActiveId(existing.id)
      setPickerOpen(false)
      return
    }
    const thread = {
      id: localId(`t-${person.id}`),
      personId: person.id,
      name: person.name,
      headline: person.headline || '',
      messages: [],
    }
    setThreads((current) => [thread, ...current])
    setActiveId(thread.id)
    setPickerOpen(false)
  }

  function send(event) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || !active) return
    const message = {
      id: localId('m'),
      from: 'me',
      body,
      at: new Date().toISOString(),
    }
    setThreads((current) =>
      current.map((thread) =>
        thread.id === active.id
          ? { ...thread, messages: [...thread.messages, message] }
          : thread,
      ),
    )
    setDraft('')
  }

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>Messages</h1>
          <p className="page-subtitle">
            Private conversations with verified mentors.
          </p>
        </div>
        <button
          type="button"
          className="button button--primary button--sm"
          onClick={() => setPickerOpen((open) => !open)}
        >
          <MessageSquare size={14} /> New message
        </button>
      </section>

      <p className="messenger-preview-note" role="note">
        Preview only — conversations are saved in this browser. Delivering
        messages needs a server endpoint that does not exist yet.
      </p>

      {pickerOpen && (
        <div className="messenger-picker">
          <div className="messenger-picker-head">
            <strong>Start a conversation</strong>
            <button type="button" className="button button--ghost button--sm" onClick={() => setPickerOpen(false)}>
              Close
            </button>
          </div>
          {pickerError ? (
            <p className="inline-error" role="alert">{pickerError}</p>
          ) : people.length === 0 ? (
            <p className="messenger-picker-empty">No verified mentors to message yet.</p>
          ) : (
            <div className="messenger-picker-list">
              {people.map((person) => (
                <button key={person.id} type="button" onClick={() => startThread(person)}>
                  <Avatar name={person.name} size="sm" />
                  <span>
                    <strong>{person.name}</strong>
                    <small>{person.headline || 'University of Dhaka'}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {threads.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No conversations"
          message="Choose “New message” to start one with a mentor."
        />
      ) : visibleThreads.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No matching conversations"
          message={`Nothing matches “${term.trim()}”.`}
        />
      ) : (
        <div className="messenger-shell">
          <aside className="messenger-list" aria-label="Conversations">
            {visibleThreads.map((thread) => {
              const last = thread.messages.at(-1)
              return (
                <button
                  key={thread.id}
                  type="button"
                  className={thread.id === activeId ? 'is-active' : undefined}
                  onClick={() => setActiveId(thread.id)}
                >
                  <Avatar name={thread.name} size="sm" />
                  <span className="messenger-list-copy">
                    <strong>{thread.name}</strong>
                    <small>{last ? preview(last.body) : 'No messages yet'}</small>
                  </span>
                  {last && <time>{timeLabel(last.at)}</time>}
                </button>
              )
            })}
          </aside>

          <section className="messenger-thread" aria-label="Conversation">
            {active ? (
              <>
                <header className="messenger-thread-head">
                  <Avatar name={active.name} size="sm" />
                  <div>
                    <strong>{active.name}</strong>
                    <small>{active.headline || 'University of Dhaka'}</small>
                  </div>
                </header>

                <div className="messenger-messages" ref={scrollRef}>
                  {active.messages.length === 0 ? (
                    <p className="messenger-empty-thread">
                      This is the start of your conversation with {active.name}.
                    </p>
                  ) : (
                    active.messages.map((message) => (
                      <div
                        key={message.id}
                        className={`messenger-bubble${message.from === 'me' ? ' is-mine' : ''}`}
                      >
                        <p>{message.body}</p>
                        <time>{timeLabel(message.at)}</time>
                      </div>
                    ))
                  )}
                </div>

                <form className="messenger-compose" onSubmit={send}>
                  <input
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={`Message ${active.name.split(' ')[0]}…`}
                    aria-label="Message"
                    maxLength={2000}
                  />
                  <button
                    type="submit"
                    className="button button--primary button--sm"
                    disabled={!draft.trim()}
                    aria-label="Send message"
                  >
                    <Send size={15} />
                  </button>
                </form>
              </>
            ) : (
              <div className="messenger-placeholder">
                <MessageSquare size={22} />
                <p>Pick a conversation to read and reply.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
