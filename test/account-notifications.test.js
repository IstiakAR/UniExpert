import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { after, before, describe, it } from 'node:test'
// Must stay first: gives this run its own throwaway database.
import '../scripts/test-db.js'

const { createApp } = await import('../server/app.js')
const { migrate, pool } = await import('../server/db.js')

let server
let baseUrl

before(async () => {
  await migrate()
  const app = createApp()
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server.close(resolve))
})

async function jsonReq(path, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data, headers: res.headers }
}

const PASSWORD = 'Password123'
let seq = 0
async function register(name) {
  seq += 1
  const ts = `${Date.now()}${seq}`
  const email = `acctn-${ts}@du.ac.bd`
  const res = await jsonReq('/api/auth/register', {
    method: 'POST',
    body: {
      name,
      email,
      password: PASSWORD,
      role: 'student',
      department: 'CSE',
      registrationNumber: `ACN-${ts}`,
      studyYear: '2022-23',
    },
  })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  return { id: res.data.user.id, email, cookie: res.headers.get('set-cookie').split(';')[0] }
}

async function setKnownCode(email, purpose, code) {
  const hash = crypto.createHash('sha256').update(code).digest('hex')
  await pool.query(
    `UPDATE otp_codes SET code_hash = $1 WHERE id = (
       SELECT id FROM otp_codes WHERE LOWER(email) = $2 AND purpose = $3 ORDER BY created_at DESC LIMIT 1
     )`,
    [hash, email, purpose],
  )
}

describe('Notifications paging', () => {
  it('pages older notifications and counts every unread one', async () => {
    const me = await register('Paging User')
    for (let i = 0; i < 27; i += 1) {
      await pool.query(
        `INSERT INTO notifications (user_id, kind, payload) VALUES ($1, 'verification_update', '{}')`,
        [me.id],
      )
    }

    const first = await jsonReq('/api/notifications?limit=20', { cookie: me.cookie })
    assert.equal(first.status, 200)
    assert.equal(first.data.notifications.length, 20)
    assert.equal(first.data.hasMore, true)
    assert.equal(first.data.unreadCount, 27)

    const last = first.data.notifications.at(-1).id
    const second = await jsonReq(`/api/notifications?limit=20&before=${last}`, { cookie: me.cookie })
    assert.equal(second.data.notifications.length, 7)
    assert.equal(second.data.hasMore, false)
    assert.ok(second.data.notifications.every((n) => Number(n.id) < Number(last)))
  })
})

describe('Email change', () => {
  it('needs the password and a code from the new inbox, then signs out other sessions', async () => {
    const me = await register('Email Changer')
    const other = await register('Email Other')
    const newEmail = `changed-${Date.now()}@du.ac.bd`

    // A second session that should be signed out afterwards.
    const login = await jsonReq('/api/auth/login', { method: 'POST', body: { email: me.email, password: PASSWORD } })
    const secondCookie = login.headers.get('set-cookie').split(';')[0]

    const wrongPw = await jsonReq('/api/account/email/start', { method: 'POST', cookie: me.cookie, body: { newEmail, currentPassword: 'nope-nope' } })
    assert.equal(wrongPw.status, 401)
    const taken = await jsonReq('/api/account/email/start', { method: 'POST', cookie: me.cookie, body: { newEmail: other.email, currentPassword: PASSWORD } })
    assert.equal(taken.status, 409)

    const start = await jsonReq('/api/account/email/start', { method: 'POST', cookie: me.cookie, body: { newEmail, currentPassword: PASSWORD } })
    assert.equal(start.status, 200, JSON.stringify(start.data))
    await setKnownCode(newEmail, 'change_email', '112233')

    // The code is bound to the account that asked for it.
    const stolen = await jsonReq('/api/account/email/confirm', { method: 'POST', cookie: other.cookie, body: { newEmail, code: '112233' } })
    assert.equal(stolen.status, 400)

    const confirm = await jsonReq('/api/account/email/confirm', { method: 'POST', cookie: me.cookie, body: { newEmail, code: '112233' } })
    assert.equal(confirm.status, 200, JSON.stringify(confirm.data))
    assert.equal(confirm.data.user.email, newEmail)

    assert.equal((await jsonReq('/api/auth/me', { cookie: secondCookie })).status, 401)
    assert.equal((await jsonReq('/api/auth/me', { cookie: me.cookie })).status, 200)
    const relogin = await jsonReq('/api/auth/login', { method: 'POST', body: { email: newEmail, password: PASSWORD } })
    assert.equal(relogin.status, 200)
  })
})

describe('Account deletion', () => {
  it('needs the password and DELETE, and removes the user with their groups', async () => {
    const me = await register('Leaving User')
    const friend = await register('Staying User')

    const group = await jsonReq('/api/groups', { method: 'POST', cookie: me.cookie, body: { name: 'Soon Gone', memberIds: [friend.id] } })
    assert.equal(group.status, 201)
    const groupId = group.data.group.id
    await jsonReq('/api/posts', { method: 'POST', cookie: me.cookie, body: { body: 'Goodbye post here', tag: 'General' } })

    assert.equal((await jsonReq('/api/account/delete', { method: 'POST', cookie: me.cookie, body: { password: PASSWORD, confirmation: 'delete' } })).status, 400)
    assert.equal((await jsonReq('/api/account/delete', { method: 'POST', cookie: me.cookie, body: { password: 'wrong-pass', confirmation: 'DELETE' } })).status, 401)

    const done = await jsonReq('/api/account/delete', { method: 'POST', cookie: me.cookie, body: { password: PASSWORD, confirmation: 'DELETE' } })
    assert.equal(done.status, 200, JSON.stringify(done.data))

    assert.equal((await pool.query('SELECT 1 FROM users WHERE id = $1', [me.id])).rowCount, 0)
    assert.equal((await pool.query('SELECT 1 FROM groups WHERE id = $1', [groupId])).rowCount, 0)
    assert.equal((await pool.query('SELECT 1 FROM posts WHERE author_id = $1', [me.id])).rowCount, 0)
    assert.equal((await pool.query(`SELECT 1 FROM notifications WHERE kind = 'group_invite' AND subject_id = $1`, [groupId])).rowCount, 0)
    assert.equal((await jsonReq('/api/auth/me', { cookie: me.cookie })).status, 401)
    assert.equal((await jsonReq('/api/auth/me', { cookie: friend.cookie })).status, 200)
  })
})
