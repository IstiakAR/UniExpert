import { query } from './db.js'

// Fire-and-forget audit trail. Logging must never break the action it is
// recording, so failures are reported to the console and swallowed.
export function audit(req, action, { target = null, detail = {} } = {}) {
  const actorId = req?.user?.id ?? null
  const ip = req?.ip ?? null

  query(
    `INSERT INTO audit_logs (actor_id, action, target, detail, ip)
     VALUES ($1, $2, $3, $4, $5)`,
    [actorId, action, target, JSON.stringify(detail), ip],
  ).catch((error) => {
    console.error('[audit] failed to record', action, error.message)
  })
}

// Structured line on stdout as well, so a plain `journalctl`/log file shows
// admin activity even if the database is unavailable.
export function logAdmin(req, action, detail = {}) {
  const line = {
    at: new Date().toISOString(),
    action,
    actor: req?.user?.email ?? null,
    ip: req?.ip ?? null,
    ...detail,
  }
  console.log(`[admin] ${JSON.stringify(line)}`)
}
