import { useRef, useState } from 'react'
import { Image as ImageIcon, Send, Trash2, Video } from 'lucide-react'
import Avatar from './Avatar'
import { TAGS } from './shared'

export default function Composer({ user, defaultTag, onCreate }) {
  const imageRef = useRef(null)
  const videoRef = useRef(null)
  const [body, setBody] = useState('')
  const [tag, setTag] = useState(defaultTag || 'General')
  const [media, setMedia] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (busy || (body.trim().length < 3 && media.length === 0)) return
    setBusy(true)
    setError('')
    try {
      await onCreate(body.trim(), tag, media)
      setBody('')
      setMedia([])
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
    if (file.size > 6 * 1024 * 1024) throw new Error('Keep each video under 6 MB.')
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(new Error('Could not read that file.'))
      reader.readAsDataURL(file)
    })
    return { data, type: 'video', mimeType: file.type, name: file.name }
  }

  async function chooseFiles(event, type) {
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
        if (type === 'image' && !file.type.startsWith('image/')) throw new Error('Choose an image file.')
        if (type === 'video' && !['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) throw new Error('Choose an MP4, WebM, or MOV video.')
      }
      const attachments = await Promise.all(files.map(readFile))
      if ([...media, ...attachments].reduce((total, item) => total + item.data.length, 0) > 10_000_000) {
        throw new Error('These attachments are too large together. Remove a file or choose smaller ones.')
      }
      setMedia((current) => [...current, ...attachments])
    } catch (err) {
      setError(err.message || 'Could not add that file.')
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
      <input ref={imageRef} className="composer-file-input" type="file" accept="image/*" multiple onChange={(event) => chooseFiles(event, 'image')} />
      <input ref={videoRef} className="composer-file-input" type="file" accept="video/mp4,video/webm,video/quicktime" multiple onChange={(event) => chooseFiles(event, 'video')} />
      {media.length > 0 && <div className="composer-attachments">
        {media.map((item, index) => <div className="composer-attachment" key={`${item.name}-${index}`}>
          {item.type === 'video' ? <video src={item.data} muted /> : <img src={item.data} alt={item.name} />}
          <span>{item.name}</span>
          <button type="button" aria-label={`Remove ${item.name}`} onClick={() => setMedia((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={13} /></button>
        </div>)}
      </div>}
      <div className="composer-foot">
        <div className="composer-media-actions">
          <button type="button" onClick={() => imageRef.current?.click()}><ImageIcon size={14} /> Photo</button>
          <button type="button" onClick={() => videoRef.current?.click()}><Video size={14} /> Video</button>
        </div>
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
          disabled={busy || (body.trim().length < 3 && media.length === 0)}
        >
          <Send size={14} />
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>
      {error && <p className="inline-error">{error}</p>}
    </form>
  )
}
