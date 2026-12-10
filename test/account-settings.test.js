// Throwaway database bootstrap. Must stay the first import: it points
// DATABASE_URL at a fresh local database before any server module loads, so
// a run with a hosted DATABASE_URL in .env never writes to it.
import '../scripts/test-db.js'
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

process.env.RATE_LIMIT_DISABLED = '1'

const { createApp } = await import('../server/app.js')
const { migrate } = await import('../server/db.js')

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

describe('Account Settings (Change Password & Sign Out Everywhere)', () => {
  it('changes password, revokes other sessions, and signs out everywhere', async () => {
    const ts = Date.now()
    const email = `acct-${ts}@du.ac.bd`

    const reg = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Account Tester',
        email,
        password: 'OldPassword123',
        role: 'student',
        department: 'CSE',
        registrationNumber: `ACCT-${ts}`,
        studyYear: '2022-23',
      },
    })
    assert.equal(reg.status, 201)
    const cookie1 = reg.headers.get('set-cookie')?.split(';')[0]

    // Second device login
    const login2 = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: { email, password: 'OldPassword123' },
    })
    assert.equal(login2.status, 200)
    const cookie2 = login2.headers.get('set-cookie')?.split(';')[0]

    // Wrong current password rejected
    const badChange = await jsonReq('/api/auth/change-password', {
      method: 'POST',
      cookie: cookie1,
      body: { currentPassword: 'WrongPassword!', newPassword: 'NewPassword456' },
    })
    assert.equal(badChange.status, 401)

    // Valid password change keeps cookie1 alive and revokes cookie2
    const goodChange = await jsonReq('/api/auth/change-password', {
      method: 'POST',
      cookie: cookie1,
      body: { currentPassword: 'OldPassword123', newPassword: 'NewPassword456' },
    })
    assert.equal(goodChange.status, 200)

    const me1 = await jsonReq('/api/auth/me', { cookie: cookie1 })
    assert.equal(me1.status, 200)
    const me2 = await jsonReq('/api/auth/me', { cookie: cookie2 })
    assert.equal(me2.status, 401)

    // Logout all revokes cookie1 as well
    const outAll = await jsonReq('/api/auth/logout-all', { method: 'POST', cookie: cookie1 })
    assert.equal(outAll.status, 200)
    const me1After = await jsonReq('/api/auth/me', { cookie: cookie1 })
    assert.equal(me1After.status, 401)
  })
})
