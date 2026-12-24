// Post attachments: posts reference uploaded media by UUID. The bytes live in
// Neon Object Storage (or, for old rows, in `media_objects.data`); the post
// JSON keeps the same small shape it always had:
//   [{ type, mimeType, name, url: '/api/media/<uuid>' }]
import { fileURLToPath } from 'node:url'
import { config } from '../config.js'
import { query } from '../db.js'
import {
  POST_MEDIA_MIMES,
  mediaIdFromReference,
  parseMediaId,
} from '../media/service.js'

export { POST_MEDIA_MIMES }

export const POST_MEDIA_EXTENSIONS = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
])

// Only legacy attachments live here. A serverless host has no writable disk,
// so nothing new is ever written to it.
export const uploadDir = fileURLToPath(new URL('../uploads/', import.meta.url))

export const maxUploadBytes = config.maxUploadBytes
const MAX_ATTACHMENTS = 4

// Accepts uploaded media references (id or /api/media/<uuid> URL). Base64
// payloads are rejected: the browser uploads directly to object storage now.
// Returns the deduplicated list of media ids, or null when input is invalid.
export function cleanPostMedia(value) {
  if (value == null) return []
  if (!Array.isArray(value)) return null
  if (value.length > MAX_ATTACHMENTS) return null

  const ids = []
  const seen = new Set()
  for (const item of value) {
    if (item && typeof item === 'object' && (item.data || item.payload)) return null
    const id = parseMediaId(mediaIdFromReference(item))
    if (!id) return null
    if (!seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }
  return ids
}

// Verifies the referenced uploads belong to the author, are ready, not already
// attached to another post, and fit the per-post size budget. Returns
// `{ media }` with the JSON stored on the post, or `{ error, status }`.
export async function persistPostMedia(mediaIds, userId) {
  if (!mediaIds.length) return { media: [] }

  const { rows } = await query(
    `SELECT id, user_id, original_name, mime_type, byte_size, category, status, deleted_at
     FROM media_objects WHERE id = ANY($1::uuid[])`,
    [mediaIds],
  )
  if (rows.length !== mediaIds.length) {
    return { status: 400, error: 'One of those attachments could not be found. Upload it again.' }
  }
  const byId = new Map(rows.map((row) => [row.id, row]))
  const refs = []
  let totalBytes = 0
  for (const id of mediaIds) {
    const row = byId.get(id)
    if (
      !row ||
      !row.user_id ||
      Number(row.user_id) !== Number(userId) ||
      row.category !== 'post' ||
      row.status !== 'ready' ||
      row.deleted_at
    ) {
      return {
        status: 400,
        error: 'One of those attachments is not available for your post. Upload it again.',
      }
    }
    totalBytes += Number(row.byte_size)
    if (totalBytes > maxUploadBytes) {
      const limit = `${Math.round((maxUploadBytes / 1_000_000) * 10) / 10} MB`
      return {
        status: 413,
        error: `Keep post attachments under ${limit} total.`,
      }
    }
    refs.push({
      type: row.mime_type.startsWith('video/') ? 'video' : 'image',
      mimeType: row.mime_type,
      name: row.original_name || 'Post attachment',
      url: `/api/media/${row.id}`,
    })
  }

  // A media id may only be attached to one live post. Reusing the same file
  // in several posts is what the old inline data model allowed; reject it so
  // deleting one post can never orphan another post's attachment.
  const used = await query(
    `SELECT DISTINCT item->>'url' AS url
     FROM posts p, jsonb_array_elements(COALESCE(p.media, '[]'::jsonb)) AS item
     WHERE p.deleted_at IS NULL AND item->>'url' = ANY($1::text[])`,
    [refs.map((ref) => ref.url)],
  )
  if (used.rows.length > 0) {
    return { status: 409, error: 'One of those attachments is already used in another post.' }
  }

  return { media: refs }
}
