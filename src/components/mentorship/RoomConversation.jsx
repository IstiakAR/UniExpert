import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Send, X } from 'lucide-react'
import { api } from '../../lib/api'

const attachmentTypes = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/webm', 'video/quicktime',
]
const timeLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Could not read this attachment.'))
    reader.readAsDataURL(file)
  })
}

function MessageAttachment({ id, connectionId, message }) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const { name, type } = message.attachment
  useEffect(() => {
    let active = true
    let objectUrl
    api.mentorshipAttachment(id, connectionId, message.id).then((file) => {
      if (!active) return
      objectUrl = URL.createObjectURL(file)
      setUrl(objectUrl)
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [id, connectionId, message.id])

  if (failed) return <p className="session-note">Could not open {name}.</p>
  if (!url) return <p className="session-note">Loading {name}…</p>
  if (type.startsWith('video/')) return <video src={url} controls playsInline preload="metadata" aria-label={name} />
  return <img src={url} alt={name} />
}

export default function RoomConversation({ id, access, state, userId, enabled, onSent }) {
  const [draft, setDraft] = useState('')
  const [attachment, setAttachment] = useState(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const logRef = useRef(null)
  const fileInput = useRef(null)
  const followChat = useRef(true)
  const messages = state?.messages || []
  const latestMessage = messages.at(-1)?.id
  const { connectionId, attachmentLimit } = access
  const canSend = enabled && state && !sending && (draft.trim() || attachment)
  const sizeLimit = Math.floor(attachmentLimit / 1024 / 1024 * 10) / 10

  useEffect(() => {
    const log = logRef.current
    if (latestMessage && log && followChat.current) log.scrollTop = log.scrollHeight
  }, [latestMessage])

  function selectFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!attachmentTypes.includes(file.type) || file.size > attachmentLimit || !file.size) {
      setError(`Choose a supported photo or video up to ${sizeLimit} MB.`)
      return
    }
    setAttachment(file)
    setError('')
  }

  async function send(event) {
    event.preventDefault()
    if (!canSend) return
    setSending(true)
    setError('')
    try {
      const file = attachment ? { name: attachment.name, data: await readFile(attachment) } : undefined
      await api.sendMentorshipMessage(id, connectionId, draft.trim(), file)
      setDraft('')
      setAttachment(null)
      followChat.current = true
      onSent()
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="room-conversation" aria-label="Room conversation">
      <div ref={logRef} className="room-chat-log" role="log" aria-label="Messages"
        onScroll={({ currentTarget: log }) => { followChat.current = log.scrollHeight - log.scrollTop - log.clientHeight < 30 }}>
        {messages.length ? messages.map((message) => {
          const own = userId === message.senderId
          return (
            <article key={message.id} className={`room-message${own ? ' room-message--own' : ''}`}>
              <div className="room-message-meta">
                <strong>{own ? 'You' : message.senderName}</strong>
                <time dateTime={message.createdAt}>{timeLabel.format(new Date(message.createdAt))}</time>
              </div>
              <div className="room-message-bubble">
                {message.attachment && <MessageAttachment id={id} connectionId={connectionId} message={message} />}
                {message.body && <p>{message.body}</p>}
              </div>
            </article>
          )
        }) : <p className="room-chat-empty">{state ? 'No messages yet.' : 'Connecting to the conversation…'}</p>}
      </div>
      <form className="room-composer" onSubmit={send}>
        {attachment && (
          <div className="room-attachment-draft">
            <span>{attachment.name}</span>
            <button type="button" className="button button--ghost button--sm" onClick={() => setAttachment(null)}
              disabled={sending} aria-label="Remove attachment"><X size={15} /></button>
          </div>
        )}
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="room-composer-row">
          <input type="file" ref={fileInput} accept={attachmentTypes.join(',')} onChange={selectFile} hidden />
          <button type="button" className="button button--ghost room-icon-button" onClick={() => fileInput.current?.click()}
            disabled={!enabled || sending} aria-label="Attach photo or video" title={`Photo or video up to ${sizeLimit} MB`}>
            <ImagePlus size={20} />
          </button>
          <textarea aria-label="Chat message" placeholder="Write a message…" rows={1} value={draft} maxLength={2000}
            disabled={!enabled || sending} onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.currentTarget.form.requestSubmit()
            }} />
          <button type="submit" className="button button--primary room-icon-button" disabled={!canSend} aria-label="Send message">
            <Send size={18} />
          </button>
        </div>
      </form>
    </section>
  )
}
