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
    const expert = await createUser({
      name: 'Mentor Expert',
      role: 'expert',
    })
    const pending = await createUser({
      name: 'Pending Person',
      status: 'pending',
    })
    await query(
      'INSERT INTO posts (author_id, body, tag) VALUES ($1, $2, $3)',
      [faculty.id, 'A public post from the faculty profile.', 'Academics'],
    )
    await query(
      'INSERT INTO posts (author_id, body, tag) VALUES ($1, $2, $3)',
      [expert.id, 'A public post from the expert profile.', 'Career'],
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

    const expertProfile = await http('GET', `/api/people/${expert.id}`, { cookie })
    assert.equal(expertProfile.status, 200)
    assert.equal(expertProfile.data.person.role, 'expert')
    assert.equal(expertProfile.data.posts.length, 1)
    assert.equal(expertProfile.data.posts[0].author.id, expert.id)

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

describe('Mentor opt-in', () => {
  test('verified faculty and alumni can join with availability and leave the directory', async () => {
    const student = await createUser({ name: 'Mentorship Student' })
    const faculty = await createUser({
      name: 'Opt-in Faculty',
      role: 'faculty',
    })
    const alumni = await createUser({
      name: 'Opt-in Alumni',
      role: 'alumni',
    })
    const { cookie: studentCookie } = await login(student)
    const { cookie: facultyCookie } = await login(faculty)
    const { cookie: alumniCookie } = await login(alumni)

    const studentOptIn = await http('PUT', '/api/profile', {
      cookie: studentCookie,
      body: {
        name: student.name,
        profileData: {
          mentorship: {
            enabled: true,
            days: ['Tuesday'],
            startTime: '18:00',
            endTime: '20:00',
          },
        },
      },
    })
    assert.equal(studentOptIn.status, 403)

    const missingAvailability = await http('PUT', '/api/profile', {
      cookie: facultyCookie,
      body: {
        name: faculty.name,
        profileData: {
          mentorship: {
            enabled: true,
            days: ['Funday'],
            startTime: '18:00',
            endTime: '20:00',
          },
        },
      },
    })
    assert.equal(missingAvailability.status, 400)

    const invalidTimeRange = await http('PUT', '/api/profile', {
      cookie: facultyCookie,
      body: {
        name: faculty.name,
        profileData: {
          mentorship: {
            enabled: true,
            days: ['Friday'],
            startTime: '20:00',
            endTime: '18:00',
          },
        },
      },
    })
    assert.equal(invalidTimeRange.status, 400)

    const joined = await http('PUT', '/api/profile', {
      cookie: facultyCookie,
      body: {
        name: faculty.name,
        profileData: {
          mentorship: {
            enabled: true,
            days: ['Tuesday', 'Friday', 'Tuesday'],
            startTime: '18:00',
            endTime: '20:00',
          },
        },
      },
    })
    assert.equal(joined.status, 200)
    assert.deepEqual(joined.data.user.profileData.mentorship, {
      enabled: true,
      days: ['Tuesday', 'Friday'],
      startTime: '18:00',
      endTime: '20:00',
    })

    const alumniJoined = await http('PUT', '/api/profile', {
      cookie: alumniCookie,
      body: {
        name: alumni.name,
        profileData: {
          mentorship: {
            enabled: true,
            days: ['Saturday'],
            startTime: '10:00',
            endTime: '12:00',
          },
        },
      },
    })
    assert.equal(alumniJoined.status, 200)

    const directory = await http('GET', '/api/experts')
    const listedFaculty = directory.data.experts.find((expert) => expert.id === faculty.id)
    const listedAlumni = directory.data.experts.find((expert) => expert.id === alumni.id)
    assert.ok(listedFaculty)
    assert.ok(listedAlumni)
    assert.deepEqual(listedFaculty.profileData.mentorship.days, ['Tuesday', 'Friday'])
    assert.equal(listedFaculty.profileData.mentorship.startTime, '18:00')
    assert.equal(listedFaculty.profileData.mentorship.endTime, '20:00')
    const stats = await http('GET', '/api/stats')
    assert.equal(stats.data.experts, 2)

    const request = await http('POST', '/api/requests', {
      cookie: studentCookie,
      body: {
        expertId: faculty.id,
        message: 'Could you help me plan my research project?',
      },
    })
    assert.equal(request.status, 201)
    const incoming = await http('GET', '/api/requests', { cookie: facultyCookie })
    assert.equal(incoming.data.incoming.length, 1)
    const accepted = await http('PATCH', `/api/requests/${request.data.request.id}`, {
      cookie: facultyCookie,
      body: { status: 'accepted' },
    })
    assert.equal(accepted.status, 200)

    const left = await http('PUT', '/api/profile', {
      cookie: facultyCookie,
      body: {
        name: faculty.name,
        profileData: {
          mentorship: {
            enabled: false,
            days: [],
            startTime: '',
            endTime: '',
          },
        },
      },
    })
    assert.equal(left.status, 200)
    assert.equal(left.data.user.profileData.mentorship, undefined)

    const updatedDirectory = await http('GET', '/api/experts')
    assert.ok(!updatedDirectory.data.experts.some((expert) => expert.id === faculty.id))
    assert.ok(updatedDirectory.data.experts.some((expert) => expert.id === alumni.id))
    const updatedStats = await http('GET', '/api/stats')
    assert.equal(updatedStats.data.experts, 1)
    const profile = await http('GET', `/api/people/${faculty.id}`, { cookie: studentCookie })
    assert.equal(profile.data.person.profileData.mentorship, undefined)
    const alumniProfile = await http('GET', `/api/people/${alumni.id}`, { cookie: studentCookie })
    assert.deepEqual(alumniProfile.data.person.profileData.mentorship.days, ['Saturday'])

    const afterLeaving = await http('POST', '/api/requests', {
      cookie: studentCookie,
      body: {
        expertId: faculty.id,
        message: 'Could you help me plan my research project?',
      },
    })
    assert.equal(afterLeaving.status, 404)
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
