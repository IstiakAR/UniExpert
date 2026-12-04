// Google (institutional Gmail) sign-in.
//
// Uses the standard OpenID Connect authorization-code flow with PKCE. No SDK
// and no extra dependency: the only Google-specific requests are the two
// endpoints below, and the ID token is verified locally against Google's
// published keys.
//
// Threat model notes:
// - `state` and the PKCE verifier are stored in signed, HttpOnly cookies tied
//   to the browser that started the flow, so a login CSRF or code-injection
//   attempt cannot complete.
// - The ID token's signature, issuer, audience, expiry and nonce are all
//   checked. The nonce is bound to the same signed cookie.
// - Only verified Google emails are accepted, and only from the configured
//   domains (the university's Workspace domain by default).
import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature } from 'node:crypto'
import { config } from './config.js'

const AUTHORIZE_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const CERTS_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/certs'

// Google is the issuer for both the classic and the newer account domain.
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com'])

const STATE_COOKIE = 'uniexpert_oauth_state'
const STATE_TTL_MS = 10 * 60 * 1000

export function googleConfigured() {
  return config.google.enabled
}

export function googleClientId() {
  return config.google.clientId
}

/* ---------- Signed state cookie ---------- */

// The cookie is not secret-bearing, but it must not be forgeable: signing it
// keeps a third party from planting a state + verifier pair of their choosing.
function signState(payload) {
  return createHash('sha256')
    .update(`${config.sessionSecret}:${payload}`)
    .digest('base64url')
}

export function createOAuthState({ linkUserId = null } = {}) {
  const nonce = randomBytes(16).toString('base64url')
  const state = randomBytes(24).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')

  const payload = JSON.stringify({ state, nonce, verifier, linkUserId })
  const encoded = Buffer.from(payload).toString('base64url')
  const value = `${encoded}.${signState(encoded)}`

  return { state, nonce, verifier, challenge, cookieValue: value }
}

// Returns the saved state or null if the cookie is missing, tampered with, or
// for a different browser. Called once, before the code exchange.
export function readOAuthState(cookieValue) {
  if (typeof cookieValue !== 'string' || cookieValue.length > 4096) return null
  const [encoded, signature] = cookieValue.split('.')
  if (!encoded || !signature) return null

  const expected = signState(encoded)
  if (
    signature.length !== expected.length ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  ) {
    return null
  }

  try {
    const data = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
    if (
      typeof data.state !== 'string' ||
      typeof data.nonce !== 'string' ||
      typeof data.verifier !== 'string' ||
      (data.linkUserId !== null && !Number.isSafeInteger(data.linkUserId))
    ) {
      return null
    }
    return data
  } catch {
    return null
  }
}

export function stateCookie(value) {
  const parts = [
    `${STATE_COOKIE}=${encodeURIComponent(value)}`,
    // Scoped to the auth endpoints only.
    'Path=/api/auth/google',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(STATE_TTL_MS / 1000)}`,
  ]
  if (config.isProduction) parts.push('Secure')
  return parts.join('; ')
}

export function clearStateCookie() {
  const parts = [
    `${STATE_COOKIE}=`,
    'Path=/api/auth/google',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ]
  if (config.isProduction) parts.push('Secure')
  return parts.join('; ')
}

export { STATE_COOKIE }

/* ---------- URLs and token exchange ---------- */

export function redirectUri() {
  return config.google.redirectUri
}

export function authorizationUrl({ state, nonce, challenge }) {
  const url = new URL(AUTHORIZE_ENDPOINT)
  url.searchParams.set('client_id', config.google.clientId)
  url.searchParams.set('redirect_uri', redirectUri())
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', 'openid email profile')
  url.searchParams.set('state', state)
  url.searchParams.set('nonce', nonce)
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('access_type', 'online')
  url.searchParams.set('prompt', 'select_account')
  if (config.google.hostedDomain) {
    // Skips the account chooser for accounts outside the Workspace domain.
    url.searchParams.set('hd', config.google.hostedDomain)
  }
  return url.toString()
}

export async function exchangeCode({ code, verifier }) {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  })

  if (!response.ok) {
    throw new Error(`Google token exchange failed (${response.status}).`)
  }
  const data = await response.json()
  if (typeof data?.id_token !== 'string') {
    throw new Error('Google did not return an ID token.')
  }
  return data
}

/* ---------- ID token verification ---------- */

// Google rotates its signing keys; cache them briefly rather than fetching on
// every sign-in. On an unknown kid, force one refresh.
let keyCache = { keys: null, expiresAt: 0 }

async function googleKeys(force = false) {
  const now = Date.now()
  if (!force && keyCache.keys && keyCache.expiresAt > now) return keyCache.keys

  const response = await fetch(CERTS_ENDPOINT, {
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error('Could not load Google signing keys.')

  const data = await response.json()
  if (!Array.isArray(data?.keys)) throw new Error('Unexpected Google key set.')

  const maxAge = Number(String(response.headers.get('cache-control') || '')
    .match(/max-age=(\d+)/)?.[1] || 0)
  keyCache = {
    keys: data.keys,
    expiresAt: now + Math.min(Math.max(maxAge * 1000, 60_000), 60 * 60 * 1000),
  }
  return keyCache.keys
}

function decodeSegment(segment) {
  return JSON.parse(Buffer.from(String(segment), 'base64url').toString('utf8'))
}

function verifyJwt(idToken, jwk) {
  const parts = String(idToken).split('.')
  if (parts.length !== 3) throw new Error('Malformed ID token.')

  const key = createPublicKey({ key: jwk, format: 'jwk' })
  const ok = verifySignature(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    key,
    Buffer.from(parts[2], 'base64url'),
  )
  if (!ok) throw new Error('Bad ID token signature.')

  return decodeSegment(parts[1])
}

export async function verifyIdToken(idToken, { nonce }) {
  const header = decodeSegment(String(idToken).split('.')[0])
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
    throw new Error('Unsupported ID token.')
  }

  let keys = await googleKeys()
  let jwk = keys.find((key) => key.kid === header.kid)
  if (!jwk) {
    keys = await googleKeys(true)
    jwk = keys.find((key) => key.kid === header.kid)
  }
  if (!jwk) throw new Error('Unknown Google signing key.')

  const claims = verifyJwt(idToken, jwk)
  const now = Math.floor(Date.now() / 1000)

  if (!ISSUERS.has(claims.iss)) throw new Error('Wrong token issuer.')
  if (claims.aud !== config.google.clientId) throw new Error('Wrong token audience.')
  if (typeof claims.exp !== 'number' || claims.exp <= now - 30) {
    throw new Error('ID token expired.')
  }
  if (typeof claims.iat === 'number' && claims.iat > now + 300) {
    throw new Error('ID token issued in the future.')
  }
  // Nonce binding: without this, a token minted for another session could be
  // replayed to sign someone in.
  if (typeof claims.nonce !== 'string' || claims.nonce !== nonce) {
    throw new Error('ID token nonce mismatch.')
  }

  return claims
}

/* ---------- Account rules ---------- */

export function emailDomainAllowed(email) {
  if (typeof email !== 'string') return false
  const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase()
  // Match the domain itself or any subdomain of it: du.ac.bd accepts
  // du.ac.bd, cs.du.ac.bd and math.du.ac.bd, but never lookalikes such as
  // notdu.ac.bd or du.ac.bd.example.com.
  return config.google.allowedDomains.some(
    (allowed) => domain === allowed || domain.endsWith(`.${allowed}`),
  )
}

// Turns the verified claims into the fields the app stores. Throws a
// user-facing message when the account is not acceptable.
export function claimsToProfile(claims) {
  if (claims.email_verified !== true) {
    throw new Error('Your Google email is not verified.')
  }

  const email = String(claims.email || '').trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Google did not return a usable email address.')
  }
  if (!emailDomainAllowed(email)) {
    const domains = config.google.allowedDomains.join(', ')
    throw new Error(`Use your university account (${domains}) to sign in.`)
  }

  const name = String(claims.name || email.split('@')[0]).trim().slice(0, 80)
  return { subject: String(claims.sub), email, name }
}
