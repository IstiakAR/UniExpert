import { useEffect, useMemo, useRef, useState } from 'react'
import { MessageSquare, SearchX, Send } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import EmptyState from './EmptyState'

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

export default function MessengerView({ user, term = '', initialPerson = null }) {
  const initialPersonId = initialPerson?.id
  const [conversations, setConversations] = useState([])
  const [activeId, setActiveId] = useState(null)
  const [activePerson, setActivePerson] = useState(null)
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [threadLoading, setThreadLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [peopleQuery, setPeopleQuery] = useState('')
  const [people, setPeople] = useState([])
  const [peopleLoading, setPeopleLoading] = useState(false)
  const [peopleError, setPeopleError] = useState('')
  const scrollRef = useRef(null)

  useEffect(() => {
    let active = true
    api.conversations()
      .then((data) => {
        if (!active) return
        const items = data.conversations || []
        setConversations(items)
        if (!initialPersonId) {
          setActiveId((current) => current ?? items[0]?.id ?? null)
          setActivePerson((current) => current ?? items[0]?.person ?? null)
        }
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [initialPersonId, user.id])

  useEffect(() => {
    if (!initialPerson?.id) return undefined

    let active = true
    api.openConversation(initialPerson.id)
      .then(async ({ conversationId }) => {
        if (!active) return
        setError('')
        setMessages([])
        setActiveId(conversationId)
        setActivePerson(initialPerson)
        setPickerOpen(false)
        const data = await api.conversations()
        if (active) setConversations(data.conversations || [])
      })
      .catch((err) => {
        if (active) setError(err.message)
      })

    return () => {
      active = false
    }
  }, [initialPerson, user.id])

  useEffect(() => {
    let active = true
    if (!activeId) {
      Promise.resolve().then(() => {
        if (!active) return
        setActivePerson(null)
        setMessages([])
      })
      return () => {
        active = false
      }
    }

    api.conversation(activeId)
      .then(async (data) => {
        if (!active) return
        setError('')
        setActivePerson(data.conversation.person)
        setMessages(data.messages || [])
        await api.markConversationRead(activeId)
        if (active) {
          setConversations((current) =>
            current.map((item) =>
              item.id === activeId ? { ...item, unreadCount: 0 } : item,
            ),
          )
        }
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setThreadLoading(false)
      })

    return () => {
      active = false
    }
  }, [activeId])

  useEffect(() => {
    if (!activeId) return undefined

    let active = true
    const timer = window.setInterval(async () => {
      try {
        const [inbox, thread] = await Promise.all([
          api.conversations(),
          api.conversation(activeId),
        ])
        if (!active) return
        setError('')
        setConversations(inbox.conversations || [])
        setActivePerson(thread.conversation.person)
        setMessages(thread.messages || [])
        await api.markConversationRead(activeId)
        if (active) {
          setConversations((current) =>
            current.map((item) =>
              item.id === activeId ? { ...item, unreadCount: 0 } : item,
            ),
          )
        }
      } catch (err) {
        if (active) setError(err.message)
      }
    }, 10000)

    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [activeId])

  useEffect(() => {
    if (!pickerOpen) return undefined

    let active = true
    const timer = window.setTimeout(() => {
      setPeopleLoading(true)
      setPeopleError('')
      api.people(peopleQuery)
        .then((data) => {
          if (active) setPeople(data.people || [])
        })
        .catch((err) => {
          if (active) setPeopleError(err.message)
        })
        .finally(() => {
          if (active) setPeopleLoading(false)
        })
    }, 180)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [pickerOpen, peopleQuery])

  const visibleConversations = useMemo(() => {
    const needle = term.trim().toLowerCase()
    if (!needle) return conversations
    return conversations.filter((conversation) =>
      [
        conversation.person?.name,
        conversation.person?.headline,
        conversation.lastMessage?.body,
      ]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(needle)),
    )
  }, [conversations, term])

  const activeConversation = conversations.find((item) => item.id === activeId)

  useEffect(() => {
    const pane = scrollRef.current
    if (pane) pane.scrollTop = pane.scrollHeight
  }, [activeId, messages.length])

  async function startConversation(person) {
    setError('')
    setMessages([])
    try {
      const { conversationId } = await api.openConversation(person.id)
      setActiveId(conversationId)
      setActivePerson(person)
      setPickerOpen(false)
      const data = await api.conversations()
      setConversations(data.conversations || [])
    } catch (err) {
      setError(err.message)
    }
  }

  async function send(event) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || !activeId || sending) return

    setSending(true)
    setError('')
    try {
      const { message } = await api.sendMessage(activeId, body)
      setMessages((current) => [...current, message])
      setDraft('')
      setConversations((current) => {
        const existing = current.find((item) => item.id === activeId)
        const updated = existing
          ? {
              ...existing,
              lastMessage: { body: message.body, createdAt: message.createdAt },
              unreadCount: 0,
            }
          : {
              id: activeId,
              person: activePerson,
              lastMessage: { body: message.body, createdAt: message.createdAt },
              unreadCount: 0,
            }
        return [updated, ...current.filter((item) => item.id !== activeId)]
      })
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(false)
    }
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
          <p className="page-subtitle">Private conversations with campus members.</p>
        </div>
        <button
          type="button"
          className="button button--primary button--sm"
          onClick={() => setPickerOpen((open) => !open)}
        >
          <MessageSquare size={14} /> New message
        </button>
      </section>

      {error && <p className="inline-error" role="alert">{error}</p>}

      {pickerOpen && (
        <div className="messenger-picker">
          <div className="messenger-picker-head">
            <strong>Start a conversation</strong>
            <button
              type="button"
              className="button button--ghost button--sm"
              onClick={() => setPickerOpen(false)}
            >
              Close
            </button>
          </div>
          <label className="messenger-picker-search">
            <span className="sr-only">Search people</span>
            <input
              value={peopleQuery}
              onChange={(event) => setPeopleQuery(event.target.value)}
              placeholder="Search by name, department, university, or work"
            />
          </label>
          {peopleError ? (
            <p className="inline-error" role="alert">{peopleError}</p>
          ) : peopleLoading ? (
            <p className="messenger-picker-empty">Searching people…</p>
          ) : people.length === 0 ? (
            <p className="messenger-picker-empty">No people match this search.</p>
          ) : (
            <div className="messenger-picker-list">
              {people.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => startConversation(person)}
                >
                  <Avatar name={person.name} size="sm" />
                  <span>
                    <strong>{person.name}</strong>
                    <small>{person.headline || person.department || person.campus}</small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {loading ? (
        <div className="loading-state"><span className="spinner" /> Loading conversations…</div>
      ) : visibleConversations.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title={term.trim() ? 'No matching conversations' : 'No conversations yet'}
          message={
            term.trim()
              ? `Nothing matches “${term.trim()}”.`
              : 'Open someone’s profile or choose “New message” to start a conversation.'
          }
        />
      ) : (
        <div className="messenger-shell">
          <aside className="messenger-list" aria-label="Conversations">
            {visibleConversations.map((conversation) => (
              <button
                key={conversation.id}
                type="button"
                className={conversation.id === activeId ? 'is-active' : undefined}
                onClick={() => {
                  setActiveId(conversation.id)
                  setActivePerson(conversation.person)
                  setMessages([])
                  setDraft('')
                }}
              >
                <Avatar name={conversation.person.name} size="sm" />
                <span className="messenger-list-copy">
                  <strong>{conversation.person.name}</strong>
                  <small>
                    {conversation.lastMessage
                      ? preview(conversation.lastMessage.body)
                      : 'No messages yet'}
                  </small>
                </span>
                {conversation.unreadCount > 0 && (
                  <span className="messenger-unread" aria-label={`${conversation.unreadCount} unread messages`}>
                    {conversation.unreadCount > 9 ? '9+' : conversation.unreadCount}
                  </span>
                )}
                {conversation.lastMessage && (
                  <time>{timeLabel(conversation.lastMessage.createdAt)}</time>
                )}
              </button>
            ))}
          </aside>

          <section className="messenger-thread" aria-label="Conversation">
            {threadLoading && !activePerson ? (
              <div className="messenger-placeholder"><p>Loading conversation…</p></div>
            ) : activeId && activePerson ? (
              <>
                <header className="messenger-thread-head">
                  <Avatar name={activePerson.name} size="sm" />
                  <div>
                    <strong>{activePerson.name}</strong>
                    <small>{activePerson.headline || activePerson.department || 'University of Dhaka'}</small>
                  </div>
                </header>

                <div className="messenger-messages" ref={scrollRef}>
                  {threadLoading && messages.length === 0 ? (
                    <p className="messenger-empty-thread">Loading messages…</p>
                  ) : messages.length === 0 ? (
                    <p className="messenger-empty-thread">
                      This is the start of your conversation with {activePerson.name}.
                    </p>
                  ) : (
                    messages.map((message) => (
                      <div
                        key={message.id}
                        className={`messenger-bubble${String(message.senderId) === String(user.id) ? ' is-mine' : ''}`}
                      >
                        <p>{message.body}</p>
                        <time>{timeLabel(message.createdAt)}</time>
                      </div>
                    ))
                  )}
                </div>

                <form className="messenger-compose" onSubmit={send}>
                  <input
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={`Message ${activePerson.name.split(' ')[0]}…`}
                    aria-label="Message"
                    maxLength={2000}
                  />
                  <button
                    type="submit"
                    className="button button--primary button--sm"
                    disabled={!draft.trim() || sending}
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
      {activeConversation && (
        <span className="sr-only" aria-live="polite">
          Conversation with {activeConversation.person.name}
        </span>
      )}
    </div>
  )
}
