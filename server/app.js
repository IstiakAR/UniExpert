import express from 'express'
import { isDeepStrictEqual } from 'node:util'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import {
  COOKIE_NAME,
  clearSessionCookie,
  createSessionId,
  createSessionToken,
  hashPassword,
  parseCookies,
  readSessionToken,
  sessionCookie,
  verifyPassword,
} from './auth.js'
import { attachAdminStatic, createAdminRouter } from './admin-routes.js'
import { registerOtpRoutes } from './otp.js'
import { attachTagsToPost, cleanTagList, DOMAIN_IDS, notifyTagFollowers, registerTagRoutes } from './tags.js'
import { registerHelpRoutes } from './help.js'
import { createNotification, registerNotificationAndReportRoutes } from './notifications.js'
import { registerBookmarkRoutes } from './bookmarks.js'
import { registerGroupRoutes } from './groups/index.js'
import { registerEventRoutes } from './events.js'
import { registerPeopleRoutes } from './people.js'
import { registerAccountRoutes } from './account.js'
import { registerMessagingRoutes } from './messaging.js'
import { registerMentorshipRoutes } from './mentorship.js'
import { registerMentorshipRequestRoutes } from './mentorship-requests.js'
import { profileScheduleForDate, syncProfileAvailability } from './mentorship-availability.js'
import { campusDate, parseModes } from './mentorship-schedule.js'
import { config } from './config.js'
import {
  STATE_COOKIE,
  authorizationUrl,
  claimsToProfile,
  clearStateCookie,
  createOAuthState,
  exchangeCode,
  googleConfigured,
  readOAuthState,
  stateCookie,
  verifyIdToken,
} from './google-oauth.js'
import { campusFromEmail, query, transaction } from './db.js'
import { createRateLimiter } from './rate-limit.js'
import { asString, cleanDataUrl, parseId } from './validation.js'
import { cleanPostMedia, persistPostMedia, uploadDir } from './posts/media.js'
import { getVisiblePost, listComments, listPosts, listPostsFor, loadVisiblePost } from './posts/queries.js'
import { MediaError, mediaIdFromReference, requireOwnedReadyMedia } from './media/service.js'
import { registerMediaRoutes } from './media/routes.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/
const ROLES = ['student', 'faculty', 'alumni', 'expert']
const REGISTRATION_DEPARTMENTS = ['CSE', 'Pharmacy', 'Law', 'Finance', 'Math']
const PROFILE_STRING_FIELDS = new Set([
  'gender', 'dateOfBirth', 'phone', 'currentStatus', 'degreeProgram',
  'currentYearSemester', 'expectedGraduationYear', 'studyStatus',
  'currentDesignation', 'currentOrganization', 'industry', 'employmentType',
  'workLocation', 'joiningDate', 'workingStatus', 'highestDegree',
  'previousUniversity', 'graduationYear', 'cgpa', 'researchThesis',
  'currentUniversity', 'facultyDepartment', 'designation', 'officeLocation',
  'employmentStatus', 'researchAreas', 'researchExperience', 'publications',
  'projects', 'awards', 'professionalMemberships', 'certifications',
  'technicalSkills', 'programmingLanguages', 'toolsTechnologies', 'softSkills',
  'researchSkills',
])
const PROFILE_BOOLEAN_FIELDS = new Set([
  'emailVisible', 'phoneVisible', 'dateOfBirthVisible', 'registrationNumberVisible',
])
const MENTORSHIP_DAYS = new Set([
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
])
const MENTORSHIP_TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const PROFILE_RECORD_FIELDS = {
  educationHistory: ['institution', 'degree', 'group', 'passingYear', 'result'],
  experienceHistory: ['organization', 'position', 'duration', 'details'],
  previousWork: ['organization', 'position', 'duration', 'workLocation'],
  previousPositions: ['institution', 'designation', 'duration'],
  degrees: ['degree', 'institution', 'department', 'graduationYear', 'cgpa', 'thesis'],
}
const ROLE_CHANGE_ROLES = new Set(['student', 'alumni', 'faculty'])
const ROLE_EVIDENCE_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
function cleanProfileData(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result = {}
  for (const [key, item] of Object.entries(value)) {
    if (PROFILE_STRING_FIELDS.has(key) && typeof item === 'string') {
      result[key] = item.trim().slice(0, 1000)
    } else if (PROFILE_BOOLEAN_FIELDS.has(key) && typeof item === 'boolean') {
      result[key] = item
    } else if (key === 'mentorship' && item && typeof item === 'object' && !Array.isArray(item)) {
      const mentorship = {
        enabled: item.enabled === true,
        days: Array.isArray(item.days)
          ? [...new Set(item.days.filter((day) => MENTORSHIP_DAYS.has(day)))].slice(0, 7)
          : [],
        startTime: typeof item.startTime === 'string' && MENTORSHIP_TIME_RE.test(item.startTime)
          ? item.startTime
          : '',
        endTime: typeof item.endTime === 'string' && MENTORSHIP_TIME_RE.test(item.endTime)
          ? item.endTime
          : '',
      }
      if (typeof item.freeTime === 'string' && item.freeTime.trim()) {
        mentorship.freeTime = item.freeTime.trim().slice(0, 160)
      }
      if (Object.hasOwn(item, 'durationMinutes')) {
        mentorship.durationMinutes = Number.isInteger(item.durationMinutes) ? item.durationMinutes : null
      }
      if (Object.hasOwn(item, 'modes')) mentorship.modes = parseModes(item.modes)
      if (item.fixedDate != null && item.fixedDate !== '') {
        const date = asString(item.fixedDate).trim()
        mentorship.fixedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null
      }
      result.mentorship = mentorship
    } else if (key === 'profilePhoto' || key === 'coverPhoto') {
      // Photos live in object storage and are stored on users.profile_photo_id
      // / cover_photo_id. Base64 data URLs are never saved or returned again.
      continue
    } else if (PROFILE_RECORD_FIELDS[key] && Array.isArray(item)) {
      result[key] = item.slice(0, 40).map((record) => {
        const cleanRecord = {}
        for (const field of PROFILE_RECORD_FIELDS[key]) {
          if (typeof record?.[field] === 'string') {
            cleanRecord[field] = record[field].trim().slice(0, 250)
          }
        }
        return cleanRecord
      })
    }
  }
  return result
}

function profileDataForPublic(row) {
  const data = cleanProfileData(row.profile_data)
  if (
    row.status !== 'verified' ||
    !['alumni', 'faculty', 'expert'].includes(row.role) ||
    !data.mentorship?.enabled
  ) {
    delete data.mentorship
  } else if (data.mentorship.fixedDate && data.mentorship.fixedDate < campusDate(Date.now())) {
    delete data.mentorship.fixedDate
  }
  if (!data.emailVisible) delete data.email
  if (!data.phoneVisible) delete data.phone
  if (!data.dateOfBirthVisible) delete data.dateOfBirth
  if (!data.registrationNumberVisible) delete data.registrationNumber
  return data
}

// Profile and cover photos are media references now. Rows migrated from the
// old base64 model keep a non-data URL in profile_data until they are moved;
// raw data URLs are never sent to clients.
function userPhotoUrl(row, column, key) {
  if (row[column]) return `/api/media/${row[column]}`
  const legacy = row.profile_data?.[key]
  if (typeof legacy === 'string' && legacy && !legacy.startsWith('data:')) return legacy
  return undefined
}

function profileDataFor(row, includeHidden) {
  const data = includeHidden ? cleanProfileData(row.profile_data) : profileDataForPublic(row)
  const profilePhoto = userPhotoUrl(row, 'profile_photo_id', 'profilePhoto')
  const coverPhoto = userPhotoUrl(row, 'cover_photo_id', 'coverPhoto')
  if (profilePhoto) data.profilePhoto = profilePhoto
  else delete data.profilePhoto
  if (coverPhoto) data.coverPhoto = coverPhoto
  else delete data.coverPhoto
  return data
}

const publicUser = (row) =>
  row
    ? {
        id: row.id,
        name: row.name,
        role: row.role,
        campus: row.campus,
        headline: row.headline,
        expertise: row.expertise,
        about: row.about || '',
        department: row.department || '',
        studyYear: row.study_year || '',
        location: row.location || '',
        interests: Array.isArray(row.interests) ? row.interests : [],
        profileData: profileDataFor(row, false),
        email: row.profile_data?.emailVisible ? row.email : undefined,
        registrationNumber: row.profile_data?.registrationNumberVisible
          ? row.registration_number || undefined
          : undefined,
        status: row.status,
        joinedAt: row.created_at,
      }
    : null

// Selects every user column plus whether a Google account is linked, which
// the profile needs to hide its "Link institutional Gmail" action.
const USER_WITH_GOOGLE = `users.*, EXISTS (
  SELECT 1 FROM oauth_accounts oa
  WHERE oa.user_id = users.id AND oa.provider = 'google'
) AS google_linked`

const privateUser = (row) => row
  ? {
      ...publicUser(row),
      email: row.email,
      registrationNumber: row.registration_number || '',
      profileData: profileDataFor(row, true),
      googleLinked: Boolean(row.google_linked),
    }
  : null

function fail(res, status, message) {
  return res.status(status).json({ error: message })
}

const normalizeEmail = (value) => asString(value).trim().toLowerCase()

async function issueSession(client, userId, persistent) {
  const sessionId = createSessionId()
  const expiresAt = Date.now() + config.sessionTtlMs

  await client.query('DELETE FROM sessions WHERE expires_at <= $1', [Date.now()])
  await client.query(
    'INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)',
    [sessionId, userId, expiresAt],
  )

  const token = createSessionToken(userId, sessionId, expiresAt)
  return { sessionId, cookie: sessionCookie(token, persistent) }
}

async function loadSession(req, res, next) {
  req.user = null
  req.sessionId = null

  try {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME]
    if (!token) return next()

    const parsed = readSessionToken(token)
    if (!parsed) {
      res.setHeader('Set-Cookie', clearSessionCookie())
      return next()
    }

    const { rows } = await query(
      'SELECT id, user_id, expires_at FROM sessions WHERE id = $1',
      [parsed.sessionId],
    )
    const session = rows[0]

    const valid =
      session &&
      session.user_id === parsed.userId &&
      Number(session.expires_at) === parsed.expiresAt &&
      Number(session.expires_at) > Date.now()

    if (!valid) {
      if (session) {
        await query('DELETE FROM sessions WHERE id = $1', [parsed.sessionId])
      }
      res.setHeader('Set-Cookie', clearSessionCookie())
      return next()
    }

    const userResult = await query(`SELECT ${USER_WITH_GOOGLE} FROM users WHERE id = $1`, [
      parsed.userId,
    ])
    const user = userResult.rows[0]
    if (!user) {
      await query('DELETE FROM sessions WHERE id = $1', [parsed.sessionId])
      res.setHeader('Set-Cookie', clearSessionCookie())
      return next()
    }

    if (user.role === 'admin') {
      // A member cookie issued before the split must not grant member access.
      await query('DELETE FROM sessions WHERE id = $1', [parsed.sessionId])
      res.setHeader('Set-Cookie', clearSessionCookie())
      return next()
    }

    req.user = user
    req.sessionId = session.id
    next()
  } catch (error) {
    next(error)
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return fail(res, 401, 'Please sign in to continue.')
  next()
}

// Express 5 forwards rejected promises, but wrapping keeps the intent obvious
// and works the same if a handler is ever called directly.
const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next)

export function createApp() {
  const app = express()

  app.disable('x-powered-by')
  if (config.trustProxy) app.set('trust proxy', 1)

  // The JSON body carries base64 media, so give it room for the decoded cap
  // plus inflation and metadata. Vercel rejects anything over ~4.5 MB before
  // Express sees it, hence the lower ceiling there.
  const jsonLimit = Math.min(
    Math.ceil((config.maxUploadBytes * 4) / 3) + 512 * 1024,
    config.isServerless ? 4 * 1024 * 1024 : 12 * 1024 * 1024,
  )
  app.use(express.json({ limit: jsonLimit }))
  const adminApi = createAdminRouter()
  app.use('/admin/api', adminApi)
  // If the host hands the function a rewritten path (Vercel rewrites
  // /admin/api/* to this app's /api prefix), the console API must still be
  // reachable. Same router, same session and CSRF checks.
  if (config.isServerless) app.use('/api/admin', adminApi)
  app.use(loadSession)
  // Legacy attachments from before media moved into Postgres. A serverless
  // filesystem has no such directory; the static middleware just 404s.
  app.use('/uploads', express.static(uploadDir, { index: false, maxAge: '1d', immutable: true }))

  const loginLimiter = createRateLimiter({
    name: 'login',
    ...config.rateLimit.login,
  })
  const registerLimiter = createRateLimiter({
    name: 'register',
    ...config.rateLimit.register,
  })
  const writeLimiter = createRateLimiter({
    name: 'write',
    ...config.rateLimit.write,
  })
  const uploadLimiter = createRateLimiter({
    name: 'upload',
    ...config.rateLimit.upload,
  })
  const oauthLimiter = createRateLimiter({
    name: 'oauth',
    windowMs: 15 * 60 * 1000,
    max: 30,
  })

  // ---------- Health ----------

  // ---------- Public config ----------

  app.get('/api/config', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300')
    res.json({
      maxUploadBytes: config.maxUploadBytes,
      maxProfileBytes: config.maxProfileBytes,
      mediaStorage: config.mediaStorage,
      media: {
        multipartThresholdBytes: config.media.multipartThresholdBytes,
        multipartChunkBytes: config.media.multipartChunkBytes,
        uploadConcurrency: config.media.uploadConcurrency,
        maxAttachments: config.media.maxAttachments,
      },
      uploadUrls: {
        authorize: '/api/uploads',
        sign: '/api/uploads/sign',
      },
    })
  })

  // ---------- Media ----------

  // Upload authorization, Uppy multipart signing, completion verification and
  // media delivery (302 to object storage, or legacy BYTEA bytes).
  registerMediaRoutes(app, { route, requireAuth, uploadLimiter })

  app.get('/api/health', route(async (_req, res) => {
    let database = 'ok'
    try {
      await query('SELECT 1 AS ok')
    } catch {
      database = 'unavailable'
    }

    res.status(database === 'ok' ? 200 : 503).json({
      status: database === 'ok' ? 'ok' : 'degraded',
      service: 'uniexpert-api',
      database,
      uptime: Math.round(process.uptime()),
    })
  }))

  // ---------- Auth ----------

  app.post('/api/auth/register', registerLimiter, route(async (req, res) => {
    const body = req.body ?? {}
    const cleanName = asString(body.name).trim()
    const cleanEmail = normalizeEmail(body.email)
    const password = asString(body.password)
    const role = body.role ?? 'student'
    const department = asString(body.department).trim()
    const registrationNumber = asString(body.registrationNumber).trim()
    const studyYear = asString(body.studyYear).trim()
    const cleanHeadline = asString(body.headline).trim()
    const cleanExpertise = asString(body.expertise).trim()

    if (cleanName.length < 2) return fail(res, 400, 'Tell us your full name.')
    if (cleanName.length > 80) {
      return fail(res, 400, 'Keep your name under 80 characters.')
    }
    if (!cleanEmail || cleanEmail.length > 254 || !EMAIL_RE.test(cleanEmail)) {
      return fail(res, 400, 'That email looks off.')
    }
    if (password.length < 8) {
      return fail(res, 400, 'Use at least 8 characters for your password.')
    }
    if (password.length > 200) {
      return fail(res, 400, 'Keep your password under 200 characters.')
    }
    if (typeof role !== 'string' || !ROLES.includes(role)) {
      return fail(res, 400, 'Pick a valid account role.')
    }
    if (department && !REGISTRATION_DEPARTMENTS.includes(department)) {
      return fail(res, 400, 'Pick a department from the list.')
    }
    if (registrationNumber.length > 80) {
      return fail(res, 400, 'Keep your registration number under 80 characters.')
    }
    if (studyYear) {
      const session = /^(\d{4})-(\d{2})$/.exec(studyYear)
      const startYear = session ? Number(session[1]) : 0
      const endYear = session ? String((startYear + 1) % 100).padStart(2, '0') : ''
      if (
        !session ||
        startYear < 1921 ||
        startYear > new Date().getFullYear() ||
        session[2] !== endYear
      ) {
        return fail(res, 400, 'Pick a valid University of Dhaka session.')
      }
    }
    if (cleanHeadline.length > 120) {
      return fail(res, 400, 'Keep your headline under 120 characters.')
    }
    if (cleanExpertise.length > 200) {
      return fail(res, 400, 'Keep your expertise under 200 characters.')
    }

    // Mentor applications need something to show the verification team.
    if (role === 'expert') {
      if (cleanHeadline.length < 4) {
        return fail(res, 400, 'Add a short headline for your mentor profile.')
      }
      if (cleanExpertise.length < 3) {
        return fail(res, 400, 'List at least one area of expertise.')
      }
    }

    const campus = campusFromEmail(cleanEmail)
    if (!campus) {
      return fail(
        res,
        400,
        'Enter a valid email address.',
      )
    }

    const existing = await query('SELECT id FROM users WHERE email = $1', [
      cleanEmail,
    ])
    if (existing.rows[0]) {
      return fail(res, 409, 'That email is already registered.')
    }

    if (registrationNumber) {
      const regExists = await query(
        'SELECT id FROM users WHERE LOWER(registration_number) = LOWER($1) LIMIT 1',
        [registrationNumber],
      )
      if (regExists.rows[0]) {
        return fail(res, 409, 'That registration number is already registered.')
      }
    }

    const enforceOtp =
      process.env.REQUIRE_REGISTER_OTP === '1' ||
      (process.env.NODE_ENV !== 'test' && process.env.RATE_LIMIT_DISABLED !== '1')
    if (enforceOtp) {
      const otpCheck = await query(
        `SELECT id FROM otp_codes
         WHERE LOWER(email) = $1
           AND purpose = 'register'
           AND consumed_at IS NOT NULL
           AND created_at > NOW() - interval '30 minutes'
         ORDER BY created_at DESC LIMIT 1`,
        [cleanEmail],
      )
      if (!otpCheck.rows[0]) {
        return fail(res, 403, 'Please verify your email with the 6-digit OTP code before creating an account.')
      }
    }

    // Student, faculty, and alumni accounts are verified automatically.
    // Legacy expert accounts need an admin to confirm their credentials.
    const status = role === 'expert' ? 'pending' : 'verified'

    const cleanInterests = Array.isArray(body.interests)
      ? [...new Set(body.interests.map((v) => asString(v).trim()).filter(Boolean))].slice(0, 12)
      : []
    const extraProfileData = {}
    if (body.graduationYear) extraProfileData.graduationYear = asString(body.graduationYear).trim().slice(0, 16)
    if (body.currentJob) extraProfileData.currentDesignation = asString(body.currentJob).trim().slice(0, 120)
    if (body.openToHelp === true) extraProfileData.mentorship = { enabled: true, days: [], freeTime: '' }
    const expertiseTagSlugs = cleanTagList(body.expertiseTags)

    const result = await transaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO users
           (name, email, password_hash, role, campus, headline, expertise,
            department, registration_number, study_year, interests, profile_data, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          cleanName,
          cleanEmail,
          hashPassword(password),
          role,
          campus,
          cleanHeadline || null,
          cleanExpertise || expertiseTagSlugs.join(', ') || null,
          department || null,
          registrationNumber || null,
          studyYear || null,
          cleanInterests,
          JSON.stringify(extraProfileData),
          status,
        ],
      )
      const user = inserted.rows[0]
      if (role === 'alumni' && expertiseTagSlugs.length > 0) {
        for (const slug of expertiseTagSlugs) {
          const tagRow = await client.query('SELECT id FROM tags WHERE slug = $1 LIMIT 1', [slug])
          if (tagRow.rows[0]) {
            await client.query(
              `INSERT INTO user_expertise_tags (user_id, tag_id, status) VALUES ($1, $2, 'pending') ON CONFLICT DO NOTHING`,
              [user.id, tagRow.rows[0].id],
            )
          }
        }
      }
      const session = await issueSession(client, user.id, true)
      return { user, cookie: session.cookie }
    })

    res.setHeader('Set-Cookie', result.cookie)
    res.status(201).json({ user: privateUser(result.user) })
  }))

  app.post('/api/auth/login', loginLimiter, route(async (req, res) => {
    const body = req.body ?? {}
    const email = normalizeEmail(body.email)
    const password = asString(body.password)

    if (!email || email.length > 254 || !password || password.length > 200) {
      return fail(res, 401, 'Wrong email or password — try again.')
    }

    const { rows } = await query(`SELECT ${USER_WITH_GOOGLE} FROM users WHERE email = $1`, [
      email,
    ])
    const user = rows[0]
    if (user && user.role !== 'admin' && user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      const mins = Math.max(1, Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 60000))
      return fail(res, 429, `Too many failed attempts. Account locked for ${mins} minute(s).`)
    }

    // Admin accounts have no place in the member app; they sign in at /admin
    // and get a different cookie. Same generic error so nothing leaks.
    if (
      !user ||
      user.role === 'admin' ||
      !verifyPassword(password, user.password_hash)
    ) {
      if (user && user.role !== 'admin') {
        const nextAttempts = (user.failed_login_attempts || 0) + 1
        if (nextAttempts >= 5) {
          await query(
            `UPDATE users SET failed_login_attempts = 0, locked_until = NOW() + interval '15 minutes' WHERE id = $1`,
            [user.id],
          )
        } else {
          await query(
            `UPDATE users SET failed_login_attempts = $1 WHERE id = $2`,
            [nextAttempts, user.id],
          )
        }
      }
      return fail(res, 401, 'Wrong email or password — try again.')
    }

    if (user.failed_login_attempts > 0 || user.locked_until) {
      await query(
        `UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1`,
        [user.id],
      )
    }

    // "Remember me" controls whether the cookie outlives the browser session.
    const remember = body.remember !== false
    const { cookie } = await transaction((client) =>
      issueSession(client, user.id, remember),
    )

    res.setHeader('Set-Cookie', cookie)
    res.json({ user: privateUser(user) })
  }))

  app.post('/api/auth/logout', route(async (req, res) => {
    if (req.sessionId) {
      await query('DELETE FROM sessions WHERE id = $1', [req.sessionId])
    }
    res.setHeader('Set-Cookie', clearSessionCookie())
    res.json({ ok: true })
  }))

  app.post('/api/auth/logout-all', requireAuth, route(async (req, res) => {
    await query('DELETE FROM sessions WHERE user_id = $1', [req.user.id])
    res.setHeader('Set-Cookie', clearSessionCookie())
    res.json({ ok: true })
  }))

  app.post('/api/auth/change-password', loginLimiter, requireAuth, route(async (req, res) => {
    const currentPassword = asString(req.body?.currentPassword)
    const newPassword = asString(req.body?.newPassword)
    if (!currentPassword || !verifyPassword(currentPassword, req.user.password_hash)) {
      return fail(res, 401, 'Current password is incorrect.')
    }
    if (newPassword.length < 8 || newPassword.length > 200) {
      return fail(res, 400, 'New password must be 8–200 characters.')
    }
    await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [
      hashPassword(newPassword),
      req.user.id,
    ])
    await query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [
      req.user.id,
      req.sessionId,
    ])
    res.json({ ok: true, message: 'Password changed and other sessions signed out.' })
  }))

  app.get('/api/auth/me', (req, res) => {
    if (!req.user) return fail(res, 401, 'Not signed in.')
    res.json({ user: privateUser(req.user) })
  })

  // ---------- Google (institutional Gmail) sign-in ----------
  //
  // Standard OIDC authorization-code flow with PKCE. The state, nonce and
  // verifier live in one short-lived signed cookie; everything the flow needs
  // is verified on the callback before a session is created.

  registerOtpRoutes(app, { route, authLimiter: loginLimiter })

  app.get('/api/auth/google/config', (_req, res) => {
    res.json({
      enabled: googleConfigured(),
      domains: config.google.allowedDomains,
    })
  })

  app.get('/api/auth/google/start', (req, res) => {
    if (!googleConfigured()) {
      return fail(res, 503, 'Google sign-in is not configured on this server.')
    }

    // A signed-in member can link Google to their existing account. The link
    // target travels inside the signed state cookie, never in the URL, so it
    // cannot be redirected at someone else's account.
    const linkUserId = req.user ? req.user.id : null
    if (linkUserId && req.user.role === 'admin') {
      return fail(res, 400, 'Admin accounts do not use Google sign-in.')
    }

    const flow = createOAuthState({ linkUserId })
    const target = authorizationUrl({
      state: flow.state,
      nonce: flow.nonce,
      challenge: flow.challenge,
    })

    res.setHeader('Set-Cookie', stateCookie(flow.cookieValue))
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.redirect(302, target)
  })

  app.get('/api/auth/google/callback', oauthLimiter, route(async (req, res) => {
    const failRedirect = (message) => {
      res.setHeader('Set-Cookie', clearStateCookie())
      const url = new URL('/', config.appOrigin)
      url.searchParams.set('authError', message)
      res.redirect(302, url.toString())
    }

    if (!googleConfigured()) {
      return failRedirect('Google sign-in is not configured.')
    }
    // Google reports a refusal here rather than at the token endpoint.
    if (req.query.error) {
      return failRedirect('Google sign-in was cancelled.')
    }

    const flow = readOAuthState(
      parseCookies(req.headers.cookie)[STATE_COOKIE],
    )
    const state = asString(req.query.state)
    const code = asString(req.query.code)
    if (!flow || !state || state !== flow.state || !code || code.length > 4096) {
      return failRedirect('That sign-in link has expired. Try again.')
    }

    let profile
    try {
      const tokens = await exchangeCode({ code, verifier: flow.verifier })
      const claims = await verifyIdToken(tokens.id_token, { nonce: flow.nonce })
      profile = claimsToProfile(claims)
    } catch (error) {
      console.warn(`[oauth] Google sign-in rejected: ${error.message}`)
      return failRedirect(error.message || 'Google sign-in failed.')
    }

    const linked = await query(
      'SELECT user_id FROM oauth_accounts WHERE provider = $1 AND subject = $2',
      ['google', profile.subject],
    )

    const googleEmailOwner = await query(
      'SELECT id FROM users WHERE email = $1',
      [profile.email],
    )

    let user = null

    if (linked.rows[0]) {
      // This Google account has signed in here before.
      const result = await query('SELECT * FROM users WHERE id = $1', [
        linked.rows[0].user_id,
      ])
      user = result.rows[0] || null
    } else if (flow.linkUserId) {
      // Explicit link from a signed-in member. The Google identity must belong
      // to that same address, so an account cannot be hijacked by linking a
      // different person's Google account to it.
      if (
        googleEmailOwner.rows[0] &&
        Number(googleEmailOwner.rows[0].id) !== Number(flow.linkUserId)
      ) {
        return failRedirect('That Gmail address belongs to another account.')
      }
      const result = await query('SELECT * FROM users WHERE id = $1', [
        flow.linkUserId,
      ])
      user = result.rows[0] || null
      if (!user || user.email.toLowerCase() !== profile.email) {
        return failRedirect('Sign in with the Gmail address on your profile.')
      }
      await query(
        `INSERT INTO oauth_accounts (provider, subject, user_id, email)
         VALUES ($1, $2, $3, $4)`,
        ['google', profile.subject, user.id, profile.email],
      )
    } else if (googleEmailOwner.rows[0]) {
      // An account with this address already exists but was not linked. Never
      // link automatically: whoever registered the address first would inherit
      // the Google sign-in, and a password account could be squatted on. Ask
      // the member to sign in with their password once, then link deliberately.
      return failRedirect(
        'An account with this email already exists. Sign in with your password, then link Google from your profile.',
      )
    } else {
      // First Google sign-in: create the account. Google has already verified
      // that the address belongs to the university domain, which is the same
      // assurance a password sign-up gets, so the account is usable straight
      // away — no admin queue for a student who never asked for one.
      const created = await query(
        `INSERT INTO users (name, email, password_hash, role, campus, status)
         VALUES ($1, $2, $3, 'student', $4, 'verified')
         RETURNING *`,
        [
          profile.name,
          profile.email,
          // A random unusable hash: Google members never sign in with a
          // password until they set one.
          hashPassword(randomBytes(32).toString('hex')),
          campusFromEmail(profile.email),
        ],
      )
      user = created.rows[0]
      await query(
        `INSERT INTO oauth_accounts (provider, subject, user_id, email)
         VALUES ($1, $2, $3, $4)`,
        ['google', profile.subject, user.id, profile.email],
      )
    }

    if (!user || user.role === 'admin') {
      return failRedirect('That Google account cannot sign in here.')
    }

    const { cookie } = await transaction((client) =>
      issueSession(client, user.id, true),
    )
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [
      user.id,
    ]).catch(() => {})

    res.setHeader('Set-Cookie', [cookie, clearStateCookie()])
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    // Deliberately no token in the URL: the session travels in an HttpOnly
    // cookie, and the landing page only needs a flag.
    const landing = flow.linkUserId ? '/?googleLinked=1' : '/?signedIn=1'
    res.redirect(302, `${config.appOrigin}${landing}`)
  }))

  app.put('/api/profile', requireAuth, route(async (req, res) => {
    const name = asString(req.body?.name).trim()
    const about = asString(req.body?.about).trim()
    const headline = asString(req.body?.headline).trim()
    const department = asString(req.body?.department).trim()
    const studyYear = asString(req.body?.studyYear).trim()
    const location = asString(req.body?.location).trim()
    const role = asString(req.body?.role).trim() || req.user.role
    const rawProfileData =
      req.body?.profileData && typeof req.body.profileData === 'object' && !Array.isArray(req.body.profileData)
        ? req.body.profileData
        : {}
    const profileData = cleanProfileData(rawProfileData)
    const interests = Array.isArray(req.body?.interests)
      ? [
          ...new Set(
            req.body.interests
              .map((value) => asString(value).trim())
              .filter(Boolean),
          ),
        ].slice(0, 40)
      : []

    if (name.length < 2 || name.length > 80) {
      return fail(res, 400, 'Keep your name between 2 and 80 characters.')
    }
    if (about.length > 1000 || headline.length > 160) {
      return fail(res, 400, 'Your bio or headline is too long.')
    }
    if (department.length > 100 || studyYear.length > 40 || location.length > 100) {
      return fail(res, 400, 'One of your profile details is too long.')
    }
    if (interests.some((interest) => interest.length > 40)) {
      return fail(res, 400, 'Keep each interest under 40 characters.')
    }
    if (!['student', 'alumni', 'faculty'].includes(role) && role !== req.user.role) {
      return fail(res, 400, 'Choose Student, Alumni, or Faculty.')
    }
    if (role !== req.user.role) {
      return fail(res, 409, 'Role changes need an appointment letter and admin approval. Submit a role change request instead.')
    }
    const canManageMentorship = ['alumni', 'faculty', 'expert'].includes(role) && req.user.status === 'verified'
    if (profileData.mentorship?.enabled) {
      if (!canManageMentorship) {
        return fail(res, 403, 'Only verified alumni, faculty, and experts can configure mentorship availability.')
      }
      const { startTime, endTime, freeTime, durationMinutes, modes, fixedDate, days } = profileData.mentorship
      const validRange =
        MENTORSHIP_TIME_RE.test(startTime) &&
        MENTORSHIP_TIME_RE.test(endTime) &&
        startTime < endTime
      const hasTimeFields = Boolean(startTime || endTime || fixedDate)
      if (fixedDate === null) return fail(res, 400, 'Choose a valid fixed date.')
      if (
        (!days.length && !fixedDate) ||
        (hasTimeFields ? !validRange : !freeTime)
      ) {
        return fail(res, 400, 'Choose at least one weekly day or a fixed date, and a valid time range.')
      }
      if (durationMinutes !== undefined) {
        const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
        if (!validRange || !Number.isInteger(durationMinutes) || durationMinutes < 5 || durationMinutes > 60 ||
            durationMinutes > minutes(endTime) - minutes(startTime)) {
          return fail(res, 400, 'Choose a session length from 5 to 60 minutes that fits your availability.')
        }
      }
      if (modes === null) return fail(res, 400, 'Select at least one mentorship communication mode.')
      if (validRange) delete profileData.mentorship.freeTime
    } else {
      delete profileData.mentorship
    }
    if (JSON.stringify(profileData).length > 45000) {
      return fail(res, 400, 'Your profile details are too large to save.')
    }

    // Profile and cover photos are uploaded first; the profile only saves a
    // reference to an owned, ready media row of the matching category.
    const hasProfilePhoto = Object.hasOwn(rawProfileData, 'profilePhoto')
    const hasCoverPhoto = Object.hasOwn(rawProfileData, 'coverPhoto')
    const photoUpdates = {}
    for (const [key, column, category, label] of [
      ['profilePhoto', 'profile_photo_id', 'profile', 'profile photo'],
      ['coverPhoto', 'cover_photo_id', 'cover', 'cover photo'],
    ]) {
      if (!Object.hasOwn(rawProfileData, key)) continue
      const value = rawProfileData[key]
      if (value == null || value === '') {
        photoUpdates[column] = null
        continue
      }
      const mediaId = mediaIdFromReference(value)
      const owned = mediaId
        ? await requireOwnedReadyMedia(req.user.id, mediaId, category)
        : null
      if (!owned) {
        return fail(res, 400, `Upload your ${label} again before saving your profile.`)
      }
      photoUpdates[column] = mediaId
    }

    const result = await transaction(async (db) => {
      const { rows: [previous] } = await db.query(
        'SELECT profile_data, mentorship_generated_on FROM users WHERE id = $1 FOR NO KEY UPDATE', [req.user.id],
      )
      const now = Date.now()
      // Keep a legacy inline photo (never exposed to clients) until the media
      // migration moves it, so editing the rest of the profile does not drop
      // a picture the member has not replaced yet.
      const savedData = { ...profileData }
      for (const [key, provided] of [
        ['profilePhoto', hasProfilePhoto],
        ['coverPhoto', hasCoverPhoto],
      ]) {
        const legacy = previous?.profile_data?.[key]
        if (!provided && typeof legacy === 'string' && legacy) savedData[key] = legacy
      }
      const settings = canManageMentorship ? profileData.mentorship : undefined
      if (settings?.fixedDate && settings.fixedDate !== previous?.profile_data?.mentorship?.fixedDate &&
          !profileScheduleForDate(settings, settings.fixedDate, now)) {
        return { error: 'Choose a fixed date within the next year with time for at least one future slot.' }
      }
      const { rows: [saved] } = await db.query(
        `UPDATE users
         SET name = $1, about = $2, headline = $3, department = $4, study_year = $5,
             location = $6, interests = $7, role = $8, profile_data = $9,
             profile_photo_id = CASE WHEN $11 THEN $12::uuid ELSE profile_photo_id END,
             cover_photo_id = CASE WHEN $13 THEN $14::uuid ELSE cover_photo_id END,
             updated_at = now()
         WHERE id = $10 RETURNING ${USER_WITH_GOOGLE}`,
        [
          name, about, headline, department, studyYear, location, interests, role, savedData, req.user.id,
          hasProfilePhoto, photoUpdates.profile_photo_id ?? null,
          hasCoverPhoto, photoUpdates.cover_photo_id ?? null,
        ],
      )
      if (previous?.profile_data?.mentorship || profileData.mentorship) {
        const date = campusDate(now)
        if (previous?.mentorship_generated_on !== date ||
            !isDeepStrictEqual(previous?.profile_data?.mentorship, settings)) {
          await syncProfileAvailability(db, req.user.id, settings, now)
          await db.query('UPDATE users SET mentorship_generated_on = $2 WHERE id = $1', [req.user.id, date])
        }
      }
      return { user: saved }
    })
    if (result.error) return fail(res, 400, result.error)
    res.json({ user: privateUser(result.user) })
  }))

  app.get('/api/role-change-requests/mine', requireAuth, route(async (req, res) => {
    const { rows } = await query(
      `SELECT id, previous_role AS "current_role", requested_role, evidence_name, status, created_at, reviewed_at
       FROM role_change_requests WHERE user_id = $1 ORDER BY id DESC LIMIT 1`,
      [req.user.id],
    )
    res.json({ request: rows[0] || null })
  }))

  app.post('/api/role-change-requests', writeLimiter, requireAuth, route(async (req, res) => {
    const requestedRole = asString(req.body?.requestedRole).trim()
    const evidenceName = asString(req.body?.evidence?.name).trim().slice(0, 120)
    const evidence = cleanDataUrl(req.body?.evidence?.data, ROLE_EVIDENCE_MIMES, 8_500_000)
    if (!ROLE_CHANGE_ROLES.has(requestedRole) || requestedRole === req.user.role) {
      return fail(res, 400, 'Choose a different Student, Alumni, or Faculty role.')
    }
    if (!evidence || !evidenceName) {
      return fail(res, 400, 'Attach an appointment letter or supporting PDF/image.')
    }
    const { rows } = await query(
      `INSERT INTO role_change_requests
         (user_id, previous_role, requested_role, evidence_data, evidence_name, evidence_mime)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id) WHERE status = 'pending' DO NOTHING
       RETURNING id, previous_role AS "current_role", requested_role, evidence_name, status, created_at, reviewed_at`,
      [req.user.id, req.user.role, requestedRole, evidence.data, evidenceName, evidence.mimeType],
    )
    if (!rows[0]) return fail(res, 409, 'You already have a role change request waiting for review.')
    res.status(201).json({ request: rows[0] })
  }))

  // ---------- Stats ----------

  app.get('/api/stats', route(async (_req, res) => {
    const { rows } = await query(`
      SELECT
        COUNT(*) FILTER (
          WHERE status = 'verified' AND (
            role = 'expert' OR (
              role IN ('alumni', 'faculty')
              AND profile_data->'mentorship'->>'enabled' = 'true'
            )
          )
        ) AS experts,
        COUNT(*) FILTER (WHERE role = 'student') AS students,
        COUNT(*) FILTER (WHERE status = 'pending') AS pending,
        COUNT(DISTINCT campus) AS campuses,
        (SELECT COUNT(*) FROM posts WHERE deleted_at IS NULL) AS posts,
        (SELECT COUNT(*) FROM requests) AS mentorships
      FROM users
    `)
    const row = rows[0]
    res.json({
      experts: row.experts,
      students: row.students,
      posts: row.posts,
      mentorships: row.mentorships,
      campuses: row.campuses,
      pending: row.pending,
    })
  }))

  // ---------- Experts ----------

  app.get('/api/experts', route(async (req, res) => {
    const q = asString(req.query.q).trim().toLowerCase().slice(0, 100)
    const { rows } = await query(
      `SELECT * FROM users
       WHERE status = 'verified'
         AND (
           role = 'expert'
           OR (
             role IN ('alumni', 'faculty')
             AND profile_data->'mentorship'->>'enabled' = 'true'
           )
         )
       ORDER BY name`,
    )

    const pendingByExpert = new Map()
    if (req.user) {
      const pending = await query(
        `SELECT r.id, r.expert_id, r.status FROM requests r
         LEFT JOIN mentorship_bookings b ON b.request_id = r.id
         LEFT JOIN mentorship_slots s ON s.id = b.slot_id
         WHERE r.student_id = $1 AND r.status = 'pending' AND (s.id IS NULL OR s.starts_at > clock_timestamp())`,
        [req.user.id],
      )
      for (const row of pending.rows) {
        pendingByExpert.set(row.expert_id, { id: row.id, status: row.status })
      }
    }

    const experts = rows
      .filter((row) => {
        if (!q) return true
        return [row.name, row.campus, row.headline, row.expertise]
          .filter(Boolean)
          .some((field) => field.toLowerCase().includes(q))
      })
      .map((row) => ({
        ...publicUser(row),
        openRequest: pendingByExpert.get(row.id) ?? null,
      }))

    res.json({ experts })
  }))

  // ---------- Domains & Tags ----------

  registerTagRoutes(app, { route, requireAuth, writeLimiter })

  // ---------- Help Q&A System ----------

  registerHelpRoutes(app, { route, requireAuth, writeLimiter })
  registerNotificationAndReportRoutes(app, { route, requireAuth, writeLimiter })
  registerBookmarkRoutes(app, { route, requireAuth, writeLimiter })
  registerGroupRoutes(app, { route, requireAuth, writeLimiter })
  registerEventRoutes(app, { route, requireAuth, writeLimiter })
  registerPeopleRoutes(app, { route, requireAuth, publicUser })
  registerAccountRoutes(app, {
    route,
    requireAuth,
    loginLimiter,
    loadPrivateUser: async (id) =>
      privateUser((await query(`SELECT ${USER_WITH_GOOGLE} FROM users WHERE id = $1`, [id])).rows[0]),
  })
  registerMessagingRoutes(app, { route, requireAuth, writeLimiter, publicUser })

  // ---------- Posts ----------

  app.get('/api/posts', route(async (req, res) => {
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 25))
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0)
    const rows = await listPosts(req.user?.id, { limit: limit + 1, offset })
    const hasMore = rows.length > limit
    res.json({
      posts: hasMore ? rows.slice(0, limit) : rows,
      hasMore,
      nextOffset: hasMore ? offset + limit : null,
    })
  }))

  // The member's own activity: their campus posts (paginated) plus overall
  // counts for posts, likes and replies received.
  app.get('/api/activity', requireAuth, route(async (req, res) => {
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 25))
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0)
    const rows = await listPosts(req.user.id, {
      authorId: req.user.id,
      limit: limit + 1,
      offset,
    })
    const { rows: statsRows } = await query(
      `SELECT COUNT(*)::int AS posts,
              COALESCE(SUM(p.like_count), 0)::int AS likes,
              (SELECT COUNT(*)::int
                 FROM post_comments c
                 JOIN posts p2 ON p2.id = c.post_id
                WHERE p2.author_id = $1
                  AND p2.deleted_at IS NULL
                  AND p2.group_id IS NULL
                  AND c.deleted_at IS NULL) AS replies,
              COUNT(*) FILTER (
                WHERE jsonb_array_length(COALESCE(p.media, '[]'::jsonb)) > 0
              )::int AS media_posts
         FROM posts p
        WHERE p.author_id = $1
          AND p.deleted_at IS NULL
          AND p.group_id IS NULL`,
      [req.user.id],
    )
    const hasMore = rows.length > limit
    res.json({
      posts: hasMore ? rows.slice(0, limit) : rows,
      hasMore,
      nextOffset: hasMore ? offset + limit : null,
      stats: statsRows[0],
    })
  }))

  app.get('/api/search', route(async (req, res) => {
    const q = asString(req.query.q).trim().toLowerCase()
    if (q.length < 2) {
      return res.json({ posts: [], questions: [], tags: [], people: [] })
    }
    const like = `%${q}%`
    const [postsRes, questionsRes, tagsRes, peopleRes] = await Promise.all([
      query(
        `SELECT p.id, p.body, p.tag, p.domain, p.created_at, u.name AS author_name
         FROM posts p
         JOIN users u ON u.id = p.author_id
         WHERE p.deleted_at IS NULL AND p.group_id IS NULL
           AND (LOWER(p.body) LIKE $1 OR LOWER(COALESCE(p.tag, '')) LIKE $1 OR LOWER(u.name) LIKE $1)
         ORDER BY p.id DESC LIMIT 10`,
        [like],
      ),
      query(
        `SELECT id, title, domain, status, created_at
         FROM help_questions
         WHERE LOWER(title) LIKE $1 OR LOWER(description) LIKE $1
         ORDER BY id DESC LIMIT 10`,
        [like],
      ),
      query(
        `SELECT id, slug, label, domain, status
         FROM tags
         WHERE (LOWER(slug) LIKE $1 OR LOWER(label) LIKE $1)
           AND (status = 'approved' OR created_by = $2)
         ORDER BY slug ASC LIMIT 10`,
        [like, req.user?.id ?? -1],
      ),
      query(
        `SELECT id, name, role, department, headline, campus
         FROM users
         WHERE role <> 'admin' AND (LOWER(name) LIKE $1 OR LOWER(COALESCE(department, '')) LIKE $1 OR LOWER(COALESCE(headline, '')) LIKE $1)
         ORDER BY name ASC LIMIT 10`,
        [like],
      ),
    ])
    res.json({
      posts: postsRes.rows,
      questions: questionsRes.rows,
      tags: tagsRes.rows,
      people: peopleRes.rows,
    })
  }))

  app.post('/api/posts', writeLimiter, requireAuth, route(async (req, res) => {
    const body = asString(req.body?.body).trim()
    const tag =
      asString(req.body?.tag).trim().slice(0, 24) || 'General'
    const rawDomain = asString(req.body?.domain).trim().toLowerCase()
    const domain = DOMAIN_IDS.has(rawDomain) ? rawDomain : null
    const tagSlugs = cleanTagList(req.body?.tags)
    const media = cleanPostMedia(req.body?.media || [])

    if (media === null) return fail(res, 400, 'Attach up to four uploaded files. Upload files before posting.')
    if (body.length < 3 && media.length === 0) return fail(res, 400, 'Write a caption or add an attachment.')
    if (body.length > 600) {
      return fail(res, 400, 'Keep posts under 600 characters.')
    }

    const persisted = await persistPostMedia(media, req.user.id)
    if (persisted.error) return fail(res, persisted.status || 400, persisted.error)
    const storedMedia = persisted.media

    const inserted = await query(
      'INSERT INTO posts (author_id, body, tag, domain, media) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [req.user.id, body, tag, domain, JSON.stringify(storedMedia)],
    )
    if (tagSlugs.length > 0 && inserted.rows[0]?.id) {
      await attachTagsToPost(inserted.rows[0].id, domain, tagSlugs, req.user.id)
      await notifyTagFollowers(inserted.rows[0].id, req.user.id, req.user.name)
    }
    res.status(201).json({ posts: await listPosts(req.user.id) })
  }))

  app.put('/api/posts/:id', requireAuth, route(async (req, res) => {
    const postId = parseId(req.params.id)
    const body = asString(req.body?.body).trim()
    if (!postId) return fail(res, 400, 'That post id is invalid.')
    if (body.length > 600) return fail(res, 400, 'Keep posts under 600 characters.')
    const post = await loadVisiblePost(postId, req.user.id)
    if (!post) return fail(res, 404, 'That post no longer exists.')
    if (post.author_id !== req.user.id && req.user.role !== 'admin') {
      return fail(res, 403, 'You can only edit your own posts.')
    }
    if (body.length < 3 && !post.media?.length) return fail(res, 400, 'Write at least 3 characters.')
    await query('UPDATE posts SET body = $1, updated_at = now() WHERE id = $2', [body, postId])
    res.json({ posts: await listPostsFor(post, req.user.id) })
  }))

  app.post('/api/posts/:id/like', requireAuth, route(async (req, res) => {
    const postId = parseId(req.params.id)
    if (!postId) return fail(res, 400, 'That post id is invalid.')
    const visible = await loadVisiblePost(postId, req.user.id)
    if (!visible) return fail(res, 404, 'That post no longer exists.')

    const result = await transaction(async (client) => {
      const post = await client.query(
        'SELECT id, author_id FROM posts WHERE id = $1 FOR UPDATE',
        [postId],
      )
      if (!post.rows[0]) return null

      // Toggle: removing the reaction clears the row, adding it stores one.
      const removed = await client.query(
        `DELETE FROM post_reactions WHERE post_id = $1 AND user_id = $2`,
        [postId, req.user.id],
      )
      const added = removed.rowCount === 0
      if (added) {
        await client.query(
          'INSERT INTO post_reactions (post_id, user_id) VALUES ($1, $2)',
          [postId, req.user.id],
        )
      }

      // The counter lives on the post row, updated in the same transaction so
      // readers never see a stale count.
      const counts = await client.query(
        `UPDATE posts SET like_count = (
           SELECT COUNT(*)::int FROM post_reactions WHERE post_id = $1
         ) WHERE id = $1 RETURNING id`,
        [postId],
      )
      return counts.rows[0] ? { added, authorId: post.rows[0].author_id } : null
    })

    if (!result) return fail(res, 404, 'That post no longer exists.')
    if (result.added && result.authorId !== req.user.id) {
      await createNotification({
        userId: result.authorId,
        kind: 'post_like',
        subjectId: postId,
        payload: { actorName: req.user.name },
      })
    }
    res.json({ posts: await listPostsFor(visible, req.user.id) })
  }))

  // A single post, for shared #post-<id> links. Group posts only for members.
  app.get('/api/posts/:id', route(async (req, res) => {
    const postId = parseId(req.params.id)
    if (!postId) return fail(res, 400, 'That post id is invalid.')
    const post = await getVisiblePost(postId, req.user?.id)
    if (!post) return fail(res, 404, 'That post no longer exists or is not visible to you.')
    res.json({ post })
  }))

  app.get('/api/posts/:id/comments', route(async (req, res) => {
    const postId = parseId(req.params.id)
    if (!postId) return fail(res, 400, 'That post id is invalid.')

    if (!(await loadVisiblePost(postId, req.user?.id))) {
      return fail(res, 404, 'That post no longer exists.')
    }
    res.json({ comments: await listComments(postId) })
  }))

  app.post('/api/posts/:id/comments', writeLimiter, requireAuth, route(async (req, res) => {
    const postId = parseId(req.params.id)
    if (!postId) return fail(res, 400, 'That post id is invalid.')

    const body = asString(req.body?.body).trim()
    if (body.length < 2) return fail(res, 400, 'Write a reply first.')
    if (body.length > 400) {
      return fail(res, 400, 'Keep replies under 400 characters.')
    }

    const visiblePost = await loadVisiblePost(postId, req.user.id)
    if (!visiblePost) {
      return fail(res, 404, 'That post no longer exists.')
    }

    await transaction(async (client) => {
      await client.query(
        'INSERT INTO post_comments (post_id, author_id, body) VALUES ($1, $2, $3)',
        [postId, req.user.id, body],
      )
      await client.query(
        `UPDATE posts SET comment_count = (
           SELECT COUNT(*)::int FROM post_comments
           WHERE post_id = $1 AND deleted_at IS NULL
         ) WHERE id = $1`,
        [postId],
      )
    })

    if (visiblePost.author_id !== req.user.id) {
      await createNotification({
        userId: visiblePost.author_id,
        kind: 'post_comment',
        subjectId: postId,
        payload: { actorName: req.user.name },
      })
    }
    res.status(201).json({ comments: await listComments(postId) })
  }))

  app.delete('/api/posts/:id', requireAuth, route(async (req, res) => {
    const postId = parseId(req.params.id)
    if (!postId) return fail(res, 400, 'That post id is invalid.')

    const post = await loadVisiblePost(postId, req.user.id)
    if (!post) return fail(res, 404, 'That post no longer exists.')
    if (post.author_id !== req.user.id && req.user.role !== 'admin') {
      return fail(res, 403, 'You can only delete your own posts.')
    }

    // Soft delete keeps comment threads and reports intact.
    await query('UPDATE posts SET deleted_at = now() WHERE id = $1', [postId])
    res.json({ posts: await listPostsFor(post, req.user.id) })
  }))

  // ---------- Mentorship ----------

  registerMentorshipRoutes(app, { route, requireAuth, writeLimiter })

  registerMentorshipRequestRoutes(app, { route, requireAuth, writeLimiter })

  // ---------- Admin console static files (production) ----------

  attachAdminStatic(app)

  // ---------- Static build (production) ----------

  const distDir = fileURLToPath(new URL('../dist/', import.meta.url))
  if (!config.isServerless && existsSync(join(distDir, 'index.html'))) {
    app.use(express.static(distDir))
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) return next()
      res.sendFile(join(distDir, 'index.html'))
    })
  }

  app.use((req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.path}` })
  })

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)

    if (error?.type === 'entity.parse.failed') {
      return fail(res, 400, 'Send a valid JSON body.')
    }
    if (error?.type === 'entity.too.large') {
      return fail(res, 413, 'That request is too large.')
    }
    if (error instanceof URIError) {
      return fail(res, 400, 'The request address is malformed.')
    }
    if (error instanceof MediaError || (error?.expose && error?.status)) {
      return fail(res, error.status || 400, error.message || 'That request was not valid.')
    }

    // Translate database constraint violations without exposing SQL details.
    if (error?.code === '23505') {
      return fail(res, 409, 'That record already exists.')
    }
    if (error?.code === '23503') {
      return fail(
        res,
        409,
        'That action references something that no longer exists.',
      )
    }
    if (error?.code === '23514') {
      return fail(res, 400, 'That value is not allowed.')
    }

    console.error(
      `[api] Unhandled error for ${req.method} ${req.originalUrl}`,
      error,
    )
    return fail(res, 500, 'Something went wrong on our end.')
  })

  return app
}
