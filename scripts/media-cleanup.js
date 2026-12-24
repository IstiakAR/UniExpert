#!/usr/bin/env node
// Cleans up abandoned uploads and orphaned media, and (only on request)
// reclaims Postgres space left by legacy BYTEA rows.
//
//   npm run media:cleanup                      # report only (dry-run)
//   npm run media:cleanup -- --apply           # perform the cleanup
//   npm run media:cleanup -- --apply --purge-legacy-bytes
//
// What it cleans when you pass --apply:
//   1. Pending uploads older than --pending-hours (default 24): aborts any
//      multipart upload, deletes a partially stored object, marks the row
//      failed/deleted. Neon does not enforce S3 lifecycle rules, so this is
//      how stale multipart uploads get aborted.
//   2. In-progress multipart uploads in the bucket older than
//      --multipart-hours (default 24) whose key has no active pending row.
//   3. Ready media older than --orphan-hours (default 24) that is not
//      referenced by any live post or user profile/cover: deletes the stored
//      object and marks the row deleted.
//   4. With --purge-legacy-bytes: for rows that have an object_key AND still
//      carry BYTEA data, verify the object exists in storage and then set
//      `data = NULL`. This is the ONLY place original bytes are removed, and
//      only when you explicitly ask for it.
import { closeDatabase, query } from '../server/db.js'
import { config } from '../server/config.js'
import * as storage from '../server/storage/index.js'
import {
  expireStalePendingUploads,
  findOrphanedMedia,
} from '../server/media/service.js'

function parseArgs(argv) {
  const args = {
    apply: false,
    purgeLegacyBytes: false,
    pendingHours: 24,
    multipartHours: 24,
    orphanHours: 24,
    limit: 200,
  }
  const numberAfter = (raw, name) => {
    const value = Number(raw.slice(name.length + 1))
    if (!Number.isFinite(value) || value <= 0) {
      console.error(`${name} expects a positive number.`)
      process.exit(2)
    }
    return value
  }
  for (const raw of argv) {
    if (raw === '--apply') args.apply = true
    else if (raw === '--dry-run') args.apply = false
    else if (raw === '--purge-legacy-bytes') args.purgeLegacyBytes = true
    else if (raw.startsWith('--pending-hours=')) args.pendingHours = numberAfter(raw, '--pending-hours')
    else if (raw.startsWith('--multipart-hours=')) args.multipartHours = numberAfter(raw, '--multipart-hours')
    else if (raw.startsWith('--orphan-hours=')) args.orphanHours = numberAfter(raw, '--orphan-hours')
    else if (raw.startsWith('--limit=')) args.limit = Math.min(1000, Math.floor(numberAfter(raw, '--limit')))
    else if (raw === '--help' || raw === '-h') {
      console.log('Usage: node scripts/media-cleanup.js [--apply] [--purge-legacy-bytes] [--pending-hours=N] [--multipart-hours=N] [--orphan-hours=N] [--limit=N]')
      process.exit(0)
    } else {
      console.error(`Unknown option: ${raw}`)
      process.exit(2)
    }
  }
  return args
}

const log = (...parts) => console.log('[media-cleanup]', ...parts)
const warn = (...parts) => console.warn('[media-cleanup]', ...parts)

async function abortStaleMultipartUploads({ apply, hours, limit }) {
  const cutoff = Date.now() - hours * 60 * 60 * 1000
  const uploads = await storage.listMultipartUploads()
  const stale = uploads.filter((upload) => {
    const initiated = upload.Initiated ? new Date(upload.Initiated).getTime() : 0
    return initiated > 0 && initiated < cutoff
  })
  log(`stale multipart uploads in bucket: ${stale.length}`)
  let aborted = 0
  const failures = []
  for (const upload of stale.slice(0, limit)) {
    if (upload.Key) {
      // If there is still an active pending row for this key, leave it for
      // step 1 (which knows the upload id and can update the row).
      const { rows } = await query(
        `SELECT 1 FROM media_objects
         WHERE object_key = $1 AND status = 'pending' AND deleted_at IS NULL
         LIMIT 1`,
        [upload.Key],
      )
      if (rows[0]) continue
    }
    if (!apply) {
      aborted += 1
      log(`[dry-run] would abort multipart upload ${upload.UploadId} (${upload.Key}, started ${upload.Initiated})`)
      continue
    }
    try {
      await storage.abortMultipartUpload({ key: upload.Key, uploadId: upload.UploadId })
      aborted += 1
    } catch (error) {
      failures.push({ uploadId: upload.UploadId, key: upload.Key, error: error.message })
    }
  }
  return { found: stale.length, aborted, failures }
}

async function deleteOrphanedReadyMedia({ apply, hours, limit }) {
  const rows = await findOrphanedMedia({ olderThanMs: hours * 60 * 60 * 1000, limit })
  log(`orphaned ready media older than ${hours}h: ${rows.length}`)
  let deleted = 0
  const failures = []
  for (const row of rows) {
    if (!apply) {
      deleted += 1
      log(`[dry-run] would delete media ${row.id} (${row.category}, ${row.object_key})`)
      continue
    }
    try {
      if (row.object_key) await storage.deleteObject(row.object_key)
      await query(
        `UPDATE media_objects
         SET deleted_at = now(), updated_at = now()
         WHERE id = $1 AND deleted_at IS NULL`,
        [row.id],
      )
      deleted += 1
    } catch (error) {
      failures.push({ id: row.id, error: error.message })
    }
  }
  return { found: rows.length, deleted, failures }
}

// Explicit, separately-invoked reclamation of legacy BYTEA bytes. Verifies
// the object exists in storage first and never touches rows without a key.
async function purgeLegacyBytes({ apply, limit }) {
  const { rows } = await query(
    `SELECT id, object_key, byte_size, mime_type
     FROM media_objects
     WHERE data IS NOT NULL AND object_key IS NOT NULL AND deleted_at IS NULL
     ORDER BY created_at ASC
     LIMIT $1`,
    [limit],
  )
  log(`rows still holding legacy BYTEA bytes: ${rows.length}`)
  let purged = 0
  const failures = []
  for (const row of rows) {
    const head = await storage.headObject(row.object_key).catch((error) => {
      failures.push({ id: row.id, error: error.message })
      return undefined
    })
    if (head === undefined) continue
    if (!head) {
      failures.push({ id: row.id, error: 'object not found in storage; keeping BYTEA copy' })
      continue
    }
    if (head.contentLength !== Number(row.byte_size)) {
      failures.push({
        id: row.id,
        error: `stored object size ${head.contentLength} differs from recorded ${row.byte_size}; keeping BYTEA copy`,
      })
      continue
    }
    if (!apply) {
      purged += 1
      log(`[dry-run] would drop BYTEA copy for media ${row.id} (${row.object_key})`)
      continue
    }
    await query(
      `UPDATE media_objects SET data = NULL, updated_at = now() WHERE id = $1 AND object_key IS NOT NULL`,
      [row.id],
    )
    purged += 1
  }
  return { found: rows.length, purged, failures }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!storage.mediaStorageConfigured()) {
    console.error('[media-cleanup] Object storage is not configured; set the MEDIA_BUCKET / AWS_* variables first.')
    process.exit(1)
  }
  log(
    `bucket "${config.media.bucket || storage.getBucket()}" (mode: ${args.apply ? 'APPLY' : 'dry-run'})`,
  )

  const pendingHours = args.pendingHours
  const pending = await expireStalePendingUploads({
    olderThanMs: pendingHours * 60 * 60 * 1000,
    dryRun: !args.apply,
    limit: args.limit,
  })
  log(
    `stale pending uploads older than ${pendingHours}h: ${pending.candidates} ` +
      `(abortedMultipart=${pending.aborted}, deletedObjects=${pending.deletedObjects}, marked=${pending.marked}, failures=${pending.failures.length})`,
  )
  for (const failure of pending.failures) warn(`pending ${failure.id}: ${failure.error}`)

  const multipart = await abortStaleMultipartUploads({
    apply: args.apply,
    hours: args.multipartHours,
    limit: args.limit,
  })
  for (const failure of multipart.failures) warn(`multipart ${failure.uploadId}: ${failure.error}`)

  const orphans = await deleteOrphanedReadyMedia({
    apply: args.apply,
    hours: args.orphanHours,
    limit: args.limit,
  })
  for (const failure of orphans.failures) warn(`orphan ${failure.id}: ${failure.error}`)

  let legacy = null
  if (args.purgeLegacyBytes) {
    legacy = await purgeLegacyBytes({ apply: args.apply, limit: args.limit })
    for (const failure of legacy.failures) warn(`legacy ${failure.id}: ${failure.error}`)
  }

  if (!args.apply) {
    log('Dry run only. Re-run with --apply to perform these changes.')
  } else if (args.purgeLegacyBytes && legacy) {
    log(`legacy BYTEA copies purged: ${legacy.purged}/${legacy.found} (failures=${legacy.failures.length})`)
  } else {
    log('Done. Legacy BYTEA copies were NOT modified. Pass --purge-legacy-bytes --apply to reclaim them explicitly.')
  }

  const failures = pending.failures.length + multipart.failures.length + orphans.failures.length + (legacy?.failures.length || 0)
  return failures
}

try {
  const failures = await main()
  await closeDatabase().catch(() => {})
  process.exit(failures > 0 ? 1 : 0)
} catch (error) {
  console.error('[media-cleanup] Fatal:', error.message)
  await closeDatabase().catch(() => {})
  process.exit(1)
}
