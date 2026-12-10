import { pool } from './db.js'
import { parseId } from './validation.js'

export function registerBookmarkRoutes(app, { route, requireAuth, writeLimiter }) {
  app.get('/api/bookmarks', requireAuth, route(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT b.post_id
       FROM bookmarks b
       JOIN posts p ON p.id = b.post_id
       WHERE b.user_id = $1 AND p.deleted_at IS NULL
       ORDER BY b.created_at DESC`,
      [req.user.id],
    )
    res.json({ postIds: rows.map((r) => Number(r.post_id)) })
  }))

  app.post('/api/bookmarks/:postId', writeLimiter, requireAuth, route(async (req, res) => {
    const postId = parseId(req.params.postId)
    if (!postId) return res.status(400).json({ error: 'Invalid post id.' })

    const postRes = await pool.query(
      `SELECT id FROM posts WHERE id = $1 AND deleted_at IS NULL`,
      [postId],
    )
    if (!postRes.rows[0]) {
      return res.status(404).json({ error: 'Post not found.' })
    }

    const removed = await pool.query(
      `DELETE FROM bookmarks WHERE user_id = $1 AND post_id = $2`,
      [req.user.id, postId],
    )
    let saved = false
    if (removed.rowCount === 0) {
      await pool.query(
        `INSERT INTO bookmarks (user_id, post_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [req.user.id, postId],
      )
      saved = true
    }

    const all = await pool.query(
      `SELECT b.post_id
       FROM bookmarks b
       JOIN posts p ON p.id = b.post_id
       WHERE b.user_id = $1 AND p.deleted_at IS NULL
       ORDER BY b.created_at DESC`,
      [req.user.id],
    )
    res.json({
      ok: true,
      saved,
      postIds: all.rows.map((r) => Number(r.post_id)),
    })
  }))
}
