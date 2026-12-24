import { useEffect, useRef, useState } from 'react'
import { Hash, Paperclip, Plus, Send, Trash2, X } from 'lucide-react'
import { api } from '../../lib/api'
import { uploadFiles } from '../../lib/upload'
import Avatar from './Avatar'
import { DOMAIN_OPTIONS } from './shared'

// Matches the server defaults, then the real value arrives from /api/config.
const DEFAULT_MAX_BYTES = 50_000_000
const DEFAULT_MAX_ATTACHMENTS = 4
const ALLOWED_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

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
  const [uploading, setUploading] = useState(false)
  const [uploadPercent, setUploadPercent] = useState(0)
  const [error, setError] = useState('')
  const [maxBytes, setMaxBytes] = useState(DEFAULT_MAX_BYTES)
  const [maxAttachments, setMaxAttachments] = useState(DEFAULT_MAX_ATTACHMENTS)
  const uploadAbortRef = useRef(null)

  useEffect(() => {
    let alive = true
    api.config()
      .then((data) => {
        if (!alive) return
        if (Number.isFinite(data.maxUploadBytes)) setMaxBytes(data.maxUploadBytes)
        if (Number.isInteger(data.media?.maxAttachments)) {
          setMaxAttachments(data.media.maxAttachments)
        }
      })
      .catch(() => {
        // Keep the conservative default; the server enforces the same thing.
      })
    return () => {
      alive = false
      uploadAbortRef.current?.abort()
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
    if (busy || uploading || (body.trim().length < 3 && media.length === 0)) return
    setBusy(true)
    setError('')
    try {
      const domainLabel = DOMAIN_OPTIONS.find((d) => d.id === domain)?.label || defaultTag || 'General'
      const legacyTag = selectedTags[0] ? `#${selectedTags[0]}` : domainLabel
      await onCreate(
        body.trim(),
        legacyTag,
        media.map((item) => item.id),
        domain,
        selectedTags,
      )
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

  function close() {
    uploadAbortRef.current?.abort()
    setOpen(false)
    setError('')
  }

  function cancelUpload() {
    uploadAbortRef.current?.abort()
  }

  async function removeAttachment(item) {
    setMedia((current) => current.filter((entry) => entry.id !== item.id))
    try {
      await api.abortUpload(item.id)
    } catch {
      // Already attached or cleaned up by the server; the cleanup job handles
      // anything that is left over.
    }
  }

  // Files go straight from the browser to object storage. We only keep the
  // returned media references, never the file bytes or base64.
  async function chooseFiles(event) {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length) return
    setError('')
    if (media.length + files.length > maxAttachments) {
      setError(`Add up to ${maxAttachments} photos or videos to a post.`)
      return
    }
    for (const file of files) {
      const allowed =
        ALLOWED_IMAGE_TYPES.includes(file.type) || ALLOWED_VIDEO_TYPES.includes(file.type)
      if (!allowed) {
        setError('Attach an image, or an MP4, WebM or MOV video.')
        return
      }
      if (file.size > maxBytes) {
        setError(`Keep each file under ${megabytes(maxBytes)}.`)
        return
      }
    }
    const totalSize = [...media, ...files].reduce(
      (total, item) => total + ('size' in item ? item.size : item.data?.size || 0),
      0,
    )
    if (totalSize > maxBytes) {
      setError(`These attachments are too large together. Keep the whole post under ${megabytes(maxBytes)}.`)
      return
    }

    const controller = new AbortController()
    uploadAbortRef.current = controller
    setUploading(true)
    setUploadPercent(0)
    try {
      const uploaded = await uploadFiles(files, {
        category: 'post',
        signal: controller.signal,
        onProgress: ({ percent }) => setUploadPercent(percent),
      })
      setMedia((current) => [...current, ...uploaded])
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err.message || 'Could not upload that file.')
      }
    } finally {
      if (uploadAbortRef.current === controller) uploadAbortRef.current = null
      setUploading(false)
      setUploadPercent(0)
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
      {uploading && <div className="composer-uploading" role="status">
        <span>Uploading… {uploadPercent}%</span>
        <button type="button" className="composer-cancel" onClick={cancelUpload}>Cancel</button>
      </div>}
      {media.length > 0 && <div className="composer-attachments">
        {media.map((item) => <div className="composer-attachment" key={item.id}>
          {item.type === 'video' ? <video src={item.url} muted /> : <img src={item.url} alt={item.name} />}
          <span>{item.name}</span>
          <button type="button" aria-label={`Remove ${item.name}`} onClick={() => removeAttachment(item)}><Trash2 size={13} /></button>
        </div>)}
      </div>}
      <div className="composer-foot">
        <div className="composer-media-actions">
          <button
            type="button"
            className="composer-attach"
            onClick={() => fileRef.current?.click()}
            disabled={uploading || media.length >= maxAttachments}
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
          disabled={busy || uploading || (body.trim().length < 3 && media.length === 0)}
        >
          <Send size={14} />
          {busy ? 'Posting…' : uploading ? 'Uploading…' : 'Post'}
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
