import { pool } from './db.js'
import { parseId } from './validation.js'
import { loadVisiblePost } from './posts/queries.js'

export async function createNotification({ userId, kind, subjectId = null, payload = {} }, db = pool) {
  if (!userId) return
  await db.query(
    `INSERT INTO notifications (user_id, kind, subject_id, payload)
     VALUES ($1, $2, $3, $4)`,
    [userId, kind, subjectId, JSON.stringify(payload)],
  )
}

// The reporter must be able to see what they report: posts and comments
// follow post visibility, and a group only to its members (or invitees).
async function reportTargetExists(targetType, targetId, viewerId) {
  if (targetType === 'post') {
    return Boolean(await loadVisiblePost(targetId, viewerId))
  }
  if (targetType === 'comment') {
    const { rows } = await pool.query(
      'SELECT post_id FROM post_comments WHERE id = $1 AND deleted_at IS NULL',
      [targetId],
    )
    return Boolean(rows[0] && (await loadVisiblePost(rows[0].post_id, viewerId)))
  }
  if (targetType === 'user') {
    const { rows } = await pool.query(`SELECT 1 FROM users WHERE id = $1 AND role <> 'admin'`, [targetId])
    return Boolean(rows[0])
  }
  if (targetType === 'group') {
    const { rows } = await pool.query(
      'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2',
      [targetId, viewerId],
    )
    return Boolean(rows[0])
  }
  const { rows } = await pool.query('SELECT 1 FROM help_questions WHERE id = $1', [targetId])
  return Boolean(rows[0])
}

export function registerNotificationAndReportRoutes(app, { route, requireAuth, writeLimiter }) {
  // Newest first, `limit` at a time. Pass `before=<id>` (the last item shown)
  // for the next, older page. The unread count covers all notifications.
  app.get('/api/notifications', requireAuth, route(async (req, res) => {
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20))
    const before = req.query.before ? parseId(req.query.before) : null
    const params = [req.user.id, limit + 1]
    let olderThan = ''
    if (before) {
      params.push(before)
      olderThan = `AND (n.created_at, n.id) < (
        SELECT created_at, id FROM notifications WHERE id = $3 AND user_id = $1
      )`
    }
    const [{ rows }, unread] = await Promise.all([
      pool.query(
        `SELECT n.id, n.kind, n.subject_id, n.payload, n.read_at, n.created_at,
                gm.status AS invite_status
         FROM notifications n
         LEFT JOIN group_members gm
           ON n.kind = 'group_invite'
          AND gm.group_id = n.subject_id
          AND gm.user_id = n.user_id
         WHERE n.user_id = $1 AND n.created_at <= now() ${olderThan}
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT $2`,
        params,
      ),
      pool.query(
        'SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL AND created_at <= now()',
        [req.user.id],
      ),
    ])
    const hasMore = rows.length > limit
    const page = hasMore ? rows.slice(0, limit) : rows
    res.json({
      unreadCount: unread.rows[0].n,
      hasMore,
      notifications: page.map((r) => ({
        id: r.id,
        kind: r.kind,
        subjectId: r.subject_id,
        payload: r.payload || {},
        readAt: r.read_at,
        // For group invites: 'invited' while it can still be answered,
        // 'active' once accepted, null once declined or withdrawn.
        ...(r.kind === 'group_invite' ? { inviteStatus: r.invite_status || null } : {}),
        createdAt: r.created_at,
      })),
    })
  }))

  app.post('/api/notifications/read', requireAuth, route(async (req, res) => {
    const id = req.body?.id ? parseId(req.body.id) : null
    if (id) {
      await pool.query(
        `UPDATE notifications SET read_at = NOW() WHERE id = $1 AND user_id = $2 AND read_at IS NULL AND created_at <= now()`,
        [id, req.user.id],
      )
    } else {
      await pool.query(
        `UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL AND created_at <= now()`,
        [req.user.id],
      )
    }
    res.json({ ok: true })
  }))

  app.post('/api/reports', writeLimiter, requireAuth, route(async (req, res) => {
    const targetType = String(req.body?.targetType || '').trim().toLowerCase()
    const targetId = parseId(req.body?.targetId)
    const reason = String(req.body?.reason || '').trim()

    if (!['post', 'question', 'comment', 'user', 'group'].includes(targetType) || !targetId) {
      return res.status(400).json({ error: 'Valid targetType and targetId are required.' })
    }
    if (reason.length < 4 || reason.length > 500) {
      return res.status(400).json({ error: 'Provide a short reason (4–500 characters).' })
    }
    if (targetType === 'user' && targetId === req.user.id) {
      return res.status(400).json({ error: 'You cannot report yourself.' })
    }
    if (!(await reportTargetExists(targetType, targetId, req.user.id))) {
      return res.status(404).json({ error: 'That item no longer exists.' })
    }

    const duplicate = await pool.query(
      `SELECT 1 FROM reports
       WHERE reporter_id = $1 AND target_type = $2 AND target_id = $3 AND status = 'open'
       LIMIT 1`,
      [req.user.id, targetType, targetId],
    )
    if (duplicate.rows[0]) {
      return res.status(409).json({ error: 'You already reported this. Moderators will review it.' })
    }

    const inserted = await pool.query(
      `INSERT INTO reports (reporter_id, target_type, target_id, reason)
       VALUES ($1, $2, $3, $4)
       RETURNING id, target_type, target_id, reason, status, created_at`,
      [req.user.id, targetType, targetId, reason],
    )

    res.status(201).json({ report: inserted.rows[0] })
  }))
}
