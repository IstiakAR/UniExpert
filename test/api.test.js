import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { after, before, beforeEach, describe, test } from 'node:test'

// Configure an isolated database before importing any server module.
process.env.NODE_ENV = 'test'
process.env.SEED_DEMO_DATA = '0'
process.env.SESSION_SECRET = 'test-only-session-secret-0123456789abcdef'
process.env.RATE_LIMIT_DISABLED = '1'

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
             verification_requests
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
    const personal = await register({ email: 'student@gmail.com' })
    assert.equal(personal.res.status, 400)
    assert.match(personal.res.data.error, /University of Dhaka/i)

    const otherCampus = await register({ email: 'student@stanford.edu' })
    assert.equal(otherCampus.res.status, 400)
    assert.match(otherCampus.res.data.error, /du\.ac\.bd/i)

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
  test('students cannot use admin endpoints', async () => {
    const student = await createUser({ email: 'student@du.ac.bd' })
    const { cookie } = await login(student)

    const queue = await http('GET', '/api/admin/pending', { cookie })
    assert.equal(queue.status, 403)

    const approve = await http(
      'PATCH',
      `/api/admin/users/${student.id}/approve`,
      { cookie, body: {} },
    )
    assert.equal(approve.status, 403)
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

  test('admin verification publishes a pending mentor', async () => {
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
    const { cookie } = await login(admin)

    const queue = await http('GET', '/api/admin/pending', { cookie })
    assert.equal(queue.status, 200)
    assert.ok(queue.data.users.some((user) => user.id === pending.id))

    const approve = await http(
      'PATCH',
      `/api/admin/users/${pending.id}/approve`,
      { cookie, body: {} },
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

  test('only the author or an admin can delete a post', async () => {
    const author = await createUser({ email: 'author@du.ac.bd' })
    const other = await createUser({ email: 'other@du.ac.bd' })
    const admin = await createUser({ email: 'admin2@du.ac.bd', role: 'admin' })

    const authorLogin = await login(author)
    const otherLogin = await login(other)
    const adminLogin = await login(admin)

    const created = await http('POST', '/api/posts', {
      cookie: authorLogin.cookie,
      body: { body: 'A post that belongs to me.', tag: 'General' },
    })
    const postId = created.data.posts[0].id

    const forbidden = await http('DELETE', `/api/posts/${postId}`, {
      cookie: otherLogin.cookie,
    })
    assert.equal(forbidden.status, 403)

    const allowed = await http('DELETE', `/api/posts/${postId}`, {
      cookie: adminLogin.cookie,
    })
    assert.equal(allowed.status, 200)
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
    const adminLogin = await login(admin)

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

    await http('PATCH', `/api/admin/users/${mentor.res.data.user.id}/approve`, {
      cookie: adminLogin.cookie,
      body: {},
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
