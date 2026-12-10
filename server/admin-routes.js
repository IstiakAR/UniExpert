import express from 'express'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import {
  ADMIN_COOKIE_NAME,
  ADMIN_SESSION_TTL_MS,
  adminCsrfCookie,
  adminSessionCookie,
  clearAdminCookies,
  createAdminToken,
  createCsrfToken,
  hashAdminToken,
  validCsrf,
} from './admin-auth.js'
import { audit, logAdmin } from './audit.js'
import { parseCookies, verifyPassword } from './auth.js'
import { config } from './config.js'
import { pool, query, transaction } from './db.js'
import { createRateLimiter } from './rate-limit.js'
import { asString, parseId } from './validation.js'
import { createNotification } from './notifications.js'

const adminLoginLimiter = createRateLimiter({
  name: 'admin-login',
  windowMs: 15 * 60 * 1000,
  max: config.rateLimit.adminLogin.max,
})

// Tables whose contents are safe to browse in the console. Anything holding
// secrets or heavy binary payloads is deliberately excluded even though the
// connection itself is read-only.
const BROWSABLE_TABLES = new Set([
  'users',
  'sessions',
  'admin_sessions',
  'posts',
  'post_reactions',
  'post_comments',
  'requests',
  'follows',
  'groups',
  'group_members',
  'events',
  'event_attendees',
  'job_listings',
  'lost_found_items',
  'conversations',
  'conversation_members',
  'messages',
  'notifications',
  'verification_requests',
  'role_change_requests',
  'media',
  'post_media',
  'audit_logs',
  'schema_migrations',
])

// Columns hidden from the console even in browsable tables.
const HIDDEN_COLUMNS = new Set([
  'password_hash',
  'token_hash',
  'evidence_data',
  'evidence_mime',
])

const MAX_PAGE_SIZE = 100
const IDENTIFIER_RE = /^[a-z_][a-z0-9_]{0,62}$/

const shapeAdminUser = (row) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  campus: row.campus,
  department: row.department,
  status: row.status,
  joinedAt: row.created_at,
  lastLoginAt: row.last_login_at ?? null,
})

function fail(res, status, message) {
  return res.status(status).json({ error: message })
}

const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next)

// Wraps a mutating handler with the CSRF check, so every state change in the
// console requires the double-submit token without repeating the guard.
const userAction = (handler) =>
  route(async (req, res) => {
    if (requireAdminCsrf(req, res)) return
    return handler(req, res)
  })

function requestMeta(req) {
  return {
    ip: req.ip ?? null,
    userAgent: asString(req.get('user-agent')).slice(0, 300) || null,
  }
}

async function startAdminSession(req, res, user) {
  const token = createAdminToken()
  const csrf = createCsrfToken()
  const expiresAt = Date.now() + ADMIN_SESSION_TTL_MS
  const meta = requestMeta(req)

  await query('DELETE FROM admin_sessions WHERE expires_at <= $1', [Date.now()])
  await query(
    `INSERT INTO admin_sessions (token_hash, user_id, expires_at, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5)`,
    [hashAdminToken(token), user.id, expiresAt, meta.ip, meta.userAgent],
  )

  res.append('Set-Cookie', adminSessionCookie(token))
  res.append('Set-Cookie', adminCsrfCookie(csrf))
  return csrf
}

// Attaches req.adminUser for console requests. Always succeeds; endpoints
// decide whether a session is required. This keeps the "is anyone logged in"
// probe and the actual login route simple.
async function loadAdminSession(req, _res, next) {
  req.adminUser = null
  req.adminSessionHash = null

  try {
    const header = req.headers.cookie
    if (!header) return next()

    const cookies = parseCookies(header)
    req.adminCsrfToken = cookies['uniexpert_admin_csrf'] ?? null
    const token = cookies[ADMIN_COOKIE_NAME]
    if (!token) return next()

    const hash = hashAdminToken(token)
    const { rows } = await query(
      `SELECT s.token_hash, s.expires_at, s.user_id,
              u.id, u.name, u.email, u.role, u.campus, u.department, u.status,
              u.created_at
       FROM admin_sessions AS s
       JOIN users AS u ON u.id = s.user_id
       WHERE s.token_hash = $1`,
      [hash],
    )
    const row = rows[0]

    if (!row || Number(row.expires_at) <= Date.now() || row.role !== 'admin') {
      if (row) {
        await query('DELETE FROM admin_sessions WHERE token_hash = $1', [hash])
      }
      return next()
    }

    req.adminUser = row
    req.adminSessionHash = row.token_hash
    next()
  } catch (error) {
    next(error)
  }
}

function requireAdmin(req, res, next) {
  if (!req.adminUser) return fail(res, 401, 'Admin sign-in required.')
  next()
}

const requireAdminCsrf = (req, res) => {
  if (!validCsrf(req)) {
    return res.status(403).json({ error: 'Your console session expired. Sign in again.' })
  }
  return null
}

export function createAdminRouter() {
  const router = express.Router()

  router.use(express.json({ limit: '32kb' }))
  router.use(loadAdminSession)

  // No caching anywhere in the console; responses contain personal data.
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    next()
  })

  // ---------- Session ----------

  router.get('/session', (req, res) => {
    if (!req.adminUser) {
      res.json({ user: null, csrfToken: req.adminCsrfToken ?? null })
      return
    }
    res.json({
      user: shapeAdminUser(req.adminUser),
      csrfToken: req.adminCsrfToken ?? null,
    })
  })

  router.post('/login', adminLoginLimiter, route(async (req, res) => {
    const email = asString(req.body?.email).trim().toLowerCase()
    const password = asString(req.body?.password)

    if (!email || email.length > 254 || !password || password.length > 200) {
      return fail(res, 401, 'Wrong email or password.')
    }

    const { rows } = await query('SELECT * FROM users WHERE email = $1', [email])
    const user = rows[0]

    // Compare against a dummy hash when the account does not exist so the
    // response time does not reveal which emails are registered admins.
    const ok = user
      ? verifyPassword(password, user.password_hash)
      : verifyPassword(password, 'x:'.padEnd(130, '0'))

    if (!ok || !user || user.role !== 'admin') {
      logAdmin({ ...req, user: null }, 'admin.login.failed', { email })
      audit({ ...req, user: null }, 'admin.login.failed', {
        target: `email:${email}`,
        detail: { ip: req.ip },
      })
      return fail(res, 401, 'Wrong email or password.')
    }

    const csrfToken = await startAdminSession(req, res, user)
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]).catch(() => {})

    logAdmin({ ...req, user }, 'admin.login')
    audit({ ...req, user }, 'admin.login', { target: `user:${user.id}` })

    res.json({ user: shapeAdminUser(user), csrfToken })
  }))

  router.post('/logout', route(async (req, res) => {
    if (req.adminSessionHash) {
      await query('DELETE FROM admin_sessions WHERE token_hash = $1', [
        req.adminSessionHash,
      ])
      logAdmin(req, 'admin.logout')
      audit(req, 'admin.logout', { target: `user:${req.adminUser.id}` })
    }
    res.setHeader('Set-Cookie', clearAdminCookies())
    res.json({ ok: true })
  }))

  // ---------- Role change requests ----------

  router.get('/role-requests', requireAdmin, route(async (_req, res) => {
    const { rows } = await query(
      `SELECT r.id, r.user_id, r.previous_role AS "currentRole",
              r.requested_role AS "requestedRole", r.evidence_name AS "evidenceName",
              r.evidence_mime AS "evidenceMime", r.status, r.created_at,
              u.name AS "userName", u.email AS "userEmail", u.department
       FROM role_change_requests AS r
       JOIN users AS u ON u.id = r.user_id
       WHERE r.status = 'pending'
       ORDER BY r.created_at ASC`,
    )
    res.json({ requests: rows })
  }))

  router.get('/role-requests/:id/evidence', requireAdmin, route(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return fail(res, 400, 'That request id is invalid.')

    const { rows } = await query(
      'SELECT user_id, evidence_data, evidence_name, evidence_mime FROM role_change_requests WHERE id = $1',
      [id],
    )
    if (!rows[0]) return fail(res, 404, 'That document is no longer available.')

    const { evidence_data: data, evidence_name: name, evidence_mime: mime } = rows[0]
    audit(req, 'admin.role_request.evidence', {
      target: `role_request:${id}`,
      detail: { userId: rows[0].user_id, mime },
    })

    res.setHeader('Content-Type', mime)
    res.setHeader(
      'Content-Disposition',
      `${mime === 'application/pdf' ? 'attachment' : 'inline'}; filename="${name.replace(/["\\\r\n]/g, '_')}"`,
    )
    res.send(Buffer.from(String(data).split(',')[1] || '', 'base64'))
  }))

  router.patch('/role-requests/:id', requireAdmin, userAction(async (req, res) => {
    const id = parseId(req.params.id)
    const decision = asString(req.body?.decision)
    if (!id || !['approved', 'rejected'].includes(decision)) {
      return fail(res, 400, 'Choose approve or reject for a valid request.')
    }

    const result = await transaction(async (client) => {
      const locked = await client.query(
        'SELECT * FROM role_change_requests WHERE id = $1 FOR UPDATE',
        [id],
      )
      const roleRequest = locked.rows[0]
      if (!roleRequest || roleRequest.status !== 'pending') return null

      if (decision === 'approved') {
        await client.query(
          'UPDATE users SET role = $1, updated_at = now() WHERE id = $2',
          [roleRequest.requested_role, roleRequest.user_id],
        )
      }
      const updated = await client.query(
        `UPDATE role_change_requests
         SET status = $1, reviewed_by = $2, reviewed_at = now()
         WHERE id = $3
         RETURNING id, user_id, previous_role AS "currentRole", requested_role AS "requestedRole", status`,
        [decision, req.adminUser.id, id],
      )
      return updated.rows[0]
    })

    if (!result) return fail(res, 409, 'That request has already been reviewed.')
    audit(req, 'admin.role_request.decision', {
      target: `role_request:${id}`,
      detail: { decision, userId: result.user_id },
    })
    res.json({ request: result })
  }))

  // ---------- Overview ----------

  router.get('/overview', requireAdmin, route(async (_req, res) => {
    const counts = await query(`
      SELECT
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM users WHERE status = 'pending') AS pending_users,
        (SELECT COUNT(*) FROM users WHERE created_at > now() - interval '7 days') AS new_users_7d,
        (SELECT COUNT(*) FROM users WHERE last_login_at > now() - interval '1 day') AS active_24h,
        (SELECT COUNT(*) FROM posts WHERE deleted_at IS NULL) AS posts,
        (SELECT COUNT(*) FROM posts WHERE created_at > now() - interval '1 day') AS posts_24h,
        (SELECT COUNT(*) FROM post_comments WHERE deleted_at IS NULL) AS comments,
        (SELECT COUNT(*) FROM role_change_requests WHERE status = 'pending') AS pending_role_requests,
        (SELECT COUNT(*) FROM admin_sessions WHERE expires_at > $1) AS admin_sessions,
        (SELECT COUNT(*) FROM audit_logs) AS audit_events
    `, [Date.now()])

    const roleBreakdown = await query(
      `SELECT role, COUNT(*)::int AS count FROM users GROUP BY role ORDER BY count DESC`,
    )

    const daily = await query(`
      SELECT to_char(day, 'YYYY-MM-DD') AS day,
             (SELECT COUNT(*)::int FROM users WHERE created_at::date = day) AS signups,
             (SELECT COUNT(*)::int FROM posts WHERE created_at::date = day) AS posts
      FROM generate_series(now()::date - interval '13 days', now()::date, '1 day') AS day
      ORDER BY day
    `)

    res.json({
      counts: counts.rows[0],
      roles: roleBreakdown.rows,
      daily: daily.rows,
    })
  }))

  // ---------- Users ----------

  router.get('/users', requireAdmin, route(async (req, res) => {
    const q = asString(req.query.q).trim().slice(0, 100)
    const role = asString(req.query.role).trim()
    const status = asString(req.query.status).trim()
    const page = Math.max(1, Number(req.query.page) || 1)
    const perPage = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.perPage) || 25))

    const where = []
    const params = []
    if (q) {
      params.push(`%${q}%`)
      where.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length})`)
    }
    if (['student', 'alumni', 'faculty', 'expert', 'admin'].includes(role)) {
      params.push(role)
      where.push(`role = $${params.length}`)
    }
    if (['pending', 'verified', 'rejected'].includes(status)) {
      params.push(status)
      where.push(`status = $${params.length}`)
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''

    const total = await query(
      `SELECT COUNT(*)::int AS count FROM users ${clause}`,
      params,
    )
    params.push(perPage, (page - 1) * perPage)
    const { rows } = await query(
      `SELECT id, name, email, role, campus, department, status, created_at, last_login_at
       FROM users ${clause}
       ORDER BY id DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    )

    res.json({
      users: rows.map(shapeAdminUser),
      total: total.rows[0].count,
      page,
      perPage,
    })
  }))

  router.patch('/users/:id/status', requireAdmin, userAction(async (req, res) => {
    const id = parseId(req.params.id)
    const status = asString(req.body?.status)
    const reason = asString(req.body?.reason).trim().slice(0, 300)
    if (!id || !['verified', 'rejected', 'pending'].includes(status)) {
      return fail(res, 400, 'Pick a valid user status.')
    }

    const { rows } = await query(
      `UPDATE users SET status = $1, updated_at = now() WHERE id = $2
       RETURNING id, name, email, role, campus, department, status, created_at`,
      [status, id],
    )
    if (!rows[0]) return fail(res, 404, 'No such user.')
    await createNotification({
      userId: id,
      kind: 'verification_update',
      subjectId: id,
      payload: { status, reason: reason || null },
    })
    audit(req, 'admin.user.status', { target: `user:${id}`, detail: { status, reason: reason || undefined } })
    res.json({ user: shapeAdminUser(rows[0]) })
  }))

  router.patch('/users/:id/role', requireAdmin, userAction(async (req, res) => {
    const id = parseId(req.params.id)
    const role = asString(req.body?.role)
    if (!id || !['student', 'alumni', 'faculty', 'expert', 'admin'].includes(role)) {
      return fail(res, 400, 'Pick a valid role.')
    }

    const result = await transaction(async (client) => {
      if (role !== 'admin') {
        // Never remove the final admin account. Locking the rows (not the
        // aggregate) keeps this consistent under concurrent changes.
        const admins = await client.query(
          `SELECT id FROM users WHERE role = 'admin' FOR UPDATE`,
        )
        const target = await client.query('SELECT role FROM users WHERE id = $1', [id])
        if (!target.rows[0]) return { error: 404 }
        if (target.rows[0].role === 'admin' && admins.rowCount <= 1) {
          return { error: 'last-admin' }
        }
      }
      const updated = await client.query(
        `UPDATE users SET role = $1, updated_at = now() WHERE id = $2
         RETURNING id, name, email, role, campus, department, status, created_at`,
        [role, id],
      )
      return { user: updated.rows[0] }
    })

    if (result.error === 404) return fail(res, 404, 'No such user.')
    if (result.error === 'last-admin') {
      return fail(res, 409, 'You cannot remove the last admin account.')
    }
    audit(req, 'admin.user.role', { target: `user:${id}`, detail: { role } })
    res.json({ user: shapeAdminUser(result.user) })
  }))

  // ---------- Audit log ----------

  router.get('/logs', requireAdmin, route(async (req, res) => {
    const action = asString(req.query.action).trim().slice(0, 60)
    const page = Math.max(1, Number(req.query.page) || 1)
    const perPage = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(req.query.perPage) || 50))

    const where = []
    const params = []
    if (action) {
      params.push(`${action}%`)
      where.push(`l.action LIKE $${params.length}`)
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''

    const total = await query(
      `SELECT COUNT(*)::int AS count FROM audit_logs l ${clause}`,
      params,
    )
    params.push(perPage, (page - 1) * perPage)
    const { rows } = await query(
      `SELECT l.id, l.action, l.target, l.detail, l.ip, l.created_at,
              u.email AS actor_email, u.name AS actor_name
       FROM audit_logs AS l
       LEFT JOIN users AS u ON u.id = l.actor_id
       ${clause}
       ORDER BY l.id DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    )

    res.json({ logs: rows, total: total.rows[0].count, page, perPage })
  }))

  // ---------- Database browser (read-only) ----------

  router.get('/db/tables', requireAdmin, route(async (_req, res) => {
    const { rows } = await query(`
      SELECT t.table_name,
             (SELECT COUNT(*)::int
              FROM pg_attribute a
              WHERE a.attrelid = format('%I', t.table_name)::regclass
                AND a.attnum > 0 AND NOT a.attisdropped) AS column_count
      FROM information_schema.tables t
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      ORDER BY t.table_name
    `)
    res.json({
      tables: rows.map((row) => ({
        ...row,
        browsable: BROWSABLE_TABLES.has(row.table_name),
      })),
    })
  }))

  router.get('/db/tables/:name', requireAdmin, route(async (req, res) => {
    const name = String(req.params.name)
    if (!IDENTIFIER_RE.test(name) || !BROWSABLE_TABLES.has(name)) {
      return fail(res, 404, 'That table is not available in the console.')
    }

    const columns = await query(
      `SELECT column_name, data_type, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position`,
      [name],
    )

    const visible = columns.rows.filter(
      (column) => !HIDDEN_COLUMNS.has(column.column_name),
    )
    const page = Math.max(1, Number(req.query.page) || 1)
    const perPage = Math.min(50, Math.max(1, Number(req.query.perPage) || 25))

    // Identifiers are whitelisted above and quoted; LIMIT/OFFSET are numbers.
    const { rows } = await query(
      `SELECT ${visible.map((c) => `"${c.column_name}"`).join(', ')}
       FROM "${name}"
       ORDER BY 1 DESC
       LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`,
    )
    const total = await query(`SELECT COUNT(*)::int AS count FROM "${name}"`)

    audit(req, 'admin.db.browse', {
      target: `table:${name}`,
      detail: { page, perPage },
    })

    res.json({
      name,
      columns: visible,
      rows,
      total: total.rows[0].count,
      page,
      perPage,
    })
  }))

  // Read-only query runner. The database role may be able to write, so this
  // checks the statement itself, runs it inside a read-only transaction, and
  // caps both time and rows.
  router.post('/db/query', requireAdmin, route(async (req, res) => {
    if (requireAdminCsrf(req, res)) return

    const sql = asString(req.body?.sql).trim()
    if (!sql) return fail(res, 400, 'Write a query first.')
    if (sql.length > 4000) return fail(res, 400, 'Keep queries under 4000 characters.')

    const withoutTrailing = sql.replace(/;\s*$/, '')
    if (withoutTrailing.includes(';')) {
      return fail(res, 400, 'Run one statement at a time.')
    }
    if (!/^(select|with)\b/i.test(withoutTrailing)) {
      return fail(res, 400, 'Only SELECT and WITH queries are allowed.')
    }
    if (/\$\$|\b(pg_sleep|pg_read_file|pg_ls_dir|lo_import|lo_export|dblink)\b|information_schema\.role_|pg_authid|pg_shadow/i.test(withoutTrailing)) {
      return fail(res, 400, 'That query is not allowed.')
    }

    const started = Date.now()
    const client = await pool.connect()
    try {
      // READ ONLY is enforced by Postgres, not just by the regex above: any
      // write attempted through a CTE or a volatile function fails here.
      await client.query('BEGIN TRANSACTION READ ONLY')
      await client.query("SET LOCAL statement_timeout = '5s'")
      const result = await client.query(withoutTrailing)
      await client.query('ROLLBACK')

      const rows = (result.rows ?? []).slice(0, 200)
      audit(req, 'admin.db.query', {
        detail: {
          sql: withoutTrailing.slice(0, 2000),
          rowCount: result.rowCount ?? rows.length,
          ms: Date.now() - started,
        },
      })

      res.json({
        columns: (result.fields ?? []).map((field) => field.name),
        rows,
        rowCount: result.rowCount ?? rows.length,
        truncated: (result.rows ?? []).length > rows.length,
        ms: Date.now() - started,
      })
    } catch (error) {
      try {
        await client.query('ROLLBACK')
      } catch {
        // Already rolled back by the error.
      }
      // Query errors are useful to an admin and never contain credentials.
      return fail(res, 400, error.message)
    } finally {
      client.release()
    }
  }))


  // ---------- Tag Management (Approve / Merge / Delete) ----------

  router.get('/tags', requireAdmin, route(async (_req, res) => {
    const { rows } = await query(`
      SELECT t.id, t.slug, t.label, t.domain, t.status, t.created_at,
             COUNT(DISTINCT pt.post_id)::int AS post_count,
             COUNT(DISTINCT hqt.question_id)::int AS question_count
      FROM tags t
      LEFT JOIN post_tags pt ON pt.tag_id = t.id
      LEFT JOIN help_question_tags hqt ON hqt.tag_id = t.id
      GROUP BY t.id
      ORDER BY (t.status = 'pending') DESC, post_count DESC, t.slug ASC
    `)
    res.json({ tags: rows })
  }))

  router.patch('/tags/:id', requireAdmin, userAction(async (req, res) => {
    const id = parseId(req.params.id)
    const status = asString(req.body?.status)
    if (!id || !['approved', 'pending'].includes(status)) {
      return fail(res, 400, 'Valid tag id and status are required.')
    }
    const { rows } = await query(
      `UPDATE tags SET status = $1 WHERE id = $2 RETURNING *`,
      [status, id],
    )
    if (!rows[0]) return fail(res, 404, 'Tag not found.')
    audit(req, 'admin.tag.status', { target: `tag:${id}`, detail: { status } })
    res.json({ tag: rows[0] })
  }))

  router.post('/tags/merge', requireAdmin, userAction(async (req, res) => {
    const sourceId = parseId(req.body?.sourceTagId)
    const targetId = parseId(req.body?.targetTagId)
    if (!sourceId || !targetId || sourceId === targetId) {
      return fail(res, 400, 'Choose two different tags to merge.')
    }
    const merged = await transaction(async (client) => {
      const check = await client.query(`SELECT id FROM tags WHERE id IN ($1, $2)`, [sourceId, targetId])
      if (check.rowCount < 2) return false
      await client.query(`INSERT INTO post_tags (post_id, tag_id) SELECT post_id, $2 FROM post_tags WHERE tag_id = $1 ON CONFLICT DO NOTHING`, [sourceId, targetId])
      await client.query(`INSERT INTO help_question_tags (question_id, tag_id) SELECT question_id, $2 FROM help_question_tags WHERE tag_id = $1 ON CONFLICT DO NOTHING`, [sourceId, targetId])
      await client.query(`INSERT INTO tag_follows (user_id, tag_id) SELECT user_id, $2 FROM tag_follows WHERE tag_id = $1 ON CONFLICT DO NOTHING`, [sourceId, targetId])
      await client.query(`INSERT INTO user_expertise_tags (user_id, tag_id, status, reason, verified_by) SELECT user_id, $2, status, reason, verified_by FROM user_expertise_tags WHERE tag_id = $1 ON CONFLICT DO NOTHING`, [sourceId, targetId])
      await client.query(`DELETE FROM tags WHERE id = $1`, [sourceId])
      return true
    })
    if (!merged) return fail(res, 404, 'One or both tags were not found.')
    audit(req, 'admin.tag.merge', { target: `tag:${targetId}`, detail: { sourceId, targetId } })
    res.json({ ok: true })
  }))

  router.delete('/tags/:id', requireAdmin, userAction(async (req, res) => {
    const id = parseId(req.params.id)
    if (!id) return fail(res, 400, 'Invalid tag id.')
    const deleted = await query(`DELETE FROM tags WHERE id = $1 RETURNING id, slug`, [id])
    if (!deleted.rows[0]) return fail(res, 404, 'Tag not found.')
    audit(req, 'admin.tag.delete', { target: `tag:${id}`, detail: { slug: deleted.rows[0].slug } })
    res.json({ ok: true })
  }))

  // ---------- Per-Tag Expertise Verification ----------

  router.get('/expertise-tags', requireAdmin, route(async (_req, res) => {
    const { rows } = await query(`
      SELECT uet.user_id, uet.tag_id, uet.status, uet.reason, uet.updated_at,
             u.name AS user_name, u.email AS user_email, u.role AS user_role,
             t.slug AS tag_slug, t.label AS tag_label, t.domain AS tag_domain
      FROM user_expertise_tags uet
      JOIN users u ON u.id = uet.user_id
      JOIN tags t ON t.id = uet.tag_id
      ORDER BY (uet.status = 'pending') DESC, uet.updated_at DESC
    `)
    res.json({ items: rows })
  }))

  router.patch('/expertise-tags', requireAdmin, userAction(async (req, res) => {
    const userId = parseId(req.body?.userId)
    const tagId = parseId(req.body?.tagId)
    const status = asString(req.body?.status)
    const reason = asString(req.body?.reason).trim().slice(0, 300)
    if (!userId || !tagId || !['verified', 'rejected', 'revoked', 'pending'].includes(status)) {
      return fail(res, 400, 'Valid userId, tagId, and status are required.')
    }
    const { rows } = await query(
      `INSERT INTO user_expertise_tags (user_id, tag_id, status, reason, verified_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (user_id, tag_id)
       DO UPDATE SET status = EXCLUDED.status, reason = EXCLUDED.reason, verified_by = EXCLUDED.verified_by, updated_at = NOW()
       RETURNING *`,
      [userId, tagId, status, reason || null, req.adminUser.id],
    )
    await createNotification({
      userId,
      kind: 'expertise_verification',
      subjectId: tagId,
      payload: { status, reason: reason || null },
    })
    audit(req, 'admin.expertise_tag.update', { target: `user:${userId}:tag:${tagId}`, detail: { status } })
    res.json({ item: rows[0] })
  }))

  // ---------- Reports & Moderation ----------

  router.get('/reports', requireAdmin, route(async (_req, res) => {
    const { rows } = await query(`
      SELECT r.*, u.name AS reporter_name, u.email AS reporter_email,
             COALESCE(p.body, pc.body, hq.title, tu.name, g.name) AS post_body,
             hq.title AS question_title
      FROM reports r
      JOIN users u ON u.id = r.reporter_id
      LEFT JOIN posts p ON r.target_type = 'post' AND p.id = r.target_id
      LEFT JOIN post_comments pc ON r.target_type = 'comment' AND pc.id = r.target_id
      LEFT JOIN help_questions hq ON r.target_type = 'question' AND hq.id = r.target_id
      LEFT JOIN users tu ON r.target_type = 'user' AND tu.id = r.target_id
      LEFT JOIN groups g ON r.target_type = 'group' AND g.id = r.target_id
      ORDER BY (r.status = 'open') DESC, r.id DESC
      LIMIT 100
    `)
    res.json({ reports: rows })
  }))

  router.patch('/reports/:id', requireAdmin, userAction(async (req, res) => {
    const id = parseId(req.params.id)
    const decision = asString(req.body?.decision)
    const removeContent = Boolean(req.body?.removeContent)
    const note = asString(req.body?.note).trim().slice(0, 300)
    if (!id || !['resolved', 'dismissed'].includes(decision)) {
      return fail(res, 400, 'Valid report id and decision are required.')
    }

    const updated = await transaction(async (client) => {
      const rRes = await client.query(`SELECT * FROM reports WHERE id = $1 FOR UPDATE`, [id])
      const report = rRes.rows[0]
      if (!report) return null
      if (decision === 'resolved' && removeContent) {
        if (report.target_type === 'post') {
          await client.query(`UPDATE posts SET deleted_at = NOW() WHERE id = $1`, [report.target_id])
        } else if (report.target_type === 'question') {
          await client.query(`DELETE FROM help_questions WHERE id = $1`, [report.target_id])
        } else if (report.target_type === 'comment') {
          await client.query(`UPDATE post_comments SET deleted_at = NOW() WHERE id = $1`, [report.target_id])
        }
      }
      const resRow = await client.query(
        `UPDATE reports
         SET status = $1, resolution_note = $2, resolved_by = $3, resolved_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [decision, note || null, req.adminUser.id, id],
      )
      return resRow.rows[0]
    })

    if (!updated) return fail(res, 404, 'Report not found.')
    audit(req, 'admin.report.decision', { target: `report:${id}`, detail: { decision, removeContent } })
    res.json({ report: updated })
  }))

  // Unknown console endpoints answer in JSON, never with the HTML shell.
  router.use((req, res) => {
    res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` })
  })

  return router
}

// Serves the built admin console in production from /admin.
export function attachAdminStatic(app) {
  const distDir = fileURLToPath(new URL('../dist/admin/', import.meta.url))
  if (!existsSync(join(distDir, 'index.html'))) return

  // The console is a private surface: no indexing, no framing, no inline
  // script, and no third-party connections. Styles allow inline because the
  // pages set a few one-off widths via style attributes.
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ')

  app.use('/admin', (req, res, next) => {
    res.setHeader('Content-Security-Policy', csp)
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    // The HTML shell and JS must revalidate so a deploy is picked up; static
    // assets are small enough that this costs nothing.
    res.setHeader('Cache-Control', 'no-cache')
    next()
  })

  // The console's HTML uses relative asset paths (./app.js), which resolve
  // against /admin/ rather than /admin. Redirect the bare path so the browser
  // never asks the member app for /app.js.
  app.get('/admin', (req, res, next) => {
    if (req.path !== '/admin') return next()
    const query = req.originalUrl.includes('?')
      ? req.originalUrl.slice(req.originalUrl.indexOf('?'))
      : ''
    res.redirect(301, `/admin/${query}`)
  })

  app.use('/admin', express.static(distDir, { index: false }))
  app.get(/^\/admin(\/.*)?$/, (req, res, next) => {
    // API paths must never fall through to the single-page shell.
    if (req.method !== 'GET' || req.path.startsWith('/admin/api')) return next()
    res.sendFile(join(distDir, 'index.html'))
  })
}
