// Post attachments: validate the base64 data URLs a client sends, then write
// them to server/uploads and keep only their public URL on the post row.
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asString, cleanDataUrl } from '../validation.js'

const POST_MEDIA_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'])
const POST_MEDIA_EXTENSIONS = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['image/gif', 'gif'],
  ['video/mp4', 'mp4'], ['video/webm', 'webm'], ['video/quicktime', 'mov'],
])

export const uploadDir = fileURLToPath(new URL('../uploads/', import.meta.url))

// Returns the cleaned list, or null when the input is not acceptable.
export function cleanPostMedia(value) {
  if (!Array.isArray(value)) return value == null ? [] : null
  if (value.length > 4) return null
  const result = []
  let totalLength = 0
  for (const item of value) {
    const file = cleanDataUrl(item?.data, POST_MEDIA_MIMES, 9_000_000)
    if (!file) return null
    totalLength += file.data.length
    if (totalLength > 10_000_000) return null
    result.push({
      type: file.mimeType.startsWith('video/') ? 'video' : 'image',
      mimeType: file.mimeType,
      name: asString(item?.name).trim().slice(0, 120) || 'Post attachment',
      data: file.data,
    })
  }
  return result
}

export async function persistPostMedia(media) {
  if (!media.length) return []
  await mkdir(uploadDir, { recursive: true })
  return Promise.all(media.map(async (item) => {
    const extension = POST_MEDIA_EXTENSIONS.get(item.mimeType)
    const filename = `${randomUUID()}.${extension}`
    await writeFile(join(uploadDir, filename), Buffer.from(item.data.split(',')[1], 'base64'), { flag: 'wx' })
    return { type: item.type, mimeType: item.mimeType, name: item.name, url: `/uploads/${filename}` }
  }))
}
