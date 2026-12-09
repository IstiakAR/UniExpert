import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { after, before, beforeEach, describe, test } from 'node:test'

process.env.NODE_ENV = 'test'
process.env.SEED_DEMO_DATA = '0'
process.env.RATE_LIMIT_DISABLED = '1'
process.env.SESSION_SECRET = 'test-only-session-secret-0123456789abcdef'

const sourceUrl = process.env.DATABASE_URL || process.env.PG_URL || 'postgres:///postgres'
const testDbName = `uniexpert_test_${randomBytes(6).toString('hex')}`
const testUrl = new URL(sourceUrl)
testUrl.pathname = `/${testDbName}`
process.env.DATABASE_URL = testUrl.toString()

const adminUrl = new URL(sourceUrl)
adminUrl.pathname = '/postgres'
const admin = new pg.Client({ connectionString: adminUrl.toString() })
await admin.connect()
await admin.query(`CREATE DATABASE "${testDbName}"`)
await admin.end()

const { createApp } = await import('../server/app.js')
const { closeDatabase, migrate, query } = await import('../server/db.js')
const { hashPassword } = await import('../server/auth.js')

const PASSWORD = 'Password123!'
let server
let baseUrl
let sequence = 0

before(async () => {
  await migrate()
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
  await cleanup.query(`DROP DATABASE IF EXISTS "${testDbName}" WITH (FORCE)`)
  await cleanup.end()
})

beforeEach(async () => {
  await query('TRUNCATE users RESTART IDENTITY CASCADE')
  sequence = 0
})

async function http(method, path, { body, cookie } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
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
    cookies: response.headers.getSetCookie?.() ?? [],
  }
}

async function createUser({
  name = 'Test Person',
  role = 'student',
  status = 'verified',
  department = 'CSE',
  campus = 'University of Dhaka',
  profileData = {},
} = {}) {
  const email = `people-${++sequence}@du.ac.bd`
  const { rows } = await query(
    `INSERT INTO users
       (name, email, password_hash, role, status, department, campus, profile_data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING *`,
    [
      name,
      email,
      hashPassword(PASSWORD),
      role,
      status,
      department,
      campus,
      JSON.stringify(profileData),
    ],
  )
  return rows[0]
}

async function login(user) {
  const response = await http('POST', '/api/auth/login', {
    body: { email: user.email, password: PASSWORD },
  })
  return {
    response,
    cookie:
      response.cookies
        .find((cookie) => cookie.startsWith('uniexpert_session='))
        ?.split(';')[0] ?? null,
  }
}

describe('People directory', () => {
  test('searches profile and previous-work fields while respecting contact visibility', async () => {
    const viewer = await createUser({ name: 'Directory Viewer' })
    const faculty = await createUser({
      name: 'Mira Rahman',
      role: 'faculty',
      department: 'CSE',
      profileData: {
        emailVisible: false,
        phone: '01700000000',
        phoneVisible: false,
        currentOrganization: 'Northstar Labs',
        previousWork: [
          {
            organization: 'Former Institute',
            position: 'Researcher',
            duration: '2021-2023',
          },
        ],
      },
    })
    const pending = await createUser({
      name: 'Pending Person',
      status: 'pending',
    })
    await query(
      'INSERT INTO posts (author_id, body, tag) VALUES ($1, $2, $3)',
      [faculty.id, 'A public post from the faculty profile.', 'Academics'],
    )
    const { cookie } = await login(viewer)

    const search = await http(
      'GET',
      '/api/people?q=Mira%20CSE%20Northstar&role=faculty',
      { cookie },
    )
    assert.equal(search.status, 200)
    assert.deepEqual(search.data.people.map((person) => person.id), [faculty.id])
    assert.equal(search.data.people[0].email, undefined)
    assert.equal(search.data.people[0].profileData.phone, undefined)

    const previousWork = await http(
      'GET',
      '/api/people?q=Former%20Institute',
      { cookie },
    )
    assert.ok(previousWork.data.people.some((person) => person.id === faculty.id))
    assert.ok(!previousWork.data.people.some((person) => person.id === pending.id))

    const profile = await http('GET', `/api/people/${faculty.id}`, { cookie })
    assert.equal(profile.status, 200)
    assert.equal(profile.data.person.profileData.currentOrganization, 'Northstar Labs')
    assert.equal(profile.data.person.profileData.phone, undefined)
    assert.equal(profile.data.posts.length, 1)
    assert.equal(profile.data.posts[0].author.id, faculty.id)

    const self = await http('GET', `/api/people/${viewer.id}`, { cookie })
    assert.equal(self.status, 404)
  })

  test('requires authentication and validates role filters', async () => {
    const anonymous = await http('GET', '/api/people')
    assert.equal(anonymous.status, 401)

    const viewer = await createUser({ name: 'Directory Filter Viewer' })
    const { cookie } = await login(viewer)
    const invalidRole = await http('GET', '/api/people?role=admin', { cookie })
    assert.equal(invalidRole.status, 400)
  })
})

describe('Direct messages', () => {
  test('persists conversations, enforces membership, and tracks unread messages', async () => {
    const sender = await createUser({ name: 'Message Sender' })
    const recipient = await createUser({
      name: 'Message Recipient',
      role: 'faculty',
    })
    const outsider = await createUser({ name: 'Message Outsider' })
    const pending = await createUser({
      name: 'Pending Recipient',
      role: 'alumni',
      status: 'pending',
    })
    const senderSession = await login(sender)
    const recipientSession = await login(recipient)
    const outsiderSession = await login(outsider)

    const opened = await http('POST', '/api/messages/conversations', {
      cookie: senderSession.cookie,
      body: { personId: recipient.id },
    })
    assert.equal(opened.status, 201)
    const conversationId = opened.data.conversationId

    const reopened = await http('POST', '/api/messages/conversations', {
      cookie: senderSession.cookie,
      body: { personId: recipient.id },
    })
    assert.equal(reopened.status, 200)
    assert.equal(reopened.data.conversationId, conversationId)

    const selfConversation = await http('POST', '/api/messages/conversations', {
      cookie: senderSession.cookie,
      body: { personId: sender.id },
    })
    assert.equal(selfConversation.status, 400)

    const pendingConversation = await http('POST', '/api/messages/conversations', {
      cookie: senderSession.cookie,
      body: { personId: pending.id },
    })
    assert.equal(pendingConversation.status, 404)

    const emptyMessage = await http(
      'POST',
      `/api/messages/conversations/${conversationId}/messages`,
      { cookie: senderSession.cookie, body: { body: '  ' } },
    )
    assert.equal(emptyMessage.status, 400)

    const sent = await http(
      'POST',
      `/api/messages/conversations/${conversationId}/messages`,
      {
        cookie: senderSession.cookie,
        body: { body: 'Hello from the People directory.' },
      },
    )
    assert.equal(sent.status, 201)
    assert.equal(sent.data.message.body, 'Hello from the People directory.')

    const outsiderRead = await http(
      'GET',
      `/api/messages/conversations/${conversationId}`,
      { cookie: outsiderSession.cookie },
    )
    assert.equal(outsiderRead.status, 404)

    const inbox = await http('GET', '/api/messages', {
      cookie: recipientSession.cookie,
    })
    assert.equal(inbox.status, 200)
    assert.equal(inbox.data.conversations[0].person.id, sender.id)
    assert.equal(inbox.data.conversations[0].unreadCount, 1)

    const thread = await http(
      'GET',
      `/api/messages/conversations/${conversationId}`,
      { cookie: recipientSession.cookie },
    )
    assert.equal(thread.status, 200)
    assert.equal(thread.data.messages.length, 1)
    assert.equal(thread.data.messages[0].senderId, sender.id)

    const markedRead = await http(
      'POST',
      `/api/messages/conversations/${conversationId}/read`,
      { cookie: recipientSession.cookie },
    )
    assert.equal(markedRead.status, 200)
    const readInbox = await http('GET', '/api/messages', {
      cookie: recipientSession.cookie,
    })
    assert.equal(readInbox.data.conversations[0].unreadCount, 0)
  })
})
