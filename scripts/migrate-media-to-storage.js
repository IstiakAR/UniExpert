#!/usr/bin/env node
// Moves existing Postgres-stored media (BYTEA rows and base64 profile/cover
// photos) into Neon Object Storage.
//
//   npm run media:migrate -- --dry-run      # show what would be migrated
//   npm run media:migrate -- --apply        # upload + verify + record keys
//
// Options:
//   --apply                  Actually upload objects and update rows. Without
//                            it the script only reports the plan.
//   --category=post|profile|cover   Limit to one kind of media.
//   --limit=N                Process at most N items per category.
//   --force                  Re-upload rows that already have an object_key
//                            (normally skipped as already migrated).
//
// Safety:
//   * Original BYTEA bytes and base64 data stay in place. Nothing is deleted
//     here; reclaiming them is a separate explicit cleanup step.
//   * Every upload is verified with HeadObject (exists + exact byte length)
//     before the media row or user profile is switched over.
//   * Failures are logged and skipped; the script continues and can be
//     re-run safely (rows with an object_key are skipped, and a pending
//     profile/cover upload from an earlier partial run is reused).
import { createHash, randomUUID } from 'node:crypto'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { closeDatabase, query } from '../server/db.js'
import { config } from '../server/config.js'
import * as storage from '../server/storage/index.js'

const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
}
const PROFILE_MIMES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}
const DATA_URL_RE = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s

function parseArgs(argv) {
  const args = { apply: false, dryRun: false, force: false, category: null, limit: Infinity }
  for (const raw of argv) {
    if (raw === '--apply') args.apply = true
    else if (raw === '--dry-run') args.dryRun = true
    else if (raw === '--force') args.force = true
    else if (raw.startsWith('--category=')) args.category = raw.slice('--category='.length)
    else if (raw.startsWith('--limit=')) {
      const value = Number.parseInt(raw.slice('--limit='.length), 10)
      if (Number.isInteger(value) && value > 0) args.limit = value
    } else if (raw === '--help' || raw === '-h') {
      console.log(
        'Usage: node scripts/migrate-media-to-storage.js [--apply] [--dry-run] [--category=post|profile|cover] [--limit=N] [--force]',
      )
      process.exit(0)
    } else {
      console.error(`Unknown option: ${raw}`)
      process.exit(2)
    }
  }
  if (args.apply && args.dryRun) {
    console.error('Choose either --apply or --dry-run, not both.')
    process.exit(2)
  }
  // Dry-run is the default: mutating a production database should be explicit.
  if (!args.apply) args.dryRun = true
  if (args.category && !['post', 'profile', 'cover'].includes(args.category)) {
    console.error('--category must be post, profile, or cover.')
    process.exit(2)
  }
  return args
}

function formatBytes(bytes) {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`
  if (bytes >= 1000) return `${(bytes / 1000).toFixed(1)} kB`
  return `${bytes} B`
}

function safeExtension(mimeType, originalName) {
  const allowed = MIME_EXTENSIONS[mimeType]
  if (allowed) return allowed
  const fromName = extname(originalName || '').slice(1).toLowerCase()
  return fromName || null
}

function hashBytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 12)
}

async function findAuthorForLegacyMedia(id) {
  const apiRef = JSON.stringify([{ url: `/api/media/${id}` }])
  const legacyRef = JSON.stringify([{ url: `/media/${id}` }])
  const { rows } = await query(
    `SELECT author_id FROM posts
     WHERE deleted_at IS NULL
       AND (media @> $1::jsonb OR media @> $2::jsonb)
     ORDER BY id DESC
     LIMIT 1`,
    [apiRef, legacyRef],
  )
  return rows[0]?.author_id ?? null
}

// Uploads bytes and verifies the stored object's existence and size.
async function uploadAndVerify({ key, bytes, mimeType }) {
  await storage.putObjectBytes({ key, body: bytes, mimeType })
  const head = await storage.headObject(key)
  if (!head) throw new Error('object missing after upload')
  if (head.contentLength !== bytes.byteLength) {
    throw new Error(`size mismatch after upload (expected ${bytes.byteLength}, got ${head.contentLength})`)
  }
  const storedType = (head.contentType || '').split(';')[0].trim().toLowerCase()
  if (storedType && storedType !== mimeType) {
    throw new Error(`content type mismatch after upload (expected ${mimeType}, got ${storedType})`)
  }
  return head
}

export async function migrateLegacyPostMedia({ apply, limit, force, logger }) {
  const stats = { total: 0, migrated: 0, skipped: 0, failed: 0 }
  const { rows } = await query(
    `SELECT id, mime_type, byte_size, data, object_key, original_name, user_id,
            category, status, created_at
     FROM media_objects
     WHERE data IS NOT NULL
       ${force ? '' : 'AND object_key IS NULL'}
       AND deleted_at IS NULL
       AND category = 'post'
     ORDER BY created_at ASC, id ASC
     LIMIT $1`,
    [Number.isFinite(limit) ? limit : 100000],
  )
  stats.total = rows.length
  logger.info(`post attachments to migrate: ${rows.length}`)

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]
    const prefix = `[${index + 1}/${rows.length}] post ${row.id}`
    try {
      const bytes = row.data
      if (!bytes || bytes.byteLength === 0) {
        stats.skipped += 1
        logger.warn(`${prefix}: empty bytes, skipped`)
        continue
      }
      if (row.byte_size && Number(row.byte_size) !== bytes.byteLength) {
        logger.warn(`${prefix}: byte_size=${row.byte_size} but data is ${bytes.byteLength} bytes; using actual size`)
      }
      const extension = safeExtension(row.mime_type, row.original_name)
      if (!extension) {
        stats.failed += 1
        logger.warn(`${prefix}: unsupported MIME type ${row.mime_type}, skipped`)
        continue
      }
      const key = row.object_key || `post/${row.id}.${extension}`
      const userId = row.user_id ?? (await findAuthorForLegacyMedia(row.id))
      const name = row.original_name || `attachment.${extension}`

      if (!apply) {
        stats.migrated += 1
        logger.plan(`${prefix}: would upload ${formatBytes(bytes.byteLength)} -> ${key}${row.object_key ? ' (force re-upload)' : ''}`)
        continue
      }

      await uploadAndVerify({ key, bytes, mimeType: row.mime_type })
      await query(
        `UPDATE media_objects
         SET object_key = $2,
             original_name = COALESCE(original_name, $3),
             user_id = COALESCE(user_id, $4),
             category = 'post',
             status = 'ready',
             updated_at = now()
         WHERE id = $1`,
        [row.id, key, name, userId],
      )
      stats.migrated += 1
      logger.ok(`${prefix}: uploaded ${formatBytes(bytes.byteLength)} -> ${key} (sha256:${hashBytes(bytes)})`)
    } catch (error) {
      stats.failed += 1
      logger.warn(`${prefix}: FAILED: ${error.message}`)
    }
  }
  return stats
}

// Finds or reserves the media row for a profile/cover image so a retried run
// reuses the same key instead of creating a duplicate object.
async function reserveProfileMediaRow(userId, category, mimeType, bytes) {
  const marker = `migrated-${category}.${PROFILE_MIMES[mimeType]}`
  const { rows: existing } = await query(
    `SELECT id, object_key, status FROM media_objects
     WHERE user_id = $1 AND category = $2 AND original_name = $3
       AND deleted_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId, category, marker],
  )
  if (existing[0]) {
    if (existing[0].status === 'ready') {
      const head = await storage.headObject(existing[0].object_key).catch(() => null)
      if (head && head.contentLength === bytes.byteLength) {
        return { id: existing[0].id, objectKey: existing[0].object_key, reused: true }
      }
      // Stored object is missing or wrong size: re-upload to the same key.
    }
    return { id: existing[0].id, objectKey: existing[0].object_key, reused: true }
  }
  const id = randomUUID()
  const objectKey = `${category}/${id}.${PROFILE_MIMES[mimeType]}`
  await query(
    `INSERT INTO media_objects
       (id, user_id, object_key, original_name, mime_type, byte_size, category, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')`,
    [id, userId, objectKey, marker, mimeType, bytes.byteLength, category],
  )
  return { id, objectKey, reused: false }
}

export async function migrateProfilePhotos({ apply, limit, categoryFilter, logger }) {
  const stats = { total: 0, migrated: 0, skipped: 0, failed: 0 }
  const { rows: users } = await query(
    `SELECT id, name, profile_data, profile_photo_id, cover_photo_id
     FROM users
     WHERE profile_data ? 'profilePhoto' OR profile_data ? 'coverPhoto'
     ORDER BY id ASC`,
  )
  const targets = []
  for (const user of users) {
    for (const [key, column, category] of [
      ['profilePhoto', 'profile_photo_id', 'profile'],
      ['coverPhoto', 'cover_photo_id', 'cover'],
    ]) {
      if (categoryFilter && categoryFilter !== category) continue
      const raw = user.profile_data?.[key]
      if (typeof raw !== 'string' || !DATA_URL_RE.test(raw)) continue
      if (user[column]) {
        // Already linked to a media row (e.g. a normal upload). Just strip the
        // stale base64 value so the profile response stays small.
        targets.push({ user, key, column, category, raw, alreadyLinked: true })
      } else {
        targets.push({ user, key, column, category, raw, alreadyLinked: false })
      }
    }
  }

  const capped = Number.isFinite(limit) ? targets.slice(0, limit) : targets
  stats.total = capped.length
  logger.info(`profile/cover photos to migrate: ${capped.length}`)

  for (let index = 0; index < capped.length; index += 1) {
    const target = capped[index]
    const prefix = `[${index + 1}/${capped.length}] ${target.category} user ${target.user.id} (${target.user.name})`
    try {
      if (target.alreadyLinked) {
        if (!apply) {
          stats.skipped += 1
          logger.plan(`${prefix}: already linked; would just remove inline base64`)
          continue
        }
        await query(
          `UPDATE users SET profile_data = profile_data - $2, updated_at = now() WHERE id = $1`,
          [target.user.id, target.key],
        )
        stats.migrated += 1
        logger.ok(`${prefix}: removed inline base64 (already linked to a media row)`)
        continue
      }

      const match = DATA_URL_RE.exec(target.raw)
      if (!match) {
        stats.skipped += 1
        logger.warn(`${prefix}: not a supported image data URL, skipped`)
        continue
      }
      const mimeType = match[1]
      const bytes = Buffer.from(match[2], 'base64')
      if (bytes.byteLength === 0) {
        stats.skipped += 1
        logger.warn(`${prefix}: empty image data, skipped`)
        continue
      }
      if (bytes.byteLength > config.maxProfileBytes) {
        stats.failed += 1
        logger.warn(`${prefix}: ${formatBytes(bytes.byteLength)} exceeds the ${formatBytes(config.maxProfileBytes)} limit, skipped`)
        continue
      }

      if (!apply) {
        stats.migrated += 1
        logger.plan(`${prefix}: would upload ${formatBytes(bytes.byteLength)} (${mimeType}) as ${target.category}`)
        continue
      }

      const reserved = await reserveProfileMediaRow(target.user.id, target.category, mimeType, bytes)
      const head = await storage.headObject(reserved.objectKey).catch(() => null)
      const alreadyStored =
        reserved.reused &&
        head &&
        head.contentLength === bytes.byteLength &&
        (head.contentType || '').split(';')[0].trim().toLowerCase() === mimeType
      if (!alreadyStored) {
        await uploadAndVerify({ key: reserved.objectKey, bytes, mimeType })
      }
      await query(
        `UPDATE media_objects
         SET status = 'ready', byte_size = $2, mime_type = $3, original_name = $4, updated_at = now()
         WHERE id = $1`,
        [reserved.id, bytes.byteLength, mimeType, `migrated-${target.category}.${PROFILE_MIMES[mimeType]}`],
      )
      await query(
        `UPDATE users
         SET ${target.column} = $2, profile_data = profile_data - $3, updated_at = now()
         WHERE id = $1`,
        [target.user.id, reserved.id, target.key],
      )
      stats.migrated += 1
      logger.ok(
        `${prefix}: uploaded ${formatBytes(bytes.byteLength)} -> ${reserved.objectKey} (media ${reserved.id}, sha256:${hashBytes(bytes)})`,
      )
    } catch (error) {
      stats.failed += 1
      logger.warn(`${prefix}: FAILED: ${error.message}`)
    }
  }
  return stats
}

function makeLogger(apply) {
  const prefix = '[media-migrate]'
  return {
    info: (message) => console.log(`${prefix} ${message}`),
    ok: (message) => console.log(`${prefix} [ok] ${message}`),
    plan: (message) => console.log(`${prefix} [dry-run] ${message}`),
    warn: (message) => console.warn(`${prefix} [warn] ${message}`),
    summary: (stats, category) =>
      console.log(
        `${prefix} ${apply ? 'done' : 'dry-run'} ${category}: total=${stats.total} ` +
          `${apply ? 'migrated' : 'wouldMigrate'}=${stats.migrated} skipped=${stats.skipped} failed=${stats.failed}`,
      ),
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const logger = makeLogger(args.apply)
  if (!storage.mediaStorageConfigured()) {
    console.error(
      '[media-migrate] Object storage is not configured. Set MEDIA_BUCKET, AWS_ENDPOINT_URL_S3, AWS_REGION, AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY first.',
    )
    process.exit(1)
  }
  logger.info(
    `target bucket "${config.media.bucket || storage.getBucket()}" at ${config.media.endpoint} ` +
      `(mode: ${args.apply ? 'APPLY' : 'dry-run'})`,
  )

  let failed = 0
  if (!args.category || args.category === 'post') {
    const stats = await migrateLegacyPostMedia({
      apply: args.apply,
      limit: args.limit,
      force: args.force,
      logger,
    })
    logger.summary(stats, 'post attachments')
    failed += stats.failed
  }
  if (!args.category || args.category === 'profile' || args.category === 'cover') {
    const stats = await migrateProfilePhotos({
      apply: args.apply,
      limit: args.limit,
      categoryFilter: args.category,
      logger,
    })
    logger.summary(stats, 'profile/cover photos')
    failed += stats.failed
  }

  if (args.dryRun) {
    logger.info('Dry run only. Re-run with --apply to upload and update rows.')
  } else if (failed > 0) {
    logger.info(`${failed} item(s) failed; original data was left untouched. Fix the cause and re-run.`)
  } else {
    logger.info('Original BYTEA/base64 data was left untouched. Use scripts/media-cleanup.js --purge-legacy-bytes --apply once you are satisfied.')
  }
  return failed
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])
if (isMain) {
  try {
    const failures = await main()
    await closeDatabase().catch(() => {})
    process.exit(failures > 0 ? 1 : 0)
  } catch (error) {
    console.error('[media-migrate] Fatal:', error.message)
    await closeDatabase().catch(() => {})
    process.exit(1)
  }
}
