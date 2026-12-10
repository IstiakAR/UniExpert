// Post attachments: validate the base64 data URLs a client sends, then store
// the bytes in Postgres and keep only a small public URL on the post row.
//
// Postgres is the object store on purpose. A serverless host (Vercel) has an
// ephemeral, read-only filesystem, so writing to server/uploads worked locally
// and silently lost every file in production. Bytes in `media_objects` survive
// both, and `/media/<uuid>` serves them with an immutable cache header.
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { config } from '../config.js'
import { query } from '../db.js'
import { asString, cleanDataUrl } from '../validation.js'

const POST_MEDIA_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'])
const POST_MEDIA_EXTENSIONS = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['image/gif', 'gif'],
  ['video/mp4', 'mp4'], ['video/webm', 'webm'], ['video/quicktime', 'mov'],
])

export { POST_MEDIA_EXTENSIONS }

// Only legacy attachments live here. A serverless host has no writable disk,
// so nothing new is ever written to it.
export const uploadDir = fileURLToPath(new URL('../uploads/', import.meta.url))

// Base64 inflates by 4/3, so express.json's byte limit is the real ceiling on
// what a host will accept. Keep the decoded total comfortably inside it.
export const maxUploadBytes = config.maxUploadBytes

const base64Length = (bytes) => Math.ceil((bytes * 4) / 3) + 64

// Returns the cleaned list, or null when the input is not acceptable.
export function cleanPostMedia(value) {
  if (!Array.isArray(value)) return value == null ? [] : null
  if (value.length > 4) return null

  const result = []
  let totalBytes = 0
  for (const item of value) {
    const file = cleanDataUrl(
      item?.data,
      POST_MEDIA_MIMES,
      base64Length(maxUploadBytes),
    )
    if (!file) return null

    const payload = file.data.split(',')[1]
    const byteSize = Math.floor((payload.length * 3) / 4)
    totalBytes += byteSize
    if (totalBytes > maxUploadBytes) return null

    result.push({
      type: file.mimeType.startsWith('video/') ? 'video' : 'image',
      mimeType: file.mimeType,
      name: asString(item?.name).trim().slice(0, 120) || 'Post attachment',
      byteSize,
      payload,
    })
  }
  return result
}

export async function persistPostMedia(media) {
  if (!media.length) return []

  const stored = []
  for (const item of media) {
    const id = randomUUID()
    const data = Buffer.from(item.payload, 'base64')
    await query(
      `INSERT INTO media_objects (id, mime_type, byte_size, data)
       VALUES ($1, $2, $3, $4)`,
      [id, item.mimeType, data.byteLength, data],
    )
    stored.push({
      type: item.type,
      mimeType: item.mimeType,
      name: item.name,
      url: `/api/media/${id}`,
    })
  }
  return stored
}

// Used by GET /media/:id. Kept here so the route stays a thin HTTP wrapper.
export async function readMediaObject(id) {
  const { rows } = await query(
    'SELECT mime_type, byte_size, data FROM media_objects WHERE id = $1',
    [id],
  )
  const row = rows[0]
  if (!row) return null
  return { mimeType: row.mime_type, byteSize: row.byte_size, data: row.data }
}
