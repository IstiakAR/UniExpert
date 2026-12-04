import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { config } from './config.js'

// The admin console uses a completely separate cookie from the member app so
// the two cannot be confused: a member session cookie is never accepted here,
// and an admin cookie is never accepted by /api.
export const ADMIN_COOKIE_NAME = 'uniexpert_admin'
export const ADMIN_CSRF_COOKIE_NAME = 'uniexpert_admin_csrf'
export const ADMIN_CSRF_HEADER = 'x-admin-csrf'

// Short-lived by design: 8 hours, renewed on each login, never "remember me".
export const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000

// Tokens are high-entropy random strings; the database stores only their hash.
export function createAdminToken() {
  return randomBytes(32).toString('base64url')
}

export function createCsrfToken() {
  return randomBytes(24).toString('base64url')
}

export function hashAdminToken(token) {
  return createHash('sha256').update(String(token)).digest('hex')
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

export function adminSessionCookie(token) {
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    // Scoped to the console so it is not sent to member pages or /api.
    'Path=/admin',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(ADMIN_SESSION_TTL_MS / 1000)}`,
  ]
  if (config.isProduction) parts.push('Secure')
  return parts.join('; ')
}

export function adminCsrfCookie(token) {
  const parts = [
    `${ADMIN_CSRF_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/admin',
    // Readable by the console's own JavaScript so it can echo the token back
    // in a header. It carries no authority on its own.
    'SameSite=Strict',
    `Max-Age=${Math.floor(ADMIN_SESSION_TTL_MS / 1000)}`,
  ]
  if (config.isProduction) parts.push('Secure')
  return parts.join('; ')
}

export function clearAdminCookies() {
  const parts = [`${ADMIN_COOKIE_NAME}=`, 'Path=/admin', 'HttpOnly', 'SameSite=Strict', 'Max-Age=0']
  const csrf = [`${ADMIN_CSRF_COOKIE_NAME}=`, 'Path=/admin', 'SameSite=Strict', 'Max-Age=0']
  if (config.isProduction) {
    parts.push('Secure')
    csrf.push('Secure')
  }
  return [parts.join('; '), csrf.join('; ')]
}

// Double-submit CSRF check: the header must equal the cookie, and the cookie
// must exist. Browsers cannot set an arbitrary header cross-site, and
// SameSite=Strict already blocks the cookie being sent from another origin.
export function validCsrf(req) {
  const cookieToken = req.adminCsrfToken
  const headerToken = req.get(ADMIN_CSRF_HEADER)
  if (!cookieToken || !headerToken) return false
  return safeEqual(cookieToken, headerToken)
}
