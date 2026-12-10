import { useEffect, useRef, useState } from 'react'
import { Hash, Paperclip, Plus, Send, Trash2, X } from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import { DOMAIN_OPTIONS } from './shared'

// Matches the server default, then the real value arrives from /api/config.
const DEFAULT_MAX_BYTES = 2_800_000

function megabytes(bytes) {
  return `${Math.round((bytes / 1_000_000) * 10) / 10} MB`
}

// `simple` hides the domain and #tag pickers (used inside groups);
// `audience` is the name shown in "Share with …".
export default function Composer({
  user,
  defaultDomain,
  defaultTag,
  onCreate,
  simple = false,
  audience = 'University of Dhaka',
}) {
  const fileRef = useRef(null)
  const textRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState('')
  const [domain, setDomain] = useState(
    DOMAIN_OPTIONS.some((d) => d.id === defaultDomain) ? defaultDomain : 'academics',
  )
  const [selectedTags, setSelectedTags] = useState([])
  const [tagInput, setTagInput] = useState('')
  const [suggestions, setSuggestions] = useState([])
  const [media, setMedia] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [maxBytes, setMaxBytes] = useState(DEFAULT_MAX_BYTES)

  useEffect(() => {
    let alive = true
    api.config()
      .then((data) => {
        if (alive && Number.isFinite(data.maxUploadBytes)) {
          setMaxBytes(data.maxUploadBytes)
        }
      })
      .catch(() => {
        // Keep the conservative default; the server enforces the same thing.
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (simple || !open) return undefined
    const clean = tagInput.trim().replace(/^#+/, '').toLowerCase()
    let alive = true
    api.searchTags(domain, clean)
      .then((res) => {
        if (alive) setSuggestions(res.tags || [])
      })
      .catch(() => {
        if (alive) setSuggestions([])
      })
    return () => {
      alive = false
    }
  }, [domain, tagInput, simple, open])

  function addTag(slug) {
    const clean = String(slug || '').trim().toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9_-]/g, '')
    if (!clean || selectedTags.includes(clean)) return
    if (selectedTags.length >= 5) {
      setError('You can add up to 5 tags per post.')
      return
    }
    setError('')
    setSelectedTags((prev) => [...prev, clean])
    setTagInput('')
  }

  async function createAndAddTag() {
    const clean = tagInput.trim().toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9_-]/g, '')
    if (clean.length < 2) {
      setError('Tag must be at least 2 characters.')
      return
    }
    try {
      const res = await api.createTag(clean, domain)
      addTag(res.tag?.slug || clean)
    } catch (err) {
      setError(err.message)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || (body.trim().length < 3 && media.length === 0)) return
    setBusy(true)
    setError('')
    try {
      const domainLabel = DOMAIN_OPTIONS.find((d) => d.id === domain)?.label || defaultTag || 'General'
      const legacyTag = selectedTags[0] ? `#${selectedTags[0]}` : domainLabel
      await onCreate(body.trim(), legacyTag, media, domain, selectedTags)
      setBody('')
      setMedia([])
      setSelectedTags([])
      setTagInput('')
      setOpen(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function readFile(file) {
    if (file.type.startsWith('image/')) {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      return { data: canvas.toDataURL('image/jpeg', 0.78), type: 'image', mimeType: 'image/jpeg', name: file.name }
    }
    if (file.size > maxBytes) {
      throw new Error(`Keep each video under ${megabytes(maxBytes)}.`)
    }
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(new Error('Could not read that file.'))
      reader.readAsDataURL(file)
    })
    return { data, type: 'video', mimeType: file.type, name: file.name }
  }

  function close() {
    setOpen(false)
    setError('')
  }

  async function chooseFiles(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length) return
    setError('')
    if (media.length + files.length > 4) {
      setError('Add up to four photos or videos to a post.')
      return
    }
    try {
      for (const file of files) {
        const isImage = file.type.startsWith('image/')
        const isVideo = ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)
        if (!isImage && !isVideo) throw new Error('Attach an image, or an MP4, WebM or MOV video.')
      }
      const attachments = await Promise.all(files.map(readFile))
      // Data URLs are base64, so compare encoded length against the encoded cap.
      const encodedCap = Math.ceil((maxBytes * 4) / 3)
      if ([...media, ...attachments].reduce((total, item) => total + item.data.length, 0) > encodedCap) {
        throw new Error(`These attachments are too large together. Keep the whole post under ${megabytes(maxBytes)}.`)
      }
      setMedia((current) => [...current, ...attachments])
    } catch (err) {
      setError(err.message || 'Could not add that file.')
    }
  }

  const cleanQuery = tagInput.trim().toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9_-]/g, '')
  const availableSuggestions = suggestions.filter((s) => !selectedTags.includes(s.slug))
  const exactMatch = suggestions.some((s) => s.slug === cleanQuery)

  if (!open) {
    return (
      <button
        type="button"
        className="composer composer--collapsed"
        onClick={() => {
          setOpen(true)
          requestAnimationFrame(() => textRef.current?.focus())
        }}
      >
        <span className="composer-plus" aria-hidden="true">
          <Plus size={22} />
        </span>
        <span className="composer-collapsed-text">Share something</span>
      </button>
    )
  }

  return (
    <form className="composer" onSubmit={submit}>
      <div className="composer-head">
        <Avatar name={user.name} photo={user.profileData?.profilePhoto} size="sm" />
        <span>
          Share with <strong>{audience}</strong>
        </span>
        <button type="button" className="composer-close" aria-label="Close" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <textarea
        ref={textRef}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Ask a question, share an opportunity, or type tags below…"
        maxLength={600}
        rows={3}
        aria-label="Write a post"
      />

      {/* #tag selector & autocomplete */}
      {!simple && <div className="composer-tags-box">
        <div className="composer-selected-tags">
          {selectedTags.map((slug) => (
            <span className="composer-tag-chip" key={slug}>
              #{slug}
              <button
                type="button"
                aria-label={`Remove #${slug}`}
                onClick={() => setSelectedTags((prev) => prev.filter((item) => item !== slug))}
              >
                <X size={12} />
              </button>
            </span>
          ))}
          {selectedTags.length < 5 && (
            <div className="composer-tag-input-wrap">
              <Hash size={13} />
              <input
                type="text"
                value={tagInput}
                onChange={(event) => setTagInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && cleanQuery) {
                    event.preventDefault()
                    if (availableSuggestions[0] && availableSuggestions[0].slug === cleanQuery) {
                      addTag(availableSuggestions[0].slug)
                    } else if (cleanQuery.length >= 2) {
                      createAndAddTag()
                    }
                  }
                }}
                placeholder="Type #tag (up to 5)"
                aria-label="Add tags"
              />
            </div>
          )}
        </div>

        <div className="composer-tag-suggestions">
          {availableSuggestions.slice(0, 6).map((item) => (
            <button
              key={item.slug}
              type="button"
              className="composer-suggest-chip"
              onClick={() => addTag(item.slug)}
            >
              {item.label}
            </button>
          ))}
          {cleanQuery.length >= 2 && !exactMatch && !selectedTags.includes(cleanQuery) && (
            <button
              type="button"
              className="composer-suggest-chip is-create"
              onClick={createAndAddTag}
            >
              <Plus size={12} /> Create #{cleanQuery}
            </button>
          )}
        </div>
      </div>}

      <input ref={fileRef} className="composer-file-input" type="file" accept="image/*,video/mp4,video/webm,video/quicktime" multiple onChange={chooseFiles} />
      {media.length > 0 && <div className="composer-attachments">
        {media.map((item, index) => <div className="composer-attachment" key={`${item.name}-${index}`}>
          {item.type === 'video' ? <video src={item.data} muted /> : <img src={item.data} alt={item.name} />}
          <span>{item.name}</span>
          <button type="button" aria-label={`Remove ${item.name}`} onClick={() => setMedia((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={13} /></button>
        </div>)}
      </div>}
      <div className="composer-foot">
        <div className="composer-media-actions">
          <button
            type="button"
            className="composer-attach"
            onClick={() => fileRef.current?.click()}
            aria-label="Attach photo or video"
            title="Attach photo or video"
          >
            <Paperclip size={16} />
          </button>
        </div>
        {!simple && <select
          className="select"
          value={domain}
          onChange={(event) => {
            setDomain(event.target.value)
            setSelectedTags([])
          }}
          aria-label="Post domain"
        >
          {DOMAIN_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>}
        <span className="composer-count">{body.length}/600</span>
        <button
          type="submit"
          className="button button--primary button--sm"
          disabled={busy || (body.trim().length < 3 && media.length === 0)}
        >
          <Send size={14} />
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
