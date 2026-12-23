import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  MessageSquare,
  MessageSquarePlus,
  Search,
  Send,
  SquarePen,
  UserRound,
  X,
} from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import { MESSAGES_CHANGED } from './shared'

const RUN_GAP_MS = 5 * 60 * 1000

function timeLabel(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const today = new Date()
  const sameDay = date.toDateString() === today.toDateString()
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function clockLabel(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

function dayKey(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

function dayLabel(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === today.toDateString()) return 'Today'
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  const sameYear = date.getFullYear() === today.getFullYear()
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

function preview(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  return clean.length > 56 ? `${clean.slice(0, 56)}…` : clean
}

export default function MessengerView({
  user,
  term = '',
  initialPerson = null,
  onOpenPerson,
}) {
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
  const [listQuery, setListQuery] = useState('')
  const scrollRef = useRef(null)
  const composerRef = useRef(null)
  const pickerInputRef = useRef(null)

  useEffect(() => {
    let active = true
    api.conversations()
      .then((data) => {
        if (!active) return
        const items = data.conversations || []
        setConversations(items)
        // On wide screens open the most recent chat straight away; on phones
        // show the conversation list first, like a native messenger.
        const wide = window.matchMedia?.('(min-width: 901px)').matches
        if (!initialPersonId && wide && items[0]) {
          setThreadLoading(true)
          setActiveId((current) => current ?? items[0].id)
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
        setThreadLoading(true)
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
        try {
          await api.markConversationRead(activeId)
          if (!active) return
          setConversations((current) =>
            current.map((item) =>
              item.id === activeId ? { ...item, unreadCount: 0 } : item,
            ),
          )
          window.dispatchEvent(new Event(MESSAGES_CHANGED))
        } catch {
          // A failed read receipt should not break the thread.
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
        const items = inbox.conversations || []
        setConversations(items)
        setActivePerson(thread.conversation.person)
        setMessages(thread.messages || [])
        const current = items.find((item) => item.id === activeId)
        if (current?.unreadCount > 0) {
          await api.markConversationRead(activeId)
          if (!active) return
          setConversations((list) =>
            list.map((item) =>
              item.id === activeId ? { ...item, unreadCount: 0 } : item,
            ),
          )
          window.dispatchEvent(new Event(MESSAGES_CHANGED))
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

  useEffect(() => {
    if (!pickerOpen) return undefined
    function onKeyDown(event) {
      if (event.key === 'Escape') setPickerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    const timer = window.setTimeout(() => pickerInputRef.current?.focus(), 40)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.clearTimeout(timer)
    }
  }, [pickerOpen])

  // Grow the composer with its content, up to about five lines.
  useEffect(() => {
    const field = composerRef.current
    if (!field) return
    field.style.height = 'auto'
    field.style.height = `${Math.min(field.scrollHeight, 120)}px`
  }, [draft])

  const visibleConversations = useMemo(() => {
    const needles = [
      term.trim().toLowerCase(),
      listQuery.trim().toLowerCase(),
    ].filter(Boolean)
    if (needles.length === 0) return conversations
    return conversations.filter((conversation) => {
      const fields = [
        conversation.person?.name,
        conversation.person?.headline,
        conversation.person?.department,
        conversation.lastMessage?.body,
      ]
        .filter(Boolean)
        .map((field) => String(field).toLowerCase())
      return needles.every((needle) => fields.some((field) => field.includes(needle)))
    })
  }, [conversations, term, listQuery])

  const renderedMessages = useMemo(
    () =>
      messages.map((message, index) => {
        const previous = index > 0 ? messages[index - 1] : null
        const mine = String(message.senderId) === String(user.id)
        const showDay = !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt)
        let continued = false
        if (
          previous &&
          !showDay &&
          String(previous.senderId) === String(message.senderId)
        ) {
          const gap = Math.abs(new Date(message.createdAt) - new Date(previous.createdAt))
          continued = gap < RUN_GAP_MS
        }
        return { message, mine, showDay, continued }
      }),
    [messages, user.id],
  )

  const activeConversation = conversations.find((item) => item.id === activeId)

  useEffect(() => {
    const pane = scrollRef.current
    if (pane) pane.scrollTop = pane.scrollHeight
  }, [activeId, messages.length, threadLoading])

  function selectConversation(conversation) {
    if (conversation.id === activeId) return
    setActiveId(conversation.id)
    setActivePerson(conversation.person)
    setMessages([])
    setDraft('')
    setError('')
    setThreadLoading(true)
  }

  function backToList() {
    setActiveId(null)
    setDraft('')
    setError('')
    setThreadLoading(false)
  }

  function closePicker() {
    setPickerOpen(false)
    setPeopleQuery('')
  }

  async function startConversation(person) {
    setError('')
    try {
      const { conversationId } = await api.openConversation(person.id)
      if (conversationId !== activeId) {
        setThreadLoading(true)
        setMessages([])
        setDraft('')
        setActiveId(conversationId)
        setActivePerson(person)
      }
      closePicker()
      const data = await api.conversations()
      setConversations(data.conversations || [])
    } catch (err) {
      setError(err.message)
    }
  }

  async function sendMessage() {
    const body = draft.trim()
    if (!body || !activeId || sending) return

    setSending(true)
    setError('')
    try {
      const { message } = await api.sendMessage(activeId, body)
      setMessages((current) =>
        current.some((item) => item.id === message.id)
          ? current
          : [...current, message],
      )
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

  const matchedNeedle = listQuery.trim() || term.trim()

  return (
    <div className="messenger-page">
      {error && (
        <p className="inline-error messenger-error" role="alert">{error}</p>
      )}

      <div className={`messenger-shell${activeId ? ' has-thread' : ''}`}>
        <aside className="messenger-list" aria-label="Conversations">
          <header className="messenger-list-head">
            <div>
              <h1>Messages</h1>
              <p>Private conversations</p>
            </div>
            <button
              type="button"
              className="messenger-icon-btn"
              onClick={() => setPickerOpen(true)}
              aria-label="New message"
              title="New message"
            >
              <SquarePen size={17} />
            </button>
          </header>

          <div className="messenger-search">
            <Search size={15} />
            <input
              value={listQuery}
              onChange={(event) => setListQuery(event.target.value)}
              placeholder="Search conversations"
              aria-label="Search conversations"
            />
            {listQuery && (
              <button
                type="button"
                className="messenger-search-clear"
                onClick={() => setListQuery('')}
                aria-label="Clear conversation search"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="messenger-list-scroll" role="listbox" aria-label="Conversation list">
            {loading ? (
              <div className="messenger-list-state">
                <span className="spinner" /> Loading conversations…
              </div>
            ) : visibleConversations.length === 0 ? (
              <div className="messenger-list-state">
                <p>
                  {matchedNeedle
                    ? `No conversations match “${matchedNeedle}”.`
                    : 'No conversations yet.'}
                </p>
                {!matchedNeedle && (
                  <button
                    type="button"
                    className="button button--primary button--sm"
                    onClick={() => setPickerOpen(true)}
                  >
                    <MessageSquarePlus size={14} /> Start a conversation
                  </button>
                )}
              </div>
            ) : (
              visibleConversations.map((conversation) => (
                <button
                  key={conversation.id}
                  type="button"
                  role="option"
                  aria-selected={conversation.id === activeId}
                  className={
                    conversation.id === activeId
                      ? 'messenger-row is-active'
                      : 'messenger-row'
                  }
                  onClick={() => selectConversation(conversation)}
                >
                  <Avatar
                    name={conversation.person.name}
                    photo={conversation.person.profileData?.profilePhoto}
                    size="md"
                  />
                  <span className="messenger-row-body">
                    <span className="messenger-row-top">
                      <strong>{conversation.person.name}</strong>
                      {conversation.lastMessage && (
                        <time dateTime={conversation.lastMessage.createdAt}>
                          {timeLabel(conversation.lastMessage.createdAt)}
                        </time>
                      )}
                    </span>
                    <span className="messenger-row-bottom">
                      <small>
                        {conversation.lastMessage
                          ? preview(conversation.lastMessage.body)
                          : 'No messages yet'}
                      </small>
                      {conversation.unreadCount > 0 && (
                        <span
                          className="messenger-unread"
                          aria-label={`${conversation.unreadCount} unread messages`}
                        >
                          {conversation.unreadCount > 9 ? '9+' : conversation.unreadCount}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        <section className="messenger-thread" aria-label="Conversation">
          {activeId && activePerson ? (
            <>
              <header className="messenger-thread-head">
                <button
                  type="button"
                  className="messenger-back"
                  onClick={backToList}
                  aria-label="Back to conversations"
                >
                  <ArrowLeft size={18} />
                </button>
                <Avatar
                  name={activePerson.name}
                  photo={activePerson.profileData?.profilePhoto}
                  size="md"
                />
                <div className="messenger-thread-person">
                  <strong>{activePerson.name}</strong>
                  <small>
                    {activePerson.headline || activePerson.department || 'University of Dhaka'}
                  </small>
                </div>
                {onOpenPerson && (
                  <div className="messenger-thread-tools">
                    <button
                      type="button"
                      className="messenger-icon-btn"
                      onClick={() => onOpenPerson(activePerson.id)}
                      aria-label={`View ${activePerson.name}'s profile`}
                      title="View profile"
                    >
                      <UserRound size={16} />
                    </button>
                  </div>
                )}
              </header>

              <div className="messenger-messages" ref={scrollRef}>
                {threadLoading && messages.length === 0 ? (
                  <p className="messenger-empty-thread">Loading messages…</p>
                ) : messages.length === 0 ? (
                  <div className="messenger-empty-thread">
                    <span className="messenger-empty-icon">
                      <MessageSquare size={20} />
                    </span>
                    <strong>Say hello to {activePerson.name.split(' ')[0]}</strong>
                    <p>This is the start of your conversation. Messages are private.</p>
                  </div>
                ) : (
                  renderedMessages.map(({ message, mine, showDay, continued }) => (
                    <Fragment key={message.id}>
                      {showDay && (
                        <div className="messenger-day">
                          <span>{dayLabel(message.createdAt)}</span>
                        </div>
                      )}
                      <div
                        className={[
                          'messenger-bubble',
                          mine ? 'is-mine' : '',
                          continued ? 'is-cont' : '',
                        ].filter(Boolean).join(' ')}
                      >
                        <p>{message.body}</p>
                        <time dateTime={message.createdAt}>{clockLabel(message.createdAt)}</time>
                      </div>
                    </Fragment>
                  ))
                )}
              </div>

              <form
                className="messenger-compose"
                onSubmit={(event) => {
                  event.preventDefault()
                  sendMessage()
                }}
              >
                <div className="messenger-compose-box">
                  <textarea
                    ref={composerRef}
                    rows={1}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
                        event.preventDefault()
                        sendMessage()
                      }
                    }}
                    placeholder={`Message ${activePerson.name.split(' ')[0]}…`}
                    aria-label="Message"
                    maxLength={2000}
                  />
                  <button
                    type="submit"
                    className="messenger-send"
                    disabled={!draft.trim() || sending}
                    aria-label="Send message"
                    title="Send message"
                  >
                    <Send size={16} />
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="messenger-placeholder">
              <span className="messenger-placeholder-icon">
                <MessageSquare size={26} />
              </span>
              <strong>Your messages</strong>
              <p>
                Pick a conversation on the left or start a new one with someone on campus.
              </p>
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={() => setPickerOpen(true)}
              >
                <MessageSquarePlus size={14} /> New message
              </button>
            </div>
          )}
        </section>
      </div>

      {pickerOpen && (
        <div
          className="messenger-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePicker()
          }}
        >
          <div
            className="messenger-modal"
            role="dialog"
            aria-modal="true"
            aria-label="New message"
          >
            <header className="messenger-modal-head">
              <div>
                <strong>New message</strong>
                <span>Find someone on campus</span>
              </div>
              <button
                type="button"
                className="messenger-icon-btn"
                onClick={closePicker}
                aria-label="Close new message"
              >
                <X size={17} />
              </button>
            </header>
            <div className="messenger-search messenger-search--modal">
              <Search size={15} />
              <input
                ref={pickerInputRef}
                value={peopleQuery}
                onChange={(event) => setPeopleQuery(event.target.value)}
                placeholder="Search by name, department, or work"
                aria-label="Search people"
              />
            </div>
            <div className="messenger-modal-list">
              {peopleError ? (
                <p className="inline-error" role="alert">{peopleError}</p>
              ) : peopleLoading ? (
                <p className="messenger-picker-empty">Searching people…</p>
              ) : people.length === 0 ? (
                <p className="messenger-picker-empty">No people match this search.</p>
              ) : (
                people.map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    onClick={() => startConversation(person)}
                  >
                    <Avatar
                      name={person.name}
                      photo={person.profileData?.profilePhoto}
                      size="md"
                    />
                    <span>
                      <strong>{person.name}</strong>
                      <small>{person.headline || person.department || person.campus}</small>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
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
