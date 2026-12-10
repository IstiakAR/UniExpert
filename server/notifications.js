import { pool } from './db.js'
import { parseId } from './validation.js'

export async function createNotification({ userId, kind, subjectId = null, payload = {} }) {
  if (!userId) return
  await pool.query(
    `INSERT INTO notifications (user_id, kind, subject_id, payload)
     VALUES ($1, $2, $3, $4)`,
    [userId, kind, subjectId, JSON.stringify(payload)],
  )
}

export function registerNotificationAndReportRoutes(app, { route, requireAuth, writeLimiter }) {
  app.get('/api/notifications', requireAuth, route(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT n.id, n.kind, n.subject_id, n.payload, n.read_at, n.created_at,
              gm.status AS invite_status
       FROM notifications n
       LEFT JOIN group_members gm
         ON n.kind = 'group_invite'
        AND gm.group_id = n.subject_id
        AND gm.user_id = n.user_id
       WHERE n.user_id = $1
       ORDER BY n.id DESC
       LIMIT 25`,
      [req.user.id],
    )
    const unreadCount = rows.filter((r) => !r.read_at).length
    res.json({
      unreadCount,
      notifications: rows.map((r) => ({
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
        `UPDATE notifications SET read_at = NOW() WHERE id = $1 AND user_id = $2 AND read_at IS NULL`,
        [id, req.user.id],
      )
    } else {
      await pool.query(
        `UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`,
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

    const inserted = await pool.query(
      `INSERT INTO reports (reporter_id, target_type, target_id, reason)
       VALUES ($1, $2, $3, $4)
       RETURNING id, target_type, target_id, reason, status, created_at`,
      [req.user.id, targetType, targetId, reason],
    )

    res.status(201).json({ report: inserted.rows[0] })
  }))
}
