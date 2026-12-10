const env = process.env

function readInt(name, fallback, { min = 0 } = {}) {
  const raw = env[name]
  if (raw === undefined || raw.trim() === '') return fallback

  const value = Number(raw)
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${name} must be an integer greater than or equal to ${min}.`)
  }
  return value
}

const isProduction = env.NODE_ENV === 'production'
const isTest = env.NODE_ENV === 'test'

// Development and test runs get a predictable secret so sessions survive a
// restart. Production must provide its own secret — there is no fallback.
const DEV_SECRET = 'uniexpert-development-only-secret-do-not-use-in-production'
if (
  isProduction &&
  (typeof env.SESSION_SECRET !== 'string' ||
    env.SESSION_SECRET.trim().length < 32)
) {
  throw new Error(
    'SESSION_SECRET must be set to at least 32 characters when NODE_ENV=production.',
  )
}

const sessionTtlDays = readInt('SESSION_TTL_DAYS', 7, { min: 1 })
const port = readInt('PORT', 4000, { min: 1 })
if (port > 65535) throw new Error('PORT must be between 1 and 65535.')

// Postgres connection string. Defaults work on a stock local PostgreSQL using
// the current OS user over the Unix socket (peer auth), so `npm run db:setup`
// followed by `npm run dev:all` works without editing any file.
const databaseUrl =
  env.DATABASE_URL ||
  env.PG_URL ||
  `postgres:///${env.PGDATABASE || 'uniexpert'}`

// Migrations hold a session-level advisory lock, which a transaction-mode
// pooler such as Neon's PgBouncer endpoint can drop mid-migration. Use an
// explicit DIRECT_URL when one is configured; for Neon pooler hosts, derive the
// unpooled host by dropping the "-pooler" label so `npm run db:setup` works
// with only the pooled string in .env.
function deriveDirectDatabaseUrl(value) {
  const explicit = env.DIRECT_URL || env.DATABASE_URL_DIRECT
  if (explicit) return explicit

  try {
    const url = new URL(value)
    if (url.hostname.endsWith('.neon.tech') && url.hostname.includes('-pooler.')) {
      url.hostname = url.hostname.replace('-pooler.', '.')
      return url.toString()
    }
  } catch {
    // Not a URL we can parse (e.g. a socket path); use it unchanged.
  }
  return value
}

if (isTest && !env.DATABASE_URL && !env.PG_URL && !env.PGDATABASE) {
  throw new Error(
    'Tests must set DATABASE_URL (or PG_URL/PGDATABASE) to a throwaway database.',
  )
}

const databasePoolMax = readInt('DATABASE_POOL_MAX', 10, { min: 1 })

// Serverless hosts cap request bodies (Vercel rejects anything over ~4.5 MB).
// Media is stored in Postgres, which needs the decoded size to stay inside the
// JSON limit after base64 inflation, so the default is deliberately modest and
// overridable for a self-hosted deployment.
const isServerless = Boolean(env.VERCEL)
const maxUploadBytes = readInt(
  'MAX_UPLOAD_BYTES',
  isServerless ? 2_800_000 : 9_000_000,
  { min: 100_000 },
)

export const config = Object.freeze({
  isProduction,
  isTest,
  port,
  databaseUrl,
  databaseDirectUrl: deriveDirectDatabaseUrl(databaseUrl),
  databasePoolMax,
  // True on Vercel and similar platforms: no writable disk, one process per
  // request, and no boot-time side effects.
  isServerless,
  maxUploadBytes,
  // Media bytes live in Postgres; exposed so the client can explain limits.
  mediaStorage: 'database',
  // Demo rows use published passwords, so production only seeds when it is
  // explicitly asked for. A normal deployment starts empty and uses
  // `npm run admin:create` for the first account.
  seedDemoData:
    env.SEED_DEMO_DATA !== '0' &&
    env.SEED_DEMO_DATA !== 'false' &&
    (!isProduction || env.SEED_DEMO_DATA === '1'),
  trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
  // Public origin of the member app. Used to build the Google redirect and to
  // send the browser back after sign-in.
  appOrigin: (env.APP_ORIGIN || 'http://localhost:5173').replace(/\/$/, ''),
  sessionSecret: env.SESSION_SECRET || DEV_SECRET,
  sessionTtlMs: sessionTtlDays * 24 * 60 * 60 * 1000,
  // Google sign-in is optional: when the client id/secret are absent the
  // login page hides the button and the routes answer 503 rather than
  // half-working.
  google: Object.freeze({
    clientId: (env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: (env.GOOGLE_CLIENT_SECRET || '').trim(),
    enabled: Boolean(
      (env.GOOGLE_CLIENT_ID || '').trim() &&
      (env.GOOGLE_CLIENT_SECRET || '').trim(),
    ),
    redirectUri: (
      env.GOOGLE_REDIRECT_URI ||
      `${env.APP_ORIGIN || 'http://localhost:5173'}/api/auth/google/callback`
    ).trim(),
    // Only these email domains may use Google sign-in. Defaults to the
    // university Workspace domain shown on the login page.
    allowedDomains: (env.GOOGLE_ALLOWED_DOMAINS || 'du.ac.bd')
      .split(',')
      .map((domain) => domain.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean),
    hostedDomain: (env.GOOGLE_HOSTED_DOMAIN || '').trim().toLowerCase(),
  }),
  rateLimit: Object.freeze({
    // With one process per request the in-memory limiter resets constantly, so
    // serverless deployments share a Postgres-backed window instead.
    store:
      env.RATE_LIMIT_STORE || (isServerless ? 'postgres' : 'memory'),
    disabled:
      env.RATE_LIMIT_DISABLED === '1' ||
      env.RATE_LIMIT_DISABLED === 'true',
    login: Object.freeze({
      windowMs: readInt('LOGIN_RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000, {
        min: 1000,
      }),
      max: readInt('LOGIN_RATE_LIMIT_MAX', 20, { min: 1 }),
    }),
    register: Object.freeze({
      windowMs: readInt('REGISTER_RATE_LIMIT_WINDOW_MS', 60 * 60 * 1000, {
        min: 1000,
      }),
      max: readInt('REGISTER_RATE_LIMIT_MAX', 10, { min: 1 }),
    }),
    adminLogin: Object.freeze({
      // Deliberately tighter than member login: 8 attempts per 15 minutes.
      max: readInt('ADMIN_RATE_LIMIT_MAX', 8, { min: 1 }),
    }),
    write: Object.freeze({
      windowMs: readInt('WRITE_RATE_LIMIT_WINDOW_MS', 60 * 1000, {
        min: 1000,
      }),
      max: readInt('WRITE_RATE_LIMIT_MAX', 60, { min: 1 }),
    }),
  }),
})
