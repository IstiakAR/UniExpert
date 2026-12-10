import crypto from 'node:crypto'
import { pool } from './db.js'
import { hashPassword } from './auth.js'
import { sendOtpEmail } from './mailer.js'

const OTP_TTL_MINUTES = 10
const OTP_RESEND_COOLDOWN_SECONDS = 60
const OTP_MAX_ATTEMPTS = 5

function hashOtp(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex')
}

function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000))
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

// `userId` ties the code to one account (used for email changes): only that
// account can redeem it, and its cooldown does not block anyone else.
export async function issueOtp({ email, purpose, userId = null }) {
  const normalized = normalizeEmail(email)

  // Enforce 60-second resend cooldown
  const recent = await pool.query(
    `SELECT created_at FROM otp_codes
     WHERE LOWER(email) = $1 AND purpose = $2 AND user_id IS NOT DISTINCT FROM $3
     ORDER BY created_at DESC LIMIT 1`,
    [normalized, purpose, userId],
  )
  if (recent.rows.length > 0) {
    const elapsedSeconds = (Date.now() - new Date(recent.rows[0].created_at).getTime()) / 1000
    if (elapsedSeconds < OTP_RESEND_COOLDOWN_SECONDS) {
      const waitSeconds = Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsedSeconds)
      const err = new Error(`Please wait ${waitSeconds}s before requesting another code.`)
      err.status = 429
      err.retryAfter = waitSeconds
      throw err
    }
  }

  const code = generateSixDigitCode()
  const codeHash = hashOtp(code)

  await pool.query(
    `INSERT INTO otp_codes (email, purpose, code_hash, expires_at, user_id)
     VALUES ($1, $2, $3, NOW() + ($4 || ' minutes')::interval, $5)`,
    [normalized, purpose, codeHash, String(OTP_TTL_MINUTES), userId],
  )

  const delivery = await sendOtpEmail({ to: normalized, code, purpose })
  return { delivery, expiresInMinutes: OTP_TTL_MINUTES }
}

export async function verifyOtpCode({ email, purpose, code, userId = null }) {
  const normalized = normalizeEmail(email)
  const trimmedCode = String(code || '').trim()

  if (!/^\d{6}$/.test(trimmedCode)) {
    const err = new Error('Please enter a valid 6-digit code.')
    err.status = 400
    throw err
  }

  const res = await pool.query(
    `SELECT id, code_hash, attempts, expires_at, consumed_at
     FROM otp_codes
     WHERE LOWER(email) = $1 AND purpose = $2 AND user_id IS NOT DISTINCT FROM $3
     ORDER BY created_at DESC LIMIT 1`,
    [normalized, purpose, userId],
  )

  if (res.rows.length === 0) {
    const err = new Error('No verification code found. Please request a new one.')
    err.status = 400
    throw err
  }

  const record = res.rows[0]
  if (record.consumed_at) {
    const err = new Error('This code has already been used. Please request a new one.')
    err.status = 400
    throw err
  }

  if (new Date(record.expires_at).getTime() < Date.now()) {
    const err = new Error('This code has expired. Please request a new one.')
    err.status = 400
    throw err
  }

  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    const err = new Error('Too many failed attempts. Please request a new code.')
    err.status = 429
    throw err
  }

  if (hashOtp(trimmedCode) !== record.code_hash) {
    await pool.query(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1`, [record.id])
    const err = new Error('Invalid verification code.')
    err.status = 400
    throw err
  }

  await pool.query(`UPDATE otp_codes SET consumed_at = NOW() WHERE id = $1`, [record.id])
  return true
}

export function registerOtpRoutes(app, { route, authLimiter }) {
  function handleOtpError(res, err) {
    if (err && typeof err.status === 'number') {
      return res.status(err.status).json({
        error: err.message,
        ...(err.retryAfter ? { retryAfter: err.retryAfter } : {}),
      })
    }
    throw err
  }

  // Send registration OTP
  app.post('/api/auth/otp/send', authLimiter, route(async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' })
    }

    try {
      const result = await issueOtp({ email, purpose: 'register' })
      res.json({
        ok: true,
        message: 'Verification code sent.',
        expiresInMinutes: result.expiresInMinutes,
        mode: result.delivery.mode,
      })
    } catch (err) {
      return handleOtpError(res, err)
    }
  }))

  // Verify registration OTP
  app.post('/api/auth/otp/verify', authLimiter, route(async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    const code = req.body?.code
    if (!email) {
      return res.status(400).json({ error: 'Email is required.' })
    }

    try {
      await verifyOtpCode({ email, purpose: 'register', code })
      res.json({ ok: true, verified: true })
    } catch (err) {
      return handleOtpError(res, err)
    }
  }))

  // Forgot password: send OTP if user exists (generic response)
  app.post('/api/auth/forgot-password', authLimiter, route(async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' })
    }

    try {
      const userRes = await pool.query(`SELECT id FROM users WHERE LOWER(email) = $1 LIMIT 1`, [email])
      if (userRes.rows.length > 0) {
        await issueOtp({ email, purpose: 'forgot_password' })
      }
      res.json({
        ok: true,
        message: 'If an account exists for that email, a reset code has been sent.',
      })
    } catch (err) {
      return handleOtpError(res, err)
    }
  }))

  // Reset password: verify OTP, update password, invalidate all existing sessions
  app.post('/api/auth/reset-password', authLimiter, route(async (req, res) => {
    const email = normalizeEmail(req.body?.email)
    const code = req.body?.code
    const newPassword = String(req.body?.newPassword || '')

    if (!email || newPassword.length < 8) {
      return res.status(400).json({ error: 'Email and a password of at least 8 characters are required.' })
    }

    try {
      await verifyOtpCode({ email, purpose: 'forgot_password', code })
    } catch (err) {
      return handleOtpError(res, err)
    }

    const passwordHash = hashPassword(newPassword)
    const updated = await pool.query(
      `UPDATE users SET password_hash = $1 WHERE LOWER(email) = $2 RETURNING id`,
      [passwordHash, email],
    )

    if (updated.rows.length === 0) {
      return res.status(404).json({ error: 'Account not found.' })
    }

    // Invalidate all existing sessions for this user
    await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [updated.rows[0].id])

    res.json({ ok: true, message: 'Password updated. Please sign in again.' })
  }))
}
