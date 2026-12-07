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
      `SELECT id, kind, subject_id, payload, read_at, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY id DESC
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

    if (!['post', 'question'].includes(targetType) || !targetId) {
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
