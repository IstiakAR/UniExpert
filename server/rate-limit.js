import { config } from './config.js'
import { query } from './db.js'

// Fixed-window limiters. Two stores:
//
//   memory   — a single long-running Node process (local dev, `npm run preview`).
//   postgres — serverless. Each request can land on a different instance, so a
//              process-local Map would reset the window on every cold start and
//              provide no protection at all.
//
// The window is fixed rather than sliding because the whole state is one row
// per key: cheap to read, cheap to reset, and good enough for abuse mitigation.

const memoryBuckets = new Map()
let lookups = 0

function pruneMemory(now) {
  for (const [key, bucket] of memoryBuckets) {
    if (bucket.resetAt <= now) memoryBuckets.delete(key)
  }
}

function deny(res, retryAfterSeconds) {
  res.setHeader('Retry-After', String(retryAfterSeconds))
  return res.status(429).json({
    error: 'Too many attempts. Please wait a moment and try again.',
  })
}

function memoryLimiter({ name, windowMs, max }) {
  return (req, res, next) => {
    const now = Date.now()
    lookups += 1
    if (lookups % 500 === 0 || memoryBuckets.size > 5000) pruneMemory(now)

    const key = `${name}:${req.ip || req.socket?.remoteAddress || 'unknown'}`
    let bucket = memoryBuckets.get(key)

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs }
      memoryBuckets.set(key, bucket)
    }

    bucket.count += 1

    if (bucket.count > max) {
      return deny(res, Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)))
    }
    next()
  }
}

function postgresLimiter({ name, windowMs, max }) {
  return async (req, res, next) => {
    const key = `${name}:${req.ip || req.socket?.remoteAddress || 'unknown'}`
    const seconds = Math.max(1, Math.round(windowMs / 1000))

    // One statement: start a new window when the old one expired, otherwise
    // increment. RETURNING gives the post-update state without a second read.
    const { rows } = await query(
      `INSERT INTO rate_limit_hits (key, count, reset_at)
       VALUES ($1, 1, now() + make_interval(secs => $2))
       ON CONFLICT (key) DO UPDATE SET
         count = CASE
           WHEN rate_limit_hits.reset_at <= now() THEN 1
           ELSE rate_limit_hits.count + 1
         END,
         reset_at = CASE
           WHEN rate_limit_hits.reset_at <= now() THEN now() + make_interval(secs => $2)
           ELSE rate_limit_hits.reset_at
         END
       RETURNING count, ceil(extract(epoch FROM (reset_at - now())))::int AS retry_after`,
      [key, seconds],
    )

    const row = rows[0]
    if (row.count > max) return deny(res, Math.max(1, row.retry_after))

    // Opportunistic cleanup, roughly one request in a thousand.
    if (Math.random() < 0.001) {
      query('DELETE FROM rate_limit_hits WHERE reset_at < now()').catch(() => {})
    }
    next()
  }
}

export function createRateLimiter(options) {
  if (config.rateLimit.disabled) {
    return (_req, _res, next) => next()
  }
  if (config.rateLimit.store === 'postgres') {
    return postgresLimiter(options)
  }
  return memoryLimiter(options)
}

export function resetRateLimits() {
  memoryBuckets.clear()
}
