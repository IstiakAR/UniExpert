import { pool } from './db.js'

export const DOMAINS = [
  { id: 'academics', label: 'Academics', description: 'Courses, notes, thesis, and department study resources.' },
  { id: 'career', label: 'Career', description: 'Jobs, internships, BCS, banking, and CV reviews.' },
  { id: 'higher-studies', label: 'Higher Studies', description: 'IELTS, GRE, scholarships, SOPs, and research.' },
  { id: 'skills-projects', label: 'Skills & Projects', description: 'Web dev, English, design, hackathons, and team-ups.' },
  { id: 'community', label: 'Community', description: 'Volunteering, startups, NGOs, and campus initiatives.' },
  { id: 'campus-life', label: 'Campus Life', description: 'Halls, clubs, campus events, and buy/sell.' },
]

export const DOMAIN_IDS = new Set(DOMAINS.map((d) => d.id))

export function normalizeTagSlug(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32)
}

export function cleanTagList(tagsInput) {
  if (!Array.isArray(tagsInput)) return []
  const seen = new Set()
  const out = []
  for (const item of tagsInput) {
    const slug = normalizeTagSlug(typeof item === 'string' ? item : item?.slug || item?.label)
    if (slug && !seen.has(slug)) {
      seen.add(slug)
      out.push(slug)
    }
    if (out.length >= 5) break
  }
  return out
}

export async function attachTagsToPost(postId, domain, tagSlugs, userId) {
  const validDomain = DOMAIN_IDS.has(domain) ? domain : 'academics'
  for (const slug of tagSlugs.slice(0, 5)) {
    const label = `#${slug}`
    const existing = await pool.query(
      `SELECT id FROM tags WHERE slug = $1 LIMIT 1`,
      [slug],
    )
    let tagId = existing.rows[0]?.id
    if (!tagId) {
      const inserted = await pool.query(
        `INSERT INTO tags (slug, label, domain, status, created_by)
         VALUES ($1, $2, $3, 'pending', $4)
         ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
         RETURNING id`,
        [slug, label, validDomain, userId ?? null],
      )
      tagId = inserted.rows[0].id
    }
    await pool.query(
      `INSERT INTO post_tags (post_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [postId, tagId],
    )
  }
}

export function registerTagRoutes(app, { route, requireAuth, writeLimiter }) {
  app.get('/api/domains', route(async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT t.id, t.slug, t.label, t.domain, t.status,
              COUNT(pt.post_id)::int AS post_count
       FROM tags t
       LEFT JOIN post_tags pt ON pt.tag_id = t.id
       GROUP BY t.id
       ORDER BY post_count DESC, t.label ASC`,
    )

    const domains = DOMAINS.map((domain) => ({
      ...domain,
      tags: rows.filter((row) => row.domain === domain.id),
    }))
    res.json({ domains })
  }))

  app.get('/api/tags', route(async (req, res) => {
    const domain = String(req.query.domain || '').trim().toLowerCase()
    const q = normalizeTagSlug(req.query.q || '')

    const conditions = []
    const params = []
    if (req.query.includePending !== '1') {
      if (req.user?.id) {
        params.push(req.user.id)
        conditions.push(`(t.status = 'approved' OR t.created_by = ${params.length})`)
      } else {
        conditions.push(`t.status = 'approved'`)
      }
    }
    if (domain && DOMAIN_IDS.has(domain)) {
      params.push(domain)
      conditions.push(`t.domain = $${params.length}`)
    }
    if (q) {
      params.push(`${q}%`)
      conditions.push(`t.slug LIKE $${params.length}`)
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const { rows } = await pool.query(
      `SELECT t.id, t.slug, t.label, t.domain, t.status,
              COUNT(DISTINCT pt.post_id)::int AS post_count,
              COUNT(DISTINCT tf.user_id)::int AS follower_count
       FROM tags t
       LEFT JOIN post_tags pt ON pt.tag_id = t.id
       LEFT JOIN tag_follows tf ON tf.tag_id = t.id
       ${where}
       GROUP BY t.id
       ORDER BY post_count DESC, t.slug ASC
       LIMIT 30`,
      params,
    )

    res.json({ tags: rows })
  }))

  app.post('/api/tags', writeLimiter, requireAuth, route(async (req, res) => {
    const slug = normalizeTagSlug(req.body?.label || req.body?.slug)
    const domain = String(req.body?.domain || '').trim().toLowerCase()

    if (slug.length < 2) {
      return res.status(400).json({ error: 'Tag must be at least 2 letters or numbers.' })
    }
    if (!DOMAIN_IDS.has(domain)) {
      return res.status(400).json({ error: 'Choose a valid domain for this tag.' })
    }

    const existing = await pool.query(
      `SELECT id, slug, label, domain, status FROM tags WHERE slug = $1 LIMIT 1`,
      [slug],
    )
    if (existing.rows[0]) {
      return res.json({ tag: existing.rows[0], created: false })
    }

    const inserted = await pool.query(
      `INSERT INTO tags (slug, label, domain, status, created_by)
       VALUES ($1, $2, $3, 'pending', $4)
       RETURNING id, slug, label, domain, status`,
      [slug, `#${slug}`, domain, req.user.id],
    )
    res.status(201).json({ tag: inserted.rows[0], created: true })
  }))

  app.get('/api/tags/followed', requireAuth, route(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT t.slug FROM tag_follows tf JOIN tags t ON t.id = tf.tag_id WHERE tf.user_id = $1`,
      [req.user.id],
    )
    res.json({ slugs: rows.map((r) => r.slug) })
  }))

  app.get('/api/tags/:slug', route(async (req, res) => {
    const slug = normalizeTagSlug(req.params.slug)
    if (!slug) return res.status(400).json({ error: 'Invalid tag.' })

    const tagRes = await pool.query(
      `SELECT t.id, t.slug, t.label, t.domain, t.status,
              COUNT(DISTINCT tf.user_id)::int AS follower_count
       FROM tags t
       LEFT JOIN tag_follows tf ON tf.tag_id = t.id
       WHERE t.slug = $1
       GROUP BY t.id`,
      [slug],
    )
    const tag = tagRes.rows[0]
    if (!tag) return res.status(404).json({ error: 'Tag not found.' })

    let following = false
    if (req.user) {
      const followRes = await pool.query(
        `SELECT 1 FROM tag_follows WHERE user_id = $1 AND tag_id = $2`,
        [req.user.id, tag.id],
      )
      following = followRes.rows.length > 0
    }

    const postsRes = await pool.query(
      `SELECT p.*, u.name AS author_name, u.role AS author_role, u.campus AS author_campus,
              (SELECT COUNT(*)::int FROM post_comments WHERE post_id = p.id AND deleted_at IS NULL) AS comment_count
       FROM posts p
       JOIN post_tags pt ON pt.post_id = p.id
       JOIN users u ON u.id = p.author_id
       WHERE pt.tag_id = $1 AND p.deleted_at IS NULL AND p.group_id IS NULL
       ORDER BY p.id DESC
       LIMIT 30`,
      [tag.id],
    )

    const expertsRes = await pool.query(
      `SELECT id, name, role, campus, headline, expertise
       FROM users
       WHERE status = 'verified'
         AND role IN ('expert', 'alumni', 'faculty')
         AND LOWER(COALESCE(expertise, '')) LIKE $1
       ORDER BY id ASC
       LIMIT 12`,
      [`%${slug}%`],
    )

    res.json({
      tag: { ...tag, following },
      posts: postsRes.rows.map((row) => ({
        id: row.id,
        body: row.body,
        tag: row.tag,
        domain: row.domain,
        media: Array.isArray(row.media) ? row.media : [],
        createdAt: row.created_at,
        likes: row.like_count,
        commentCount: row.comment_count,
        author: {
          id: row.author_id,
          name: row.author_name,
          role: row.author_role,
          campus: row.author_campus,
        },
      })),
      experts: expertsRes.rows,
    })
  }))

  app.post('/api/tags/:slug/follow', requireAuth, route(async (req, res) => {
    const slug = normalizeTagSlug(req.params.slug)
    const tagRes = await pool.query(`SELECT id FROM tags WHERE slug = $1 LIMIT 1`, [slug])
    const tag = tagRes.rows[0]
    if (!tag) return res.status(404).json({ error: 'Tag not found.' })

    const deleted = await pool.query(
      `DELETE FROM tag_follows WHERE user_id = $1 AND tag_id = $2`,
      [req.user.id, tag.id],
    )
    let following = false
    if (deleted.rowCount === 0) {
      await pool.query(
        `INSERT INTO tag_follows (user_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [req.user.id, tag.id],
      )
      following = true
    }

    const countRes = await pool.query(
      `SELECT COUNT(*)::int AS follower_count FROM tag_follows WHERE tag_id = $1`,
      [tag.id],
    )

    res.json({
      ok: true,
      following,
      followerCount: countRes.rows[0].follower_count,
    })
  }))
}
