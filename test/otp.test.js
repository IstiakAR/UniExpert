import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import crypto from 'node:crypto'
import '../scripts/test-db.js'

// Disable real SMTP delivery during automated tests
process.env.SMTP_USER = ''
process.env.SMTP_PASS = ''
process.env.RATE_LIMIT_DISABLED = '1'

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

async function post(path, body, cookie) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data, headers: res.headers }
}

describe('OTP & Forgot Password', () => {
  const testEmail = `otp-test-${Date.now()}@du.ac.bd`

  it('sends OTP, enforces 60s cooldown, rejects bad code, verifies valid code once', async () => {
    // 1. Send OTP
    const send1 = await post('/api/auth/otp/send', { email: testEmail })
    assert.equal(send1.status, 200)
    assert.equal(send1.data.ok, true)
    assert.equal(send1.data.expiresInMinutes, 10)

    // 2. Immediate resend must be blocked (60s cooldown)
    const send2 = await post('/api/auth/otp/send', { email: testEmail })
    assert.equal(send2.status, 429)

    // 3. Wrong code rejected
    const badVerify = await post('/api/auth/otp/verify', { email: testEmail, code: '000000' })
    assert.equal(badVerify.status, 400)

    // 4. Inject known code hash into the latest OTP row and verify
    const knownCode = '654321'
    const knownHash = crypto.createHash('sha256').update(knownCode).digest('hex')
    await pool.query(
      `UPDATE otp_codes SET code_hash = $1 WHERE id = (
         SELECT id FROM otp_codes WHERE LOWER(email) = $2 AND purpose = 'register' ORDER BY created_at DESC LIMIT 1
       )`,
      [knownHash, testEmail],
    )

    const goodVerify = await post('/api/auth/otp/verify', { email: testEmail, code: knownCode })
    assert.equal(goodVerify.status, 200)
    assert.equal(goodVerify.data.verified, true)

    // 5. Reusing consumed code fails
    const reuseVerify = await post('/api/auth/otp/verify', { email: testEmail, code: knownCode })
    assert.equal(reuseVerify.status, 400)
  })

  it('resets password via OTP, invalidates old sessions, and rejects old password', async () => {
    const resetEmail = `reset-test-${Date.now()}@du.ac.bd`
    const regNo = `REG-${Date.now()}`

    // Register a user and capture session cookie
    const reg = await post('/api/auth/register', {
      name: 'OTP Reset Tester',
      email: resetEmail,
      password: 'OldPassword123',
      role: 'student',
      department: 'CSE',
      registrationNumber: regNo,
      studyYear: '2022-23',
    })
    assert.equal(reg.status, 201)
    const oldCookie = reg.headers.get('set-cookie')?.split(';')[0]
    assert.ok(oldCookie)

    // Request forgot-password OTP
    const forgot = await post('/api/auth/forgot-password', { email: resetEmail })
    assert.equal(forgot.status, 200)

    // Set known reset code hash
    const resetCode = '987654'
    const resetHash = crypto.createHash('sha256').update(resetCode).digest('hex')
    await pool.query(
      `UPDATE otp_codes SET code_hash = $1 WHERE id = (
         SELECT id FROM otp_codes WHERE LOWER(email) = $2 AND purpose = 'forgot_password' ORDER BY created_at DESC LIMIT 1
       )`,
      [resetHash, resetEmail],
    )

    // Reset password
    const reset = await post('/api/auth/reset-password', {
      email: resetEmail,
      code: resetCode,
      newPassword: 'NewPassword456',
    })
    assert.equal(reset.status, 200)

    // Old session must be invalidated
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: oldCookie },
    })
    assert.equal(meRes.status, 401)

    // Old password must fail
    const oldLogin = await post('/api/auth/login', {
      email: resetEmail,
      password: 'OldPassword123',
    })
    assert.equal(oldLogin.status, 401)

    // New password must succeed
    const newLogin = await post('/api/auth/login', {
      email: resetEmail,
      password: 'NewPassword456',
    })
    assert.equal(newLogin.status, 200)
  })

  it('rejects direct /api/auth/register without verified OTP when REQUIRE_REGISTER_OTP=1', async () => {
    const prev = process.env.REQUIRE_REGISTER_OTP
    process.env.REQUIRE_REGISTER_OTP = '1'
    try {
      const ts = Date.now()
      const email = `strict-otp-${ts}@du.ac.bd`
      const payload = {
        name: 'Strict OTP User',
        email,
        password: 'Password123',
        role: 'student',
        department: 'CSE',
        registrationNumber: `SOTP-${ts}`,
        studyYear: '2022-23',
      }

      const blocked = await post('/api/auth/register', payload)
      assert.equal(blocked.status, 403)

      const send = await post('/api/auth/otp/send', { email })
      assert.equal(send.status, 200)
      const knownCode = '445566'
      const knownHash = crypto.createHash('sha256').update(knownCode).digest('hex')
      await pool.query(
        `UPDATE otp_codes SET code_hash = $1 WHERE id = (
           SELECT id FROM otp_codes WHERE LOWER(email) = $2 AND purpose = 'register' ORDER BY created_at DESC LIMIT 1
         )`,
        [knownHash, email],
      )
      const verify = await post('/api/auth/otp/verify', { email, code: knownCode })
      assert.equal(verify.status, 200)

      const allowed = await post('/api/auth/register', payload)
      assert.equal(allowed.status, 201)
    } finally {
      if (prev === undefined) delete process.env.REQUIRE_REGISTER_OTP
      else process.env.REQUIRE_REGISTER_OTP = prev
    }
  })
})
