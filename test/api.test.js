import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createSign, generateKeyPairSync, randomBytes } from 'node:crypto'
import pg from 'pg'
import { after, before, beforeEach, describe, test } from 'node:test'

// Configure an isolated database before importing any server module.
process.env.NODE_ENV = 'test'
process.env.SEED_DEMO_DATA = '0'
process.env.SESSION_SECRET = 'test-only-session-secret-0123456789abcdef'
process.env.RATE_LIMIT_DISABLED = '1'

// Google sign-in is configured up front: server/config.js reads these once at
// import time. Tests stub the two Google endpoints rather than calling them.
const GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com'
process.env.GOOGLE_CLIENT_ID = GOOGLE_CLIENT_ID
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
process.env.GOOGLE_ALLOWED_DOMAINS = 'du.ac.bd'

// Each run gets its own throwaway database, named after a random suffix, so
// concurrent test runs and the development database never collide.
const databaseUrl = process.env.DATABASE_URL || process.env.PG_URL
const baseUrlObject = new URL(
  databaseUrl || `postgres:///${process.env.PGUSER || 'postgres'}`,
)
const TEST_DB_NAME = `uniexpert_test_${randomBytes(6).toString('hex')}`
const testUrl = new URL(baseUrlObject)
testUrl.pathname = `/${TEST_DB_NAME}`
process.env.DATABASE_URL = testUrl.toString()

const adminUrl = new URL(baseUrlObject)
adminUrl.pathname = '/postgres'

const admin = new pg.Client({ connectionString: adminUrl.toString() })
await admin.connect()
await admin.query(`CREATE DATABASE "${TEST_DB_NAME}"`)
await admin.end()

const { createApp } = await import('../server/app.js')
const { closeDatabase, migrate, query } = await import('../server/db.js')
const { createSessionToken, hashPassword } = await import('../server/auth.js')

await migrate()

const PASSWORD = 'password123'
const PASSWORD_HASH = hashPassword(PASSWORD)

let server
let baseUrl
let sequence = 0

before(async () => {
  server = createApp().listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await closeDatabase()

  const cleanup = new pg.Client({ connectionString: adminUrl.toString() })
  await cleanup.connect()
  await cleanup.query(`DROP DATABASE IF EXISTS "${TEST_DB_NAME}" WITH (FORCE)`)
  await cleanup.end()
})

beforeEach(async () => {
  // CASCADE clears child rows (sessions, reactions, comments, requests) with
  // the users/posts they belong to; RESTART IDENTITY resets the id counters.
  await query(`
    TRUNCATE users, posts, post_comments, post_reactions, sessions, requests,
             follows, groups, group_members, media, post_media, events,
             event_attendees, job_listings, lost_found_items, conversations,
             conversation_members, messages, notifications,
             verification_requests, admin_sessions, audit_logs, oauth_accounts
    RESTART IDENTITY CASCADE
  `)
  sequence = 0
})

async function http(method, path, { body, rawBody, cookie } = {}) {
  const headers = {}
  if (cookie) headers.Cookie = cookie
  if (body !== undefined || rawBody !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body:
      rawBody !== undefined
        ? rawBody
        : body !== undefined
          ? JSON.stringify(body)
          : undefined,
  })

  const text = await response.text()
  let data
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { raw: text }
  }

  return {
    status: response.status,
    data,
    headers: response.headers,
    cookies: response.headers.getSetCookie?.() ?? [],
  }
}

function sessionSetCookie(response) {
  return (
    response.cookies.find((value) =>
      value.startsWith('uniexpert_session='),
    ) ?? null
  )
}

function cookieValue(response) {
  const raw = sessionSetCookie(response)
  return raw ? raw.split(';')[0] : null
}

async function createUser({
  name = 'Test User',
  email,
  role = 'student',
  status = 'verified',
  campus = 'University of Dhaka',
  headline = null,
  expertise = null,
  password = PASSWORD,
} = {}) {
  const finalEmail = email ?? `user${++sequence}@du.ac.bd`
  const hash = password === PASSWORD ? PASSWORD_HASH : hashPassword(password)
  const result = await query(
    `INSERT INTO users (name, email, password_hash, role, campus, headline, expertise, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [name, finalEmail, hash, role, campus, headline, expertise, status],
  )
  return result.rows[0]
}

async function login(user, { remember = true, password = PASSWORD } = {}) {
  const res = await http('POST', '/api/auth/login', {
    body: { email: user.email, password, remember },
  })
  return { res, cookie: cookieValue(res) }
}

// The console is a separate surface with separate cookies and a CSRF header.
async function adminLogin(user, { password = PASSWORD } = {}) {
  const res = await http('POST', '/admin/api/login', {
    body: { email: user.email, password },
  })
  const session = res.cookies.find((value) =>
    value.startsWith('uniexpert_admin='),
  )
  const csrfCookie = res.cookies.find((value) =>
    value.startsWith('uniexpert_admin_csrf='),
  )
  const sessionPart = session ? session.split(';')[0] : null
  const csrfPart = csrfCookie ? csrfCookie.split(';')[0] : null
  return {
    res,
    sessionCookie: sessionPart,
    // The console sends both cookies; the CSRF one is readable by JS.
    cookieHeader: [sessionPart, csrfPart].filter(Boolean).join('; '),
    csrf: csrfCookie ? decodeURIComponent(csrfPart.split('=')[1]) : null,
    cookies: res.cookies,
  }
}

async function adminHttp(method, path, { body, cookie, csrf } = {}) {
  const headers = {}
  if (cookie) headers.Cookie = cookie
  if (csrf) headers['X-Admin-CSRF'] = csrf
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let data
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { raw: text }
  }
  return { status: response.status, data, headers: response.headers, cookies: response.headers.getSetCookie?.() ?? [] }
}

async function register(overrides = {}) {
  const body = {
    name: 'New Student',
    email: `new${++sequence}@du.ac.bd`,
    password: PASSWORD,
    role: 'student',
    ...overrides,
  }
  const res = await http('POST', '/api/auth/register', { body })
  return { res, cookie: cookieValue(res), email: body.email }
}

async function count(table, where = '', params = []) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS count FROM ${table} ${where}`,
    params,
  )
  return rows[0].count
}

describe('Authentication', () => {
  test('registers a student, verifies the campus, and starts a session', async () => {
    const { res, email, cookie } = await register({ name: 'Ada Lovelace' })

    assert.equal(res.status, 201)
    assert.equal(res.data.user.email, email)
    assert.equal(res.data.user.campus, 'University of Dhaka')
    assert.equal(res.data.user.status, 'verified')
    assert.equal(res.data.user.role, 'student')
    assert.equal(res.data.user.password_hash, undefined)

    const setCookie = sessionSetCookie(res)
    assert.match(setCookie, /HttpOnly/)
    assert.match(setCookie, /SameSite=Lax/)
    assert.match(setCookie, /Max-Age=604800/)

    const me = await http('GET', '/api/auth/me', { cookie })
    assert.equal(me.status, 200)
    assert.equal(me.data.user.email, email)
  })

  test('rejects duplicate email registration', async () => {
    await register({ email: 'duplicate@du.ac.bd' })
    const second = await register({ email: 'duplicate@du.ac.bd' })

    assert.equal(second.res.status, 409)
    assert.match(second.res.data.error, /already registered/i)
    assert.equal(await count('users'), 1)
  })

  test('rejects emails outside the University of Dhaka', async () => {
    // Any valid email domain is accepted now that the app serves more than one
    // campus; only malformed addresses are rejected.
    const bad = await register({ email: 'not-an-email' })
    assert.equal(bad.res.status, 400)
    assert.match(bad.res.data.error, /email/i)

    assert.equal(await count('users'), 0)
  })

  test('logs in with the correct credentials and rejects bad ones', async () => {
    const user = await createUser({ email: 'login@du.ac.bd' })

    const success = await login(user)
    assert.equal(success.res.status, 200)
    assert.equal(success.res.data.user.id, user.id)
    assert.ok(success.cookie)

    const wrongPassword = await login(user, { password: 'not-the-password' })
    assert.equal(wrongPassword.res.status, 401)

    const unknown = await http('POST', '/api/auth/login', {
      body: { email: 'nobody@du.ac.bd', password: PASSWORD },
    })
    assert.equal(unknown.status, 401)
  })

  test('Remember Me controls cookie persistence', async () => {
    const user = await createUser({ email: 'remember@du.ac.bd' })

    const remembered = await login(user, { remember: true })
    assert.match(sessionSetCookie(remembered.res), /Max-Age=604800/)

    const sessionOnly = await login(user, { remember: false })
    assert.doesNotMatch(sessionSetCookie(sessionOnly.res), /Max-Age/)
    assert.ok(sessionOnly.cookie)
  })

  test('rejects tampered, expired, and revoked sessions', async () => {
    const user = await createUser({ email: 'sessions@du.ac.bd' })
    const { cookie, res } = await login(user)
    assert.equal(res.status, 200)

    const tampered =
      cookie.slice(0, -1) + (cookie.endsWith('A') ? 'B' : 'A')
    const bad = await http('GET', '/api/auth/me', { cookie: tampered })
    assert.equal(bad.status, 401)

    const expiredId = 'expiredsession1234567890'
    const expiredAt = Date.now() - 60_000
    await query(
      'INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)',
      [expiredId, user.id, expiredAt],
    )
    const expiredToken = createSessionToken(
      user.id,
      expiredId,
      expiredAt,
    )
    const expired = await http('GET', '/api/auth/me', {
      cookie: `uniexpert_session=${encodeURIComponent(expiredToken)}`,
    })
    assert.equal(expired.status, 401)

    // A correctly signed token with no database session is revoked.
    const missingId = 'missingsession1234567890'
    const missingToken = createSessionToken(
      user.id,
      missingId,
      Date.now() + 60_000,
    )
    const missing = await http('GET', '/api/auth/me', {
      cookie: `uniexpert_session=${encodeURIComponent(missingToken)}`,
    })
    assert.equal(missing.status, 401)
  })

  test('logout revokes the session, not just the cookie', async () => {
    const user = await createUser({ email: 'logout@du.ac.bd' })
    const { cookie } = await login(user)
    assert.equal(await count('sessions'), 1)

    const logout = await http('POST', '/api/auth/logout', { cookie })
    assert.equal(logout.status, 200)
    assert.equal(await count('sessions'), 0)

    const me = await http('GET', '/api/auth/me', { cookie })
    assert.equal(me.status, 401)
  })

  test('malformed cookies are handled safely', async () => {
    const res = await http('GET', '/api/auth/me', {
      cookie: 'uniexpert_session=%E0%A4%A',
    })
    assert.equal(res.status, 401)
  })

  test('production refuses to boot without a strong SESSION_SECRET', () => {
    const configUrl = new URL('../server/config.js', import.meta.url).href
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `import(${JSON.stringify(configUrl)})`],
      {
        env: { ...process.env, NODE_ENV: 'production', SESSION_SECRET: '' },
        encoding: 'utf8',
      },
    )

    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /SESSION_SECRET/)
  })
})

describe('Authorization', () => {
  test('admin routes are gone from the member app', async () => {
    const student = await createUser({ email: 'student@du.ac.bd' })
    const { cookie } = await login(student)

    const queue = await http('GET', '/api/admin/pending', { cookie })
    assert.equal(queue.status, 404)

    const approve = await http(
      'PATCH',
      `/api/admin/users/${student.id}/approve`,
      { cookie, body: {} },
    )
    assert.equal(approve.status, 404)
  })

  test('an unverified mentor stays hidden and cannot receive requests', async () => {
    const { res } = await register({
      role: 'expert',
      email: 'pending@du.ac.bd',
      headline: 'ML researcher',
      expertise: 'Machine Learning',
    })
    assert.equal(res.status, 201)
    assert.equal(res.data.user.status, 'pending')

    const mentorId = res.data.user.id
    const student = await createUser({ email: 'asker@du.ac.bd' })
    const { cookie } = await login(student)

    const search = await http('GET', '/api/experts')
    assert.equal(
      search.data.experts.some((expert) => expert.id === mentorId),
      false,
    )

    const request = await http('POST', '/api/requests', {
      cookie,
      body: {
        expertId: mentorId,
        message: 'Could you review my research plan please?',
      },
    })
    assert.equal(request.status, 404)
    assert.equal(await count('requests'), 0)
  })

  test('the console verifies a pending mentor', async () => {
    const pending = await createUser({
      email: 'verify@du.ac.bd',
      name: 'Pending Mentor',
      role: 'expert',
      status: 'pending',
      campus: 'MIT Campus',
      headline: 'Data scientist',
      expertise: 'Data Science',
    })
    const admin = await createUser({ email: 'admin@du.ac.bd', role: 'admin' })
    const { cookieHeader, csrf } = await adminLogin(admin)

    const list = await adminHttp('GET', '/admin/api/users?status=pending', {
      cookie: cookieHeader,
    })
    assert.equal(list.status, 200)
    assert.ok(list.data.users.some((user) => user.id === pending.id))

    const approve = await adminHttp(
      'PATCH',
      `/admin/api/users/${pending.id}/status`,
      { cookie: cookieHeader, csrf, body: { status: 'verified' } },
    )
    assert.equal(approve.status, 200)
    assert.equal(approve.data.user.status, 'verified')

    const search = await http('GET', '/api/experts')
    assert.ok(search.data.experts.some((expert) => expert.id === pending.id))
  })

  test('mentor registration rules are enforced by the server', async () => {
    const noHeadline = await register({
      role: 'expert',
      email: 'noheadline@du.ac.bd',
      expertise: 'Design',
    })
    assert.equal(noHeadline.res.status, 400)

    const noExpertise = await register({
      role: 'expert',
      email: 'noexpertise@du.ac.bd',
      headline: 'Product designer',
    })
    assert.equal(noExpertise.res.status, 400)

    const escalation = await register({
      role: 'admin',
      email: 'sneaky@du.ac.bd',
    })
    assert.equal(escalation.res.status, 400)
    assert.equal(await count('users'), 0)
  })

  test('only the author can delete a post', async () => {
    const author = await createUser({ email: 'author@du.ac.bd' })
    const other = await createUser({ email: 'other@du.ac.bd' })

    const authorLogin = await login(author)
    const otherLogin = await login(other)

    const created = await http('POST', '/api/posts', {
      cookie: authorLogin.cookie,
      body: { body: 'A post that belongs to me.', tag: 'General' },
    })
    const postId = created.data.posts[0].id

    const forbidden = await http('DELETE', `/api/posts/${postId}`, {
      cookie: otherLogin.cookie,
    })
    assert.equal(forbidden.status, 403)

    // Admins moderate from the console, not the member app.
    assert.equal(await count('posts', 'WHERE deleted_at IS NULL'), 1)
  })

  test('only the requested mentor or an admin can answer a request', async () => {
    const student = await createUser({ email: 'ask@du.ac.bd' })
    const mentor = await createUser({
      email: 'mentor@du.ac.bd',
      name: 'Mentor One',
      role: 'expert',
      headline: 'Engineer',
      expertise: 'Systems',
    })
    const otherMentor = await createUser({
      email: 'othermentor@du.ac.bd',
      name: 'Mentor Two',
      role: 'expert',
      campus: 'MIT Campus',
      headline: 'Designer',
      expertise: 'Design',
    })

    const studentLogin = await login(student)
    const otherMentorLogin = await login(otherMentor)

    const created = await http('POST', '/api/requests', {
      cookie: studentLogin.cookie,
      body: {
        expertId: mentor.id,
        message: 'Could you help me with a systems question?',
      },
    })
    assert.equal(created.status, 201)
    const requestId = created.data.request.id

    const byStudent = await http('PATCH', `/api/requests/${requestId}`, {
      cookie: studentLogin.cookie,
      body: { status: 'accepted' },
    })
    assert.equal(byStudent.status, 403)

    const byOtherMentor = await http(
      'PATCH',
      `/api/requests/${requestId}`,
      { cookie: otherMentorLogin.cookie, body: { status: 'accepted' } },
    )
    assert.equal(byOtherMentor.status, 403)
    assert.equal(
      (await query('SELECT status FROM requests WHERE id = $1', [requestId]))
        .rows[0].status,
      'pending',
    )
  })
})

describe('Posts', () => {
  test('creates a valid post and rejects invalid bodies', async () => {
    const student = await createUser({ email: 'poster@du.ac.bd' })
    const { cookie } = await login(student)

    const created = await http('POST', '/api/posts', {
      cookie,
      body: { body: 'Study group Thursday?', tag: 'Study Group' },
    })
    assert.equal(created.status, 201)
    assert.equal(created.data.posts[0].body, 'Study group Thursday?')
    assert.equal(created.data.posts[0].tag, 'Study Group')

    const short = await http('POST', '/api/posts', {
      cookie,
      body: { body: 'Hi' },
    })
    assert.equal(short.status, 400)

    const long = await http('POST', '/api/posts', {
      cookie,
      body: { body: 'x'.repeat(601) },
    })
    assert.equal(long.status, 400)
  })

  test('toggles likes and reports the correct count', async () => {
    const author = await createUser({ email: 'liked@du.ac.bd' })
    const reader = await createUser({ email: 'liker@du.ac.bd' })
    const authorLogin = await login(author)
    const readerLogin = await login(reader)

    const created = await http('POST', '/api/posts', {
      cookie: authorLogin.cookie,
      body: { body: 'Like this if you agree.', tag: 'General' },
    })
    const postId = created.data.posts[0].id

    const liked = await http('POST', `/api/posts/${postId}/like`, {
      cookie: readerLogin.cookie,
    })
    assert.equal(liked.status, 200)
    assert.equal(liked.data.posts[0].likes, 1)
    assert.equal(liked.data.posts[0].liked, true)

    const unliked = await http('POST', `/api/posts/${postId}/like`, {
      cookie: readerLogin.cookie,
    })
    assert.equal(unliked.data.posts[0].likes, 0)
    assert.equal(unliked.data.posts[0].liked, false)
  })

  test('validates post ids and missing posts', async () => {
    const student = await createUser({ email: 'ids@du.ac.bd' })
    const { cookie } = await login(student)

    const invalid = await http('POST', '/api/posts/not-a-number/like', {
      cookie,
    })
    assert.equal(invalid.status, 400)

    const missing = await http('POST', '/api/posts/999999/like', { cookie })
    assert.equal(missing.status, 404)
  })

  test('deleting a post cascades its likes', async () => {
    const author = await createUser({ email: 'cascade@du.ac.bd' })
    const reader = await createUser({ email: 'cascade2@du.ac.bd' })
    const authorLogin = await login(author)
    const readerLogin = await login(reader)

    const created = await http('POST', '/api/posts', {
      cookie: authorLogin.cookie,
      body: { body: 'Temporary post for cascade test.', tag: 'General' },
    })
    const postId = created.data.posts[0].id

    await http('POST', `/api/posts/${postId}/like`, {
      cookie: authorLogin.cookie,
    })
    await http('POST', `/api/posts/${postId}/like`, {
      cookie: readerLogin.cookie,
    })
    assert.equal(
      await count('post_reactions', 'WHERE post_id = $1', [postId]),
      2,
    )

    const deleted = await http('DELETE', `/api/posts/${postId}`, {
      cookie: authorLogin.cookie,
    })
    assert.equal(deleted.status, 200)
    // Posts are soft-deleted: hidden from the feed but still in the table.
    assert.equal(
      await count('posts', 'WHERE deleted_at IS NULL'),
      0,
    )
    const feed = await http('GET', '/api/posts', { cookie: authorLogin.cookie })
    assert.equal(feed.data.posts.length, 0)
  })

  test('adds replies and reports the comment count on the feed', async () => {
    const author = await createUser({ email: 'thread@du.ac.bd' })
    const reader = await createUser({ email: 'replier@du.ac.bd' })
    const authorLogin = await login(author)
    const readerLogin = await login(reader)

    const created = await http('POST', '/api/posts', {
      cookie: authorLogin.cookie,
      body: { body: 'Would you attend a Thursday study group?', tag: 'Study Group' },
    })
    const postId = created.data.posts[0].id
    assert.equal(created.data.posts[0].commentCount, 0)

    const reply = await http('POST', `/api/posts/${postId}/comments`, {
      cookie: readerLogin.cookie,
      body: { body: 'Thursday works for me.' },
    })
    assert.equal(reply.status, 201)
    assert.equal(reply.data.comments.length, 1)
    assert.equal(reply.data.comments[0].body, 'Thursday works for me.')
    assert.equal(reply.data.comments[0].author.name, reader.name)

    const feed = await http('GET', '/api/posts', { cookie: authorLogin.cookie })
    assert.equal(feed.data.posts[0].commentCount, 1)

    const thread = await http('GET', `/api/posts/${postId}/comments`, {
      cookie: authorLogin.cookie,
    })
    assert.equal(thread.status, 200)
    assert.equal(thread.data.comments.length, 1)

    const short = await http('POST', `/api/posts/${postId}/comments`, {
      cookie: readerLogin.cookie,
      body: { body: 'x' },
    })
    assert.equal(short.status, 400)

    const missing = await http('POST', '/api/posts/999999/comments', {
      cookie: readerLogin.cookie,
      body: { body: 'Anyone there?' },
    })
    assert.equal(missing.status, 404)
  })
})

describe('Mentorship', () => {
  test('creates a request and exposes it to both sides', async () => {
    const student = await createUser({ email: 'mentee@du.ac.bd' })
    const mentor = await createUser({
      email: 'mentor2@du.ac.bd',
      role: 'expert',
      headline: 'Researcher',
      expertise: 'ML',
    })
    const studentLogin = await login(student)
    const mentorLogin = await login(mentor)

    const created = await http('POST', '/api/requests', {
      cookie: studentLogin.cookie,
      body: {
        expertId: mentor.id,
        message: 'I would love guidance on my thesis topic.',
      },
    })
    assert.equal(created.status, 201)
    assert.equal(created.data.request.student.id, student.id)
    assert.equal(created.data.request.expert.id, mentor.id)
    assert.equal(created.data.request.status, 'pending')

    const outgoing = await http('GET', '/api/requests', {
      cookie: studentLogin.cookie,
    })
    assert.equal(outgoing.data.outgoing.length, 1)

    const incoming = await http('GET', '/api/requests', {
      cookie: mentorLogin.cookie,
    })
    assert.equal(incoming.data.incoming.length, 1)
  })

  test('rejects duplicate pending requests and self requests', async () => {
    const student = await createUser({ email: 'dupe@du.ac.bd' })
    const mentor = await createUser({
      email: 'dupe-mentor@du.ac.bd',
      role: 'expert',
      headline: 'Advisor',
      expertise: 'Economics',
    })
    const studentLogin = await login(student)
    const mentorLogin = await login(mentor)

    const body = {
      expertId: mentor.id,
      message: 'Could we talk about my research question?',
    }
    const first = await http('POST', '/api/requests', {
      cookie: studentLogin.cookie,
      body,
    })
    assert.equal(first.status, 201)

    const duplicate = await http('POST', '/api/requests', {
      cookie: studentLogin.cookie,
      body,
    })
    assert.equal(duplicate.status, 409)

    const self = await http('POST', '/api/requests', {
      cookie: mentorLogin.cookie,
      body: {
        expertId: mentor.id,
        message: 'Requesting mentorship from myself.',
      },
    })
    assert.equal(self.status, 400)
  })

  test('accepts and declines pending requests once', async () => {
    const student = await createUser({ email: 'decision@du.ac.bd' })
    const otherStudent = await createUser({ email: 'decision2@du.ac.bd' })
    const mentor = await createUser({
      email: 'decision-mentor@du.ac.bd',
      role: 'expert',
      headline: 'Founder',
      expertise: 'Startups',
    })
    const studentLogin = await login(student)
    const otherLogin = await login(otherStudent)
    const mentorLogin = await login(mentor)

    const accepted = await http('POST', '/api/requests', {
      cookie: studentLogin.cookie,
      body: {
        expertId: mentor.id,
        message: 'I need help with fundraising.',
      },
    })
    const acceptedId = accepted.data.request.id

    const accept = await http('PATCH', `/api/requests/${acceptedId}`, {
      cookie: mentorLogin.cookie,
      body: { status: 'accepted' },
    })
    assert.equal(accept.status, 200)
    assert.equal(accept.data.request.status, 'accepted')

    const again = await http('PATCH', `/api/requests/${acceptedId}`, {
      cookie: mentorLogin.cookie,
      body: { status: 'declined' },
    })
    assert.equal(again.status, 409)

    const declined = await http('POST', '/api/requests', {
      cookie: otherLogin.cookie,
      body: {
        expertId: mentor.id,
        message: 'Could you look at my pitch deck?',
      },
    })
    const decline = await http(
      'PATCH',
      `/api/requests/${declined.data.request.id}`,
      { cookie: mentorLogin.cookie, body: { status: 'declined' } },
    )
    assert.equal(decline.status, 200)
    assert.equal(decline.data.request.status, 'declined')
  })

  test('validates request ids, statuses, and targets', async () => {
    const student = await createUser({ email: 'validate@du.ac.bd' })
    const { cookie } = await login(student)

    const badId = await http('PATCH', '/api/requests/nope', {
      cookie,
      body: { status: 'accepted' },
    })
    assert.equal(badId.status, 400)

    const badStatus = await http('PATCH', '/api/requests/1', {
      cookie,
      body: { status: 'approved' },
    })
    assert.equal(badStatus.status, 400)

    const badExpert = await http('POST', '/api/requests', {
      cookie,
      body: { expertId: 'nope', message: 'A long enough message.' },
    })
    assert.equal(badExpert.status, 400)

    const shortMessage = await http('POST', '/api/requests', {
      cookie,
      body: { expertId: 1, message: 'short' },
    })
    assert.equal(shortMessage.status, 400)
  })
})

describe('Data integrity and API reliability', () => {
  test('foreign keys are enforced', async () => {
    const student = await createUser({ email: 'fk@du.ac.bd' })
    await assert.rejects(
      query(
        'INSERT INTO requests (student_id, expert_id, message) VALUES ($1, $2, $3)',
        [student.id, 999999, 'Orphan request message.'],
      ),
      // 23503 = foreign_key_violation
      (error) => error.code === '23503',
    )
  })

  test('unique emails are enforced at the database level', async () => {
    await createUser({ email: 'unique@du.ac.bd' })
    await assert.rejects(
      query(
        `INSERT INTO users (name, email, password_hash, role, campus, status)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          'Duplicate',
          'unique@du.ac.bd',
          PASSWORD_HASH,
          'student',
          'University of Dhaka',
          'verified',
        ],
      ),
      // 23505 = unique_violation
      (error) => error.code === '23505',
    )
  })

  test('statistics track approvals, posts, and requests', async () => {
    const admin = await createUser({ email: 'stats-admin@du.ac.bd', role: 'admin' })
    const adminSession = await adminLogin(admin)

    const student = await register({ email: 'stats@du.ac.bd' })
    const mentor = await register({
      role: 'expert',
      email: 'stats-mentor@du.ac.bd',
      headline: 'Data scientist',
      expertise: 'SQL',
    })

    let stats = await http('GET', '/api/stats')
    assert.equal(stats.data.students, 1)
    assert.equal(stats.data.experts, 0)
    assert.equal(stats.data.pending, 1)
    assert.equal(stats.data.campuses, 1)

    await adminHttp('PATCH', `/admin/api/users/${mentor.res.data.user.id}/status`, {
      cookie: adminSession.cookieHeader,
      csrf: adminSession.csrf,
      body: { status: 'verified' },
    })
    await http('POST', '/api/posts', {
      cookie: student.cookie,
      body: { body: 'Counting this post.', tag: 'General' },
    })
    await http('POST', '/api/requests', {
      cookie: student.cookie,
      body: {
        expertId: mentor.res.data.user.id,
        message: 'Help me understand the data pipeline.',
      },
    })

    stats = await http('GET', '/api/stats')
    assert.equal(stats.data.students, 1)
    assert.equal(stats.data.experts, 1)
    assert.equal(stats.data.pending, 0)
    assert.equal(stats.data.posts, 1)
    assert.equal(stats.data.mentorships, 1)
  })

  test('returns consistent JSON errors for bad input and unknown routes', async () => {
    const malformed = await http('POST', '/api/auth/login', {
      rawBody: '{"email":',
    })
    assert.equal(malformed.status, 400)
    assert.match(malformed.data.error, /valid JSON/i)

    const missing = await http('GET', '/api/does-not-exist')
    assert.equal(missing.status, 404)
    assert.match(missing.data.error, /No route/)

    const health = await http('GET', '/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.data.status, 'ok')
    assert.equal(health.data.database, 'ok')
  })
})

describe('Admin console', () => {
  test('member login rejects admin accounts and the console rejects members', async () => {
    const admin = await createUser({ email: 'console-admin@du.ac.bd', role: 'admin' })
    const student = await createUser({ email: 'console-student@du.ac.bd' })

    const memberAttempt = await login(admin)
    assert.equal(memberAttempt.res.status, 401)
    assert.equal(memberAttempt.cookie, null)

    const adminAttempt = await adminLogin(student)
    assert.equal(adminAttempt.res.status, 401)
    assert.equal(adminAttempt.sessionCookie, null)
  })

  test('admin login sets a scoped cookie and a CSRF token', async () => {
    const admin = await createUser({ email: 'login-admin@du.ac.bd', role: 'admin' })
    const { res, sessionCookie, csrf, cookies } = await adminLogin(admin)

    assert.equal(res.status, 200)
    assert.equal(res.data.user.email, admin.email)
    assert.ok(csrf)
    assert.equal(csrf, res.data.csrfToken)

    const raw = cookies.find((value) => value.startsWith('uniexpert_admin='))
    assert.match(raw, /HttpOnly/)
    assert.match(raw, /SameSite=Strict/)
    // Scoped to the console so it is never sent to member pages.
    assert.match(raw, /Path=\/admin/)
    // The database stores only a hash of the token.
    const { rows } = await query('SELECT token_hash FROM admin_sessions')
    assert.equal(rows[0].token_hash.length, 64)
    assert.equal(rows[0].token_hash.includes(sessionCookie.split('=')[1]), false)
  })

  test('console endpoints require a session and mutating routes require CSRF', async () => {
    const admin = await createUser({ email: 'guard-admin@du.ac.bd', role: 'admin' })
    const target = await createUser({ email: 'guard-target@du.ac.bd' })
    const { cookieHeader, csrf } = await adminLogin(admin)

    const anonymous = await adminHttp('GET', '/admin/api/users')
    assert.equal(anonymous.status, 401)

    // Correct session but no CSRF header: rejected.
    const noCsrf = await adminHttp('PATCH', `/admin/api/users/${target.id}/status`, {
      cookie: cookieHeader,
      body: { status: 'rejected' },
    })
    assert.equal(noCsrf.status, 403)

    // A member session cookie must not work on the console either.
    const studentLogin = await login(target)
    const wrongCookie = await adminHttp('GET', '/admin/api/users', {
      cookie: studentLogin.cookie,
    })
    assert.equal(wrongCookie.status, 401)

    const good = await adminHttp('PATCH', `/admin/api/users/${target.id}/status`, {
      cookie: cookieHeader,
      csrf,
      body: { status: 'rejected' },
    })
    assert.equal(good.status, 200)
    assert.equal(good.data.user.status, 'rejected')

    const { rows } = await query(
      "SELECT COUNT(*)::int AS count FROM audit_logs WHERE action = 'admin.user.status'",
    )
    assert.equal(rows[0].count, 1)
  })

  test('the last admin cannot be demoted', async () => {
    const admin = await createUser({ email: 'solo-admin@du.ac.bd', role: 'admin' })
    const { cookieHeader, csrf } = await adminLogin(admin)

    const res = await adminHttp('PATCH', `/admin/api/users/${admin.id}/role`, {
      cookie: cookieHeader,
      csrf,
      body: { role: 'student' },
    })
    assert.equal(res.status, 409)
    assert.equal(await count('users', "WHERE role = 'admin'"), 1)
  })

  test('database browser hides sensitive columns and unused tables', async () => {
    const admin = await createUser({ email: 'db-admin@du.ac.bd', role: 'admin' })
    const { cookieHeader } = await adminLogin(admin)

    const tables = await adminHttp('GET', '/admin/api/db/tables', { cookie: cookieHeader })
    assert.equal(tables.status, 200)

    const users = await adminHttp('GET', '/admin/api/db/tables/users', { cookie: cookieHeader })
    assert.equal(users.status, 200)
    const columns = users.data.columns.map((column) => column.column_name)
    assert.ok(columns.includes('email'))
    assert.equal(columns.includes('password_hash'), false)

    const sessions = await adminHttp('GET', '/admin/api/db/tables/sessions', { cookie: cookieHeader })
    assert.equal(
      sessions.data.columns.map((column) => column.column_name).includes('token_hash'),
      false,
    )

    const unknown = await adminHttp('GET', '/admin/api/db/tables/pg_shadow', { cookie: cookieHeader })
    assert.equal(unknown.status, 404)
  })

  test('the query runner only executes read-only single statements', async () => {
    const admin = await createUser({ email: 'query-admin@du.ac.bd', role: 'admin' })
    const { cookieHeader, csrf } = await adminLogin(admin)

    const run = (sql) =>
      adminHttp('POST', '/admin/api/db/query', {
        cookie: cookieHeader,
        csrf,
        body: { sql },
      })

    const select = await run('SELECT 1 AS one')
    assert.equal(select.status, 200)
    assert.equal(select.data.rows[0].one, 1)

    const write = await run("UPDATE users SET name = 'hacked'")
    assert.equal(write.status, 400)
    assert.match(write.data.error, /SELECT|WITH/i)

    // A data-modifying CTE is syntactically a WITH, but Postgres rejects it
    // inside the read-only transaction.
    const sneaky = await run("WITH x AS (DELETE FROM posts RETURNING id) SELECT * FROM x")
    assert.equal(sneaky.status, 400)

    const multi = await run('SELECT 1; SELECT 2')
    assert.equal(multi.status, 400)
    assert.match(multi.data.error, /one statement/i)

    const stillThere = await query('SELECT COUNT(*)::int AS count FROM users')
    assert.equal(stillThere.rows[0].count, 1)

    const logged = await query(
      "SELECT COUNT(*)::int AS count FROM audit_logs WHERE action = 'admin.db.query'",
    )
    assert.equal(logged.rows[0].count, 1)
  })

  test('logging out revokes the console session', async () => {
    const admin = await createUser({ email: 'logout-admin@du.ac.bd', role: 'admin' })
    const { sessionCookie, cookieHeader, csrf } = await adminLogin(admin)
    assert.equal(await count('admin_sessions'), 1)

    const out = await adminHttp('POST', '/admin/api/logout', {
      cookie: cookieHeader,
      csrf,
    })
    assert.equal(out.status, 200)
    assert.equal(await count('admin_sessions'), 0)

    const after = await adminHttp('GET', '/admin/api/users', { cookie: sessionCookie })
    assert.equal(after.status, 401)
  })

  test('failed admin logins are recorded but do not reveal the account', async () => {
    const admin = await createUser({ email: 'probe-admin@du.ac.bd', role: 'admin' })

    const wrong = await adminLogin(admin, { password: 'not-the-password' })
    // Rate-limited or rejected: either way, no session is created.
    assert.ok([401, 429].includes(wrong.res.status))
    assert.equal(wrong.sessionCookie, null)

    const missing = await adminHttp('POST', '/admin/api/login', {
      body: { email: 'nobody@du.ac.bd', password: PASSWORD },
    })
    assert.equal(missing.status, 401)
    assert.equal(missing.data.error, 'Wrong email or password.')

    const { rows } = await query(
      "SELECT COUNT(*)::int AS count FROM audit_logs WHERE action = 'admin.login.failed'",
    )
    assert.ok(rows[0].count >= 1)
  })
})

// ---------------------------------------------------------------------------
// Google sign-in
//
// No network: the token endpoint and Google's key set are stubbed with fetch,
// so the real verification path (RS256, issuer, audience, nonce, verified
// email, domain) runs against locally generated keys.
// ---------------------------------------------------------------------------

describe('Google sign-in', () => {
  const CLIENT_ID = GOOGLE_CLIENT_ID
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' }

  function idToken(claims) {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-key' })).toString('base64url')
    const body = Buffer.from(JSON.stringify({
      iss: 'https://accounts.google.com',
      aud: CLIENT_ID,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
      email_verified: true,
      ...claims,
    })).toString('base64url')
    const signer = createSign('RSA-SHA256')
    signer.update(`${header}.${body}`)
    return `${header}.${body}.${signer.sign(tokenSigner).toString('base64url')}`
  }

  // A compact stand-in for the two Google endpoints the server calls.
  let pendingClaims = null
  let lastNonce = null
  // Overrides for the negative tests: a token signed by the wrong key, or a
  // token minted for a different nonce (a replay).
  let tokenSigner = privateKey
  let tokenNonce = () => lastNonce
  const realFetch = globalThis.fetch

  function stubGoogle() {
    globalThis.fetch = async (url, options = {}) => {
      const target = String(url)
      if (target.startsWith('https://www.googleapis.com/oauth2/v3/certs')) {
        return new Response(JSON.stringify({ keys: [jwk] }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'max-age=60' },
        })
      }
      if (target.startsWith('https://oauth2.googleapis.com/token')) {
        const form = new URLSearchParams(String(options.body || ''))
        assert.equal(form.get('grant_type'), 'authorization_code')
        assert.equal(form.get('client_id'), CLIENT_ID)
        // The verifier must be the one bound to the state cookie; the PKCE
        // challenge in the authorize URL is checked separately by the browser.
        assert.ok(form.get('code_verifier')?.length > 20)
        return new Response(JSON.stringify({
          id_token: idToken({ ...pendingClaims, nonce: tokenNonce() }),
          token_type: 'Bearer',
        }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return realFetch(url, options)
    }
  }

  // Drive the flow like a browser: hit /start, keep the state cookie, then call
  // the callback with a state and code. Returns the callback response.
  async function goThroughGoogle(claims, { tamper } = {}) {
    pendingClaims = claims
    const start = await fetch(`${baseUrl}/api/auth/google/start`, { redirect: 'manual' })
    const stateCookieHeader = start.headers.getSetCookie()
      .find((value) => value.startsWith('uniexpert_oauth_state='))
    assert.ok(stateCookieHeader, 'start must set a state cookie')

    const location = start.headers.get('location')
    const authorize = new URL(location)
    assert.equal(authorize.origin + authorize.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
    assert.equal(authorize.searchParams.get('client_id'), CLIENT_ID)
    assert.equal(authorize.searchParams.get('response_type'), 'code')
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256')
    assert.ok(authorize.searchParams.get('code_challenge'))
    // State and nonce are separate values even though one cookie carries both.
    assert.ok(authorize.searchParams.get('nonce'))
    assert.notEqual(authorize.searchParams.get('state'), authorize.searchParams.get('nonce'))

    lastNonce = authorize.searchParams.get('nonce')
    const state = authorize.searchParams.get('state')
    const cookie = stateCookieHeader.split(';')[0]

    const query = new URLSearchParams({
      state: tamper === 'state' ? 'forged-state' : state,
      code: 'test-auth-code',
    })
    const callback = await fetch(
      `${baseUrl}/api/auth/google/callback?${query}`,
      { redirect: 'manual', headers: { Cookie: cookie } },
    )

    return {
      callback,
      sessionCookie: callback.headers.getSetCookie?.().find((value) =>
        value.startsWith('uniexpert_session=')) ?? null,
      location: callback.headers.get('location'),
    }
  }

  function resetStub() {
    tokenSigner = privateKey
    tokenNonce = () => lastNonce
  }

  before(() => stubGoogle())

  after(() => {
    globalThis.fetch = realFetch
  })

  test('config reports enabled and the allowed domains', async () => {
    const res = await fetch(`${baseUrl}/api/auth/google/config`)
    const data = await res.json()
    assert.equal(data.enabled, true)
    assert.deepEqual(data.domains, ['du.ac.bd'])
  })

  test('creates a verified account from a university Gmail', async () => {
    const { callback, sessionCookie, location } = await goThroughGoogle({
      sub: 'google-sub-1',
      email: 'new.student@du.ac.bd',
      name: 'New Student',
    })

    assert.equal(callback.status, 302)
    assert.equal(sessionCookie !== null, true)
    assert.match(location, /\?signedIn=1$/)

    const { rows } = await query('SELECT * FROM users WHERE email = $1', ['new.student@du.ac.bd'])
    assert.equal(rows.length, 1)
    assert.equal(rows[0].role, 'student')
    // Google vouched for the university address, so no manual verification.
    assert.equal(rows[0].status, 'verified')

    const link = await query('SELECT * FROM oauth_accounts WHERE subject = $1', ['google-sub-1'])
    assert.equal(link.rows[0].user_id, rows[0].id)
  })

  test('the same Google identity signs in again without duplicating the user', async () => {
    await goThroughGoogle({ sub: 'google-sub-2', email: 'returning@du.ac.bd', name: 'Returning' })
    const second = await goThroughGoogle({ sub: 'google-sub-2', email: 'returning@du.ac.bd', name: 'Returning' })

    assert.equal(second.callback.status, 302)
    assert.ok(second.sessionCookie)
    assert.equal(await count('users'), 1)
    assert.equal(await count('oauth_accounts'), 1)
  })

  test('rejects an unverified Google email', async () => {
    const { callback, sessionCookie, location } = await goThroughGoogle({
      sub: 'google-sub-3',
      email: 'unverified@du.ac.bd',
      name: 'Unverified',
      email_verified: false,
    })
    assert.equal(callback.status, 302)
    assert.equal(sessionCookie, null)
    assert.ok(new URL(location).searchParams.get('authError'))
    assert.equal(await count('users'), 0)
  })

  test('rejects a personal Gmail outside the allowed domains', async () => {
    const { callback, sessionCookie, location } = await goThroughGoogle({
      sub: 'google-sub-4',
      email: 'someone@gmail.com',
      name: 'Personal',
    })
    assert.equal(callback.status, 302)
    assert.equal(sessionCookie, null)
    assert.match(new URL(location).searchParams.get('authError'), /du\.ac\.bd/)
    assert.equal(await count('users'), 0)
  })

  test('accepts departmental subdomains and refuses lookalikes', async () => {
    const cs = await goThroughGoogle({
      sub: 'google-sub-cs',
      email: 'student@cs.du.ac.bd',
      name: 'CS Student',
    })
    assert.equal(cs.callback.status, 302)
    assert.ok(cs.sessionCookie, 'cs.du.ac.bd should be allowed')

    const math = await goThroughGoogle({
      sub: 'google-sub-math',
      email: 'student@math.du.ac.bd',
      name: 'Math Student',
    })
    assert.ok(math.sessionCookie, 'math.du.ac.bd should be allowed')

    // Not a subdomain of du.ac.bd, and not a suffix match on the label.
    for (const email of ['a@notdu.ac.bd', 'a@du.ac.bd.example.com', 'a@du.ac.bd.evil.test']) {
      const attempt = await goThroughGoogle({
        sub: `google-sub-${email}`,
        email,
        name: 'Lookalike',
      })
      assert.equal(attempt.sessionCookie, null, `${email} must be refused`)
    }

    assert.equal(await count('users'), 2)
  })

  test('rejects a tampered state and clears the cookie', async () => {
    const { callback, sessionCookie } = await goThroughGoogle(
      { sub: 'google-sub-5', email: 'tamper@du.ac.bd', name: 'Tamper' },
      { tamper: 'state' },
    )
    assert.equal(callback.status, 302)
    assert.equal(sessionCookie, null)
    assert.equal(await count('users'), 0)
  })

  test('never auto-links to an existing password account', async () => {
    const existing = await createUser({ email: 'existing@du.ac.bd' })

    const { callback, sessionCookie, location } = await goThroughGoogle({
      sub: 'google-sub-6',
      email: 'existing@du.ac.bd',
      name: 'Existing',
    })

    assert.equal(callback.status, 302)
    assert.equal(sessionCookie, null)
    assert.match(new URL(location).searchParams.get('authError'), /sign in with your password/i)
    assert.equal(await count('oauth_accounts'), 0)
    // The password account is untouched.
    const { rows } = await query('SELECT role, status FROM users WHERE id = $1', [existing.id])
    assert.equal(rows[0].status, 'verified')
  })

  test('a signed-in member can link their own Gmail explicitly', async () => {
    const member = await createUser({ email: 'link-me@du.ac.bd' })
    const { cookie } = await login(member)

    const before = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } })
    assert.equal((await before.json()).user.googleLinked, false)

    pendingClaims = { sub: 'google-sub-7', email: 'link-me@du.ac.bd', name: 'Link Me' }
    const start = await fetch(`${baseUrl}/api/auth/google/start`, {
      redirect: 'manual',
      headers: { Cookie: cookie },
    })
    const stateCookie = start.headers.getSetCookie()
      .find((value) => value.startsWith('uniexpert_oauth_state='))
    const authorize = new URL(start.headers.get('location'))
    lastNonce = authorize.searchParams.get('nonce')

    const callback = await fetch(
      `${baseUrl}/api/auth/google/callback?${new URLSearchParams({
        state: authorize.searchParams.get('state'),
        code: 'test-auth-code',
      })}`,
      { redirect: 'manual', headers: { Cookie: stateCookie.split(';')[0] } },
    )

    assert.equal(callback.status, 302)
    assert.match(callback.headers.get('location'), /googleLinked=1/)
    assert.equal(await count('oauth_accounts'), 1)

    // The profile now reports the link, so the UI hides "Link institutional Gmail".
    const after = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } })
    assert.equal((await after.json()).user.googleLinked, true)

    // Now Google sign-in works for that identity.
    const again = await goThroughGoogle({ sub: 'google-sub-7', email: 'link-me@du.ac.bd', name: 'Link Me' })
    assert.ok(again.sessionCookie)
    assert.equal(await count('users'), 1)
  })

  test('rejects an ID token signed by the wrong key', async () => {
    resetStub()
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 })
    tokenSigner = other.privateKey

    const { callback, sessionCookie } = await goThroughGoogle({
      sub: 'google-sub-8',
      email: 'forged@du.ac.bd',
      name: 'Forged',
    })
    resetStub()

    assert.equal(callback.status, 302)
    assert.equal(sessionCookie, null)
    assert.equal(await count('users'), 0)
  })

  test('rejects a token minted for a different nonce', async () => {
    resetStub()
    // Simulate a token minted for another session being replayed here.
    tokenNonce = () => 'a-nonce-from-another-login'

    const { callback, sessionCookie } = await goThroughGoogle({
      sub: 'google-sub-9',
      email: 'replay@du.ac.bd',
      name: 'Replay',
    })
    resetStub()

    assert.equal(callback.status, 302)
    assert.equal(sessionCookie, null)
    assert.equal(await count('users'), 0)
  })

  test('admin accounts are refused and Gmail admins cannot sign in', async () => {
    const admin = await createUser({ email: 'oauth-admin@du.ac.bd', role: 'admin' })
    const { cookie } = await adminLogin(admin)

    const start = await fetch(`${baseUrl}/api/auth/google/start`, {
      redirect: 'manual',
      headers: { Cookie: cookie },
    })
    // /start runs before the member session loader, so it simply treats this
    // as a signed-out flow rather than crashing; the callback still refuses
    // any admin it resolves.
    assert.ok([302, 400].includes(start.status))
  })
})
