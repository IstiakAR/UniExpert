// Media metadata, upload lifecycle and delivery authorization.
//
// Bytes live in Neon Object Storage; this module owns the matching rows in
// `media_objects`. The browser uploads directly to storage with a presigned
// URL, tells us when it is done, and we verify the stored object with a
// HeadObject call before marking the row ready. Nothing large passes through
// Express.
import { randomUUID } from 'node:crypto'
import { basename, extname } from 'node:path'
import { config } from '../config.js'
import { query } from '../db.js'
import { asString } from '../validation.js'
import * as storage from '../storage/index.js'

export const MEDIA_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const IMAGE_MIMES = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'image/gif': ['gif'],
}
const VIDEO_MIMES = {
  'video/mp4': ['mp4'],
  'video/webm': ['webm'],
  'video/quicktime': ['mov'],
}

export const POST_MEDIA_MIMES = new Set([
  ...Object.keys(IMAGE_MIMES),
  ...Object.keys(VIDEO_MIMES),
])
export const PROFILE_MEDIA_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const ALLOWED_EXTENSIONS = { ...IMAGE_MIMES, ...VIDEO_MIMES }
const MEDIA_CATEGORIES = new Set(['post', 'profile', 'cover'])

export class MediaError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
    this.expose = true
  }
}

export function mediaUrl(id) {
  return `/api/media/${id}`
}

export function parseMediaId(value) {
  return typeof value === 'string' && MEDIA_ID_RE.test(value) ? value.toLowerCase() : null
}

// Accepts either the id or one of the public URL forms and returns the UUID.
export function mediaIdFromReference(value) {
  if (value && typeof value === 'object') {
    const direct = parseMediaId(value.id)
    if (direct) return direct
    return mediaIdFromReference(value.url)
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  const direct = parseMediaId(trimmed)
  if (direct) return direct
  const match = /^\/(?:api\/)?media\/([0-9a-f-]{36})$/i.exec(trimmed)
  return match ? parseMediaId(match[1]) : null
}

function mediaTypeFor(mimeType) {
  return mimeType.startsWith('video/') ? 'video' : 'image'
}

function hasControlChars(value) {
  for (const char of String(value)) {
    const code = char.codePointAt(0)
    if (code < 32 || code === 127) return true
  }
  return false
}

function stripControlChars(value) {
  let result = ''
  for (const char of String(value)) {
    const code = char.codePointAt(0)
    if (code >= 32 && code !== 127) result += char
  }
  return result
}

function sanitizeName(value) {
  const raw = stripControlChars(basename(asString(value).replace(/\\/g, '/'))).trim()
  return raw.slice(0, 120)
}

function allowedMimesFor(category) {
  return category === 'post' ? POST_MEDIA_MIMES : PROFILE_MEDIA_MIMES
}

function maxFilesFor(category) {
  return category === 'post' ? config.media.maxAttachments : 1
}

export function maxBytesForCategory(category) {
  return category === 'post' ? config.maxUploadBytes : config.maxProfileBytes
}

// Validates the metadata the browser claims. These checks are repeated at
// completion against the stored object's real size and content type.
export function validateFileMeta(file, category) {
  const name = sanitizeName(file?.name)
  const mimeType = asString(file?.mimeType).trim().toLowerCase()
  const size = file?.size

  if (!name) throw new MediaError(400, 'Choose a file to upload.')
  if (!allowedMimesFor(category).has(mimeType)) {
    throw new MediaError(400, 'Unsupported file type. Attach an image or an MP4, WebM or MOV video.')
  }
  const extension = extname(name).slice(1).toLowerCase()
  if (!extension || !ALLOWED_EXTENSIONS[mimeType].includes(extension)) {
    throw new MediaError(400, 'The file extension does not match its type.')
  }
  if (!Number.isInteger(size) || size <= 0) {
    throw new MediaError(400, 'That file is empty or its size is unknown.')
  }
  const maxBytes = maxBytesForCategory(category)
  if (size > maxBytes) {
    const limit = `${Math.round((maxBytes / 1_000_000) * 10) / 10} MB`
    throw new MediaError(413, `Keep each file under ${limit}.`)
  }
  return { name, mimeType, size, extension }
}

export function shapeMedia(row) {
  const name = row.original_name || 'Attachment'
  const mimeType = row.mime_type
  const size = Number(row.byte_size)
  return {
    id: row.id,
    url: mediaUrl(row.id),
    name,
    mimeType,
    size,
    byteSize: size,
    type: mediaTypeFor(mimeType),
    category: row.category,
    createdAt: row.created_at,
  }
}

async function userUsage(userId) {
  const { rows } = await query(
    `SELECT
       COALESCE(SUM(byte_size) FILTER (WHERE status = 'ready'), 0)::bigint AS ready_bytes,
       COALESCE(SUM(byte_size) FILTER (WHERE status = 'pending'), 0)::bigint AS pending_bytes,
       COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count
     FROM media_objects
     WHERE user_id = $1 AND deleted_at IS NULL`,
    [userId],
  )
  const row = rows[0] || {}
  return {
    readyBytes: Number(row.ready_bytes || 0),
    pendingBytes: Number(row.pending_bytes || 0),
    pendingCount: Number(row.pending_count || 0),
  }
}

// Step 1 of the upload flow: authenticate + validate metadata, reserve a media
// row per file and hand back presigned upload details. Single files get a
// presigned PUT immediately; larger files use Uppy + /api/uploads/sign.
export async function authorizeUploads(user, body) {
  if (!storage.mediaStorageConfigured()) {
    throw new MediaError(503, 'File storage is not configured on this server.')
  }
  const category = asString(body?.category).trim() || 'post'
  if (!MEDIA_CATEGORIES.has(category)) {
    throw new MediaError(400, 'Choose a valid upload category.')
  }
  const files = body?.files
  if (!Array.isArray(files) || files.length === 0) {
    throw new MediaError(400, 'Choose at least one file to upload.')
  }
  if (files.length > maxFilesFor(category)) {
    throw new MediaError(
      400,
      category === 'post'
        ? `Add up to ${config.media.maxAttachments} files to a post.`
        : 'Choose a single image.',
    )
  }

  const cleaned = files.map((file) => validateFileMeta(file, category))
  const totalBytes = cleaned.reduce((sum, file) => sum + file.size, 0)
  if (category === 'post' && totalBytes > config.maxUploadBytes) {
    const limit = `${Math.round((config.maxUploadBytes / 1_000_000) * 10) / 10} MB`
    throw new MediaError(413, `These attachments are too large together. Keep the whole post under ${limit}.`)
  }

  const usage = await userUsage(user.id)
  if (usage.pendingCount + cleaned.length > config.media.maxPendingUploads) {
    throw new MediaError(
      429,
      'You have too many unfinished uploads. Finish or cancel them, then try again.',
    )
  }
  if (usage.readyBytes + usage.pendingBytes + totalBytes > config.media.userQuotaBytes) {
    throw new MediaError(413, 'You have reached your storage quota. Remove some attachments and try again.')
  }

  const uploads = []
  for (const file of cleaned) {
    // The UUID is both the public media id and the randomized storage key;
    // the user-supplied filename never reaches object storage.
    const id = randomUUID()
    const objectKey = `${category}/${id}.${file.extension}`
    const { rows } = await query(
      `INSERT INTO media_objects
         (id, user_id, object_key, original_name, mime_type, byte_size, category, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
       RETURNING id, original_name, mime_type, byte_size, category, created_at`,
      [id, user.id, objectKey, file.name, file.mimeType, file.size, category],
    )
    const row = rows[0]
    const multipart = file.size > config.media.multipartThresholdBytes
    const descriptor = {
      ...shapeMedia(row),
      objectKey,
      mode: multipart ? 'multipart' : 'single',
      completeUrl: `/api/uploads/${id}/complete`,
      abortUrl: `/api/uploads/${id}/abort`,
    }
    if (multipart) {
      descriptor.multipart = {
        chunkSize: config.media.multipartChunkBytes,
        concurrency: config.media.uploadConcurrency,
      }
    } else {
      const presigned = await storage.presignPut({
        key: objectKey,
        mimeType: file.mimeType,
      })
      descriptor.upload = {
        method: 'PUT',
        url: presigned.url,
        headers: presigned.headers,
      }
    }
    uploads.push(descriptor)
  }

  return { uploads, signUrl: '/api/uploads/sign' }
}

// Step 2: Uppy's signRequest target. Only signs operations for a pending
// upload owned by the signed-in user, and only for that row's fixed key.
export async function signUploadRequest(user, body) {
  if (!storage.mediaStorageConfigured()) {
    throw new MediaError(503, 'File storage is not configured on this server.')
  }
  const method = asString(body?.method).trim().toUpperCase()
  const key = asString(body?.key).trim()
  if (!key || key.length > 300) throw new MediaError(400, 'A valid object key is required.')
  if (!['PUT', 'POST', 'GET', 'DELETE'].includes(method)) {
    throw new MediaError(400, 'Unsupported upload operation.')
  }

  const { rows } = await query(
    `SELECT id, user_id, object_key, mime_type, category, status, deleted_at
     FROM media_objects WHERE object_key = $1`,
    [key],
  )
  const row = rows[0]
  // Unknown keys and other users' keys look the same to the caller.
  if (!row || row.deleted_at) throw new MediaError(404, 'That upload could not be found.')
  if (Number(row.user_id) !== Number(user.id)) {
    throw new MediaError(404, 'That upload could not be found.')
  }
  if (row.status !== 'pending') {
    throw new MediaError(409, 'This upload is no longer accepting data.')
  }

  const contentType = asString(body?.contentType).trim().toLowerCase()
  if (contentType && contentType !== row.mime_type) {
    throw new MediaError(400, 'The file type does not match the authorized upload.')
  }

  const uploadId = asString(body?.uploadId).trim()
  if (uploadId && (uploadId.length > 1024 || hasControlChars(uploadId))) {
    throw new MediaError(400, 'That multipart upload id is invalid.')
  }

  if (method === 'PUT' && !uploadId) {
    if (body?.partNumber != null) {
      throw new MediaError(400, 'A multipart upload id is required for part uploads.')
    }
    const presigned = await storage.presignPut({ key: row.object_key, mimeType: row.mime_type })
    return { url: presigned.url, headers: presigned.headers }
  }

  if (method === 'POST' && !uploadId) {
    return {
      url: await storage.presignMultipartCreate({ key: row.object_key, mimeType: row.mime_type }),
    }
  }

  if (!uploadId) {
    throw new MediaError(400, 'This operation requires a multipart upload id.')
  }

  if (method === 'PUT') {
    const partNumber = Number(body?.partNumber)
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
      throw new MediaError(400, 'That part number is invalid.')
    }
    await query(
      `UPDATE media_objects
       SET multipart_upload_id = $2, updated_at = now()
       WHERE id = $1 AND status = 'pending'`,
      [row.id, uploadId],
    )
    return {
      url: await storage.presignUploadPart({
        key: row.object_key,
        uploadId,
        partNumber,
      }),
    }
  }

  if (method === 'GET') {
    const marker = body?.partNumberMarker == null ? undefined : Number(body.partNumberMarker)
    if (marker !== undefined && (!Number.isInteger(marker) || marker < 0)) {
      throw new MediaError(400, 'That part marker is invalid.')
    }
    return {
      url: await storage.presignListParts({
        key: row.object_key,
        uploadId,
        partNumberMarker: marker,
      }),
    }
  }

  if (method === 'POST') {
    await query(
      `UPDATE media_objects
       SET multipart_upload_id = $2, updated_at = now()
       WHERE id = $1 AND status = 'pending'`,
      [row.id, uploadId],
    )
    return {
      url: await storage.presignCompleteMultipart({ key: row.object_key, uploadId }),
    }
  }

  // DELETE: abort an in-progress multipart upload.
  return {
    url: await storage.presignAbortMultipart({ key: row.object_key, uploadId }),
  }
}

// Step 3: the browser says "upload finished". Verify the object really exists
// with the authorized size/type, then mark the row ready. Idempotent so a
// retried request after a dropped response succeeds.
export async function completeUpload(user, rawId) {
  if (!storage.mediaStorageConfigured()) {
    throw new MediaError(503, 'File storage is not configured on this server.')
  }
  const id = parseMediaId(rawId)
  if (!id) throw new MediaError(400, 'That upload id is invalid.')

  const load = async () => {
    const { rows } = await query(
      `SELECT id, user_id, object_key, original_name, mime_type, byte_size,
              category, status, deleted_at, created_at
       FROM media_objects WHERE id = $1`,
      [id],
    )
    return rows[0] || null
  }

  const row = await load()
  if (!row || Number(row.user_id) !== Number(user.id)) {
    throw new MediaError(404, 'That upload could not be found.')
  }
  if (row.status === 'ready' && !row.deleted_at) {
    return { media: shapeMedia(row) }
  }
  if (row.status !== 'pending' || row.deleted_at) {
    throw new MediaError(404, 'That upload could not be found.')
  }

  const head = await storage.headObject(row.object_key)
  if (!head) {
    throw new MediaError(404, 'The uploaded file was not found in storage. Upload it again.')
  }

  const maxBytes = maxBytesForCategory(row.category)
  const expectedBytes = Number(row.byte_size)
  const storedType = (head.contentType || '').split(';')[0].trim().toLowerCase()
  if (
    head.contentLength !== expectedBytes ||
    head.contentLength <= 0 ||
    head.contentLength > maxBytes ||
    (storedType && storedType !== row.mime_type)
  ) {
    // Never keep an object that failed verification.
    await storage.deleteObject(row.object_key).catch(() => {})
    await query(
      `UPDATE media_objects
       SET status = 'failed', deleted_at = now(), updated_at = now()
       WHERE id = $1 AND status = 'pending'`,
      [id],
    )
    throw new MediaError(400, 'The uploaded file does not match the authorized file.')
  }

  const { rows: updated } = await query(
    `UPDATE media_objects
     SET status = 'ready', byte_size = $2, multipart_upload_id = NULL, updated_at = now()
     WHERE id = $1 AND status = 'pending' AND deleted_at IS NULL
     RETURNING id, original_name, mime_type, byte_size, category, created_at`,
    [id, head.contentLength],
  )
  if (updated[0]) return { media: shapeMedia(updated[0]) }

  // Concurrent completion won the race.
  const current = await load()
  if (current && current.status === 'ready' && !current.deleted_at) {
    return { media: shapeMedia(current) }
  }
  throw new MediaError(409, 'That upload could not be completed.')
}

// True when a media row is referenced by a live post or a user's profile.
async function isMediaInUse(row) {
  if (row.category === 'post') {
    return Boolean(await findPostUsingMedia(row.id))
  }
  const { rows } = await query(
    `SELECT 1 FROM users
     WHERE profile_photo_id = $1 OR cover_photo_id = $1
     LIMIT 1`,
    [row.id],
  )
  return Boolean(rows[0])
}

export async function abortUpload(user, rawId) {
  if (!storage.mediaStorageConfigured()) {
    throw new MediaError(503, 'File storage is not configured on this server.')
  }
  const id = parseMediaId(rawId)
  if (!id) throw new MediaError(400, 'That upload id is invalid.')
  const { rows } = await query(
    `SELECT id, user_id, object_key, category, status, multipart_upload_id, deleted_at
     FROM media_objects WHERE id = $1`,
    [id],
  )
  const row = rows[0]
  if (!row || !row.user_id || Number(row.user_id) !== Number(user.id) || row.deleted_at) {
    throw new MediaError(404, 'That upload could not be found.')
  }
  if (row.status === 'ready') {
    // Cancelling a finished upload (for example removing a composer preview)
    // only discards it when nothing references it yet.
    if (await isMediaInUse(row)) {
      throw new MediaError(409, 'That upload is already in use.')
    }
    await storage.deleteObject(row.object_key).catch(() => {})
    await query(
      `UPDATE media_objects
       SET deleted_at = now(), updated_at = now()
       WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    )
    return { ok: true, deleted: true }
  }
  if (row.multipart_upload_id) {
    await storage
      .abortMultipartUpload({ key: row.object_key, uploadId: row.multipart_upload_id })
      .catch(() => {})
  }
  await storage.deleteObject(row.object_key).catch(() => {})
  await query(
    `UPDATE media_objects
     SET status = 'failed', multipart_upload_id = NULL, deleted_at = now(), updated_at = now()
     WHERE id = $1 AND status = 'pending'`,
    [id],
  )
  return { ok: true }
}

// Checks that a media id can be attached to a profile/cover slot. The upload
// must be ready, belong to the user and have the matching category.
export async function requireOwnedReadyMedia(userId, rawId, category) {
  const id = parseMediaId(rawId)
  if (!id) return null
  const { rows } = await query(
    `SELECT id, original_name, mime_type, byte_size, category, created_at
     FROM media_objects
     WHERE id = $1 AND user_id = $2 AND category = $3
       AND status = 'ready' AND deleted_at IS NULL`,
    [id, userId, category],
  )
  return rows[0] || null
}

async function findPostUsingMedia(id) {
  const urls = JSON.stringify([{ url: mediaUrl(id) }])
  const legacy = JSON.stringify([{ url: `/media/${id}` }])
  const { rows } = await query(
    `SELECT p.id, p.group_id, p.author_id
     FROM posts p
     WHERE p.deleted_at IS NULL
       AND (p.media @> $1::jsonb OR p.media @> $2::jsonb)
     ORDER BY p.id DESC
     LIMIT 1`,
    [urls, legacy],
  )
  return rows[0] || null
}

async function canViewMedia(row, viewer) {
  if (row.deleted_at || row.status !== 'ready') return { ok: false, status: 404 }
  if (!viewer) return { ok: false, status: 401 }

  if (row.category === 'profile' || row.category === 'cover') {
    return { ok: true, publicKind: true }
  }

  // Post attachment: visibility follows the post that references it.
  const post = await findPostUsingMedia(row.id)
  if (!post) {
    // Unattached uploads are visible only to their owner (upload preview).
    if (Number(row.user_id) === Number(viewer.id)) {
      return { ok: true, publicKind: false }
    }
    return { ok: false, status: 404 }
  }
  if (post.group_id) {
    const { rows } = await query(
      `SELECT 1 FROM group_members
       WHERE group_id = $1 AND user_id = $2 AND status = 'active' LIMIT 1`,
      [post.group_id, viewer.id],
    )
    if (!rows[0]) return { ok: false, status: 404 }
    return { ok: true, publicKind: false }
  }
  // Campus post: any signed-in member.
  return { ok: true, publicKind: true }
}

// Resolves GET /api/media/:id. Returns { bytes } for legacy rows still stored
// in Postgres, or { location, cacheControl } for a redirect to object storage.
export async function resolveMediaDelivery(id, viewer) {
  if (!parseMediaId(id)) return { status: 404 }
  const { rows } = await query(
    `SELECT id, user_id, object_key, original_name, mime_type, byte_size,
            category, status, deleted_at, data
     FROM media_objects WHERE id = $1`,
    [id],
  )
  const row = rows[0]
  if (!row) return { status: 404 }

  const access = await canViewMedia(row, viewer)
  if (!access.ok) return { status: access.status }

  if (!row.object_key) {
    // Legacy BYTEA row (not yet migrated). Served exactly as before.
    if (!row.data) return { status: 404 }
    return {
      bytes: {
        data: row.data,
        mimeType: row.mime_type,
        byteSize: Number(row.byte_size),
      },
      cacheControl: 'public, max-age=31536000, immutable',
    }
  }

  if (!storage.mediaStorageConfigured()) return { status: 503 }

  const ttl = config.media.downloadUrlTtlSeconds
  if (config.media.bucketAccess === 'public_read' && access.publicKind) {
    // Public profile/campus attachments can be cached forever and skip signing.
    return {
      location: storage.publicObjectUrl(row.object_key),
      cacheControl: 'public, max-age=31536000, immutable',
    }
  }

  return {
    location: await storage.presignGet({
      key: row.object_key,
      mimeType: row.mime_type,
      expiresIn: ttl,
    }),
    // The signed URL outlives the redirect cache; never cache a redirect for
    // longer than the URL can be used.
    cacheControl: `private, max-age=${Math.max(0, Math.min(60, ttl - 10))}`,
  }
}

// Marks pending uploads that were never completed as failed/deleted. Used by
// the cleanup script and exposed for tests. Does not touch ready media.
export async function expireStalePendingUploads({ olderThanMs, dryRun = false, limit = 200 }) {
  const cutoff = new Date(Date.now() - olderThanMs)
  const { rows } = await query(
    `SELECT id, object_key, multipart_upload_id, user_id, category, created_at
     FROM media_objects
     WHERE status = 'pending' AND created_at < $1
     ORDER BY created_at ASC
     LIMIT $2`,
    [cutoff, Math.min(1000, Math.max(1, limit))],
  )
  const results = { candidates: rows.length, aborted: 0, deletedObjects: 0, marked: 0, failures: [], dryRun }
  for (const row of rows) {
    if (dryRun) continue
    try {
      if (row.multipart_upload_id) {
        await storage.abortMultipartUpload({ key: row.object_key, uploadId: row.multipart_upload_id })
        results.aborted += 1
      }
      // A single PUT may have completed without the browser calling /complete.
      const head = await storage.headObject(row.object_key).catch(() => null)
      if (head) {
        await storage.deleteObject(row.object_key)
        results.deletedObjects += 1
      }
      await query(
        `UPDATE media_objects
         SET status = 'failed', multipart_upload_id = NULL, deleted_at = now(), updated_at = now()
         WHERE id = $1 AND status = 'pending'`,
        [row.id],
      )
      results.marked += 1
    } catch (error) {
      results.failures.push({ id: row.id, error: error.message })
    }
  }
  return results
}

// Ready post attachments that never ended up on a live post (for example the
// user uploaded a file and abandoned the composer). Only call after a grace
// period so in-progress posts are not disturbed.
export async function findOrphanedMedia({ olderThanMs, category = null, limit = 200 }) {
  const cutoff = new Date(Date.now() - olderThanMs)
  const params = [cutoff]
  let categoryFilter = ''
  if (category) {
    params.push(category)
    categoryFilter = `AND m.category = $${params.length}`
  }
  params.push(Math.min(1000, Math.max(1, limit)))
  const { rows } = await query(
    `SELECT m.id, m.user_id, m.object_key, m.mime_type, m.byte_size, m.category, m.created_at
     FROM media_objects m
     WHERE m.status = 'ready' AND m.deleted_at IS NULL
       AND m.created_at < $1
       ${categoryFilter}
       AND NOT EXISTS (
         SELECT 1 FROM posts p
         WHERE p.deleted_at IS NULL AND p.media @> jsonb_build_array(jsonb_build_object('url', '/api/media/' || m.id))
       )
       AND NOT EXISTS (
         SELECT 1 FROM users u
         WHERE u.profile_photo_id = m.id OR u.cover_photo_id = m.id
       )
     ORDER BY m.created_at ASC
     LIMIT $${params.length}`,
    params,
  )
  return rows
}
