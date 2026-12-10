// Account settings that need extra proof: changing the sign-in email and
// deleting the account. Password changes and "sign out everywhere" live in
// app.js next to the other auth routes.
import { clearSessionCookie, verifyPassword } from './auth.js'
import { campusFromEmail, pool, transaction } from './db.js'
import { sendEmailChangedNotice } from './mailer.js'
import { issueOtp, verifyOtpCode } from './otp.js'

const EMAIL_RE = /^[^\s@]+@[^\s@]+$/
const DELETE_CONFIRMATION = 'DELETE'

const normalizeEmail = (value) => String(value ?? '').trim().toLowerCase()

function fail(res, status, error) {
  return res.status(status).json({ error })
}

async function emailTaken(email, exceptUserId) {
  const { rows } = await pool.query(
    'SELECT 1 FROM users WHERE LOWER(email) = $1 AND id <> $2 LIMIT 1',
    [email, exceptUserId],
  )
  return Boolean(rows[0])
}

export function registerAccountRoutes(app, { route, requireAuth, loginLimiter, loadPrivateUser }) {
  // Step 1: check the password and the new address, then send it a code.
  app.post('/api/account/email/start', loginLimiter, requireAuth, route(async (req, res) => {
    const newEmail = normalizeEmail(req.body?.newEmail)
    const currentPassword = String(req.body?.currentPassword ?? '')

    if (!currentPassword || !verifyPassword(currentPassword, req.user.password_hash)) {
      return fail(res, 401, 'Current password is incorrect.')
    }
    if (!newEmail || newEmail.length > 254 || !EMAIL_RE.test(newEmail) || !campusFromEmail(newEmail)) {
      return fail(res, 400, 'Enter a valid email address.')
    }
    if (newEmail === normalizeEmail(req.user.email)) {
      return fail(res, 400, 'That is already your email.')
    }
    if (await emailTaken(newEmail, req.user.id)) {
      return fail(res, 409, 'That email is already registered.')
    }

    try {
      const result = await issueOtp({ email: newEmail, purpose: 'change_email', userId: req.user.id })
      res.json({ ok: true, expiresInMinutes: result.expiresInMinutes, mode: result.delivery.mode })
    } catch (err) {
      if (typeof err.status === 'number') {
        return res.status(err.status).json({ error: err.message, ...(err.retryAfter ? { retryAfter: err.retryAfter } : {}) })
      }
      throw err
    }
  }))

  // Step 2: the code from the new inbox switches the account over. Other
  // sessions are signed out and the old address is told about the change.
  app.post('/api/account/email/confirm', loginLimiter, requireAuth, route(async (req, res) => {
    const newEmail = normalizeEmail(req.body?.newEmail)
    if (!newEmail) return fail(res, 400, 'Enter the new email address.')

    try {
      await verifyOtpCode({ email: newEmail, purpose: 'change_email', code: req.body?.code, userId: req.user.id })
    } catch (err) {
      if (typeof err.status === 'number') return fail(res, err.status, err.message)
      throw err
    }
    // Someone may have registered it while the code was in flight.
    if (await emailTaken(newEmail, req.user.id)) {
      return fail(res, 409, 'That email is already registered.')
    }

    const oldEmail = req.user.email
    await pool.query(
      'UPDATE users SET email = $1, campus = $2, updated_at = NOW() WHERE id = $3',
      [newEmail, campusFromEmail(newEmail), req.user.id],
    )
    await pool.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.user.id, req.sessionId])
    await sendEmailChangedNotice({ to: oldEmail, newEmail })

    res.json({ ok: true, user: await loadPrivateUser(req.user.id) })
  }))

  // Deletes the account and everything it owns: posts, comments, messages,
  // and the groups it created (with their posts). Needs the password and the
  // word DELETE typed out.
  app.post('/api/account/delete', loginLimiter, requireAuth, route(async (req, res) => {
    const password = String(req.body?.password ?? '')
    const confirmation = String(req.body?.confirmation ?? '').trim()

    if (req.user.role === 'admin') {
      return fail(res, 403, 'Admin accounts are removed from the admin console.')
    }
    if (confirmation !== DELETE_CONFIRMATION) {
      return fail(res, 400, `Type ${DELETE_CONFIRMATION} to confirm.`)
    }
    if (!password || !verifyPassword(password, req.user.password_hash)) {
      return fail(res, 401, 'Password is incorrect.')
    }

    await transaction(async (client) => {
      // groups.owner_id is ON DELETE RESTRICT, so the user's groups go first,
      // along with the invitations pointing at them.
      await client.query(
        `DELETE FROM notifications
         WHERE kind = 'group_invite'
           AND subject_id IN (SELECT id FROM groups WHERE owner_id = $1)`,
        [req.user.id],
      )
      await client.query('DELETE FROM groups WHERE owner_id = $1', [req.user.id])
      await client.query('DELETE FROM users WHERE id = $1', [req.user.id])
    })

    res.setHeader('Set-Cookie', clearSessionCookie())
    res.json({ ok: true })
  }))
}
