import { pool } from './db.js'
import { cleanTagList, DOMAIN_IDS, normalizeTagSlug } from './tags.js'
import { parseId } from './validation.js'
import { createNotification } from './notifications.js'

async function hydrateQuestions(rows) {
  if (!rows.length) return []
  const ids = rows.map((r) => r.id)

  const [tagsRes, answersRes] = await Promise.all([
    pool.query(
      `SELECT hqt.question_id, t.slug, t.label
       FROM help_question_tags hqt
       JOIN tags t ON t.id = hqt.tag_id
       WHERE hqt.question_id = ANY($1::bigint[])
       ORDER BY t.slug ASC`,
      [ids],
    ),
    pool.query(
      `SELECT ha.*, u.name AS author_name, u.role AS author_role, u.status AS author_status
       FROM help_answers ha
       JOIN users u ON u.id = ha.author_id
       WHERE ha.question_id = ANY($1::bigint[])
       ORDER BY ha.id ASC`,
      [ids],
    ),
  ])

  const tagsByQ = new Map()
  for (const row of tagsRes.rows) {
    if (!tagsByQ.has(row.question_id)) tagsByQ.set(row.question_id, [])
    tagsByQ.get(row.question_id).push(row.slug)
  }

  const answersByQ = new Map()
  for (const row of answersRes.rows) {
    if (!answersByQ.has(row.question_id)) answersByQ.set(row.question_id, [])
    answersByQ.get(row.question_id).push({
      id: row.id,
      body: row.body,
      isMentorshipOffer: Boolean(row.is_mentorship_offer),
      createdAt: row.created_at,
      author: {
        id: row.author_id,
        name: row.author_name,
        role: row.author_role,
        verified: row.author_status === 'verified',
      },
    })
  }

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    domain: row.domain,
    status: row.status,
    acceptedAnswerId: row.accepted_answer_id,
    targetExpertId: row.target_expert_id,
    createdAt: row.created_at,
    tags: tagsByQ.get(row.id) || [],
    author: {
      id: row.author_id,
      name: row.author_name,
      role: row.author_role,
    },
    answers: answersByQ.get(row.id) || [],
  }))
}

export function registerHelpRoutes(app, { route, requireAuth, writeLimiter }) {
  // Similar answered/solved questions shown before asking
  app.get('/api/help/similar', route(async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase()
    const domain = String(req.query.domain || '').trim().toLowerCase()

    const params = []
    const conditions = [`hq.status IN ('answered', 'solved')`]
    if (domain && DOMAIN_IDS.has(domain)) {
      params.push(domain)
      conditions.push(`hq.domain = $${params.length}`)
    }
    if (q.length >= 2) {
      params.push(`%${q}%`)
      conditions.push(`(LOWER(hq.title) LIKE $${params.length} OR LOWER(hq.description) LIKE $${params.length})`)
    }

    const { rows } = await pool.query(
      `SELECT hq.*, u.name AS author_name, u.role AS author_role
       FROM help_questions hq
       JOIN users u ON u.id = hq.author_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY (hq.status = 'solved') DESC, hq.id DESC
       LIMIT 5`,
      params,
    )
    res.json({ questions: await hydrateQuestions(rows) })
  }))

  // Ask a help question
  app.post('/api/help/questions', writeLimiter, requireAuth, route(async (req, res) => {
    const title = String(req.body?.title || '').trim()
    const description = String(req.body?.description || '').trim()
    const domain = String(req.body?.domain || '').trim().toLowerCase()
    const tagSlugs = cleanTagList(req.body?.tags)
    const targetExpertId = req.body?.targetExpertId ? parseId(req.body.targetExpertId) : null

    if (title.length < 5 || title.length > 160) {
      return res.status(400).json({ error: 'Question title must be 5–160 characters.' })
    }
    if (description.length < 10 || description.length > 2000) {
      return res.status(400).json({ error: 'Description must be 10–2000 characters.' })
    }
    if (!DOMAIN_IDS.has(domain)) {
      return res.status(400).json({ error: 'Choose a valid domain.' })
    }
    if (tagSlugs.length === 0) {
      return res.status(400).json({ error: 'Select 1–5 tags so matching experts can find your question.' })
    }

    const inserted = await pool.query(
      `INSERT INTO help_questions (author_id, title, description, domain, target_expert_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [req.user.id, title, description, domain, targetExpertId],
    )
    const question = inserted.rows[0]

    for (const rawSlug of tagSlugs) {
      const slug = normalizeTagSlug(rawSlug)
      if (!slug) continue
      const tagRes = await pool.query(
        `INSERT INTO tags (slug, label, domain, status, created_by)
         VALUES ($1, $2, $3, 'pending', $4)
         ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
         RETURNING id`,
        [slug, `#${slug}`, domain, req.user.id],
      )
      await pool.query(
        `INSERT INTO help_question_tags (question_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [question.id, tagRes.rows[0].id],
      )
    }

    if (targetExpertId && targetExpertId !== req.user.id) {
      await createNotification({
        userId: targetExpertId,
        kind: 'help_new_question',
        subjectId: question.id,
        payload: { actorName: req.user.name, title: question.title },
      })
    } else {
      const matched = await pool.query(
        `SELECT DISTINCT u.id
         FROM users u
         LEFT JOIN user_expertise_tags uet ON uet.user_id = u.id AND uet.status = 'verified'
         LEFT JOIN help_question_tags hqt ON hqt.question_id = $1 AND hqt.tag_id = uet.tag_id
         WHERE u.id <> $2
           AND u.status = 'verified'
           AND u.role IN ('alumni', 'expert', 'faculty')
           AND (
             hqt.tag_id IS NOT NULL
             OR EXISTS (
               SELECT 1 FROM help_question_tags h2
               JOIN tags t2 ON t2.id = h2.tag_id
               WHERE h2.question_id = $1
                 AND POSITION(t2.slug IN LOWER(COALESCE(u.expertise, ''))) > 0
             )
           )
         LIMIT 10`,
        [question.id, req.user.id],
      )
      await Promise.all(
        matched.rows.map((r) =>
          createNotification({
            userId: r.id,
            kind: 'help_new_question',
            subjectId: question.id,
            payload: { actorName: req.user.name, title: question.title },
          }),
        ),
      )
    }

    const [hydrated] = await hydrateQuestions([
      { ...question, author_name: req.user.name, author_role: req.user.role },
    ])
    res.status(201).json({ question: hydrated })
  }))

  // My Questions
  app.get('/api/help/questions/mine', requireAuth, route(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT hq.*, u.name AS author_name, u.role AS author_role
       FROM help_questions hq
       JOIN users u ON u.id = hq.author_id
       WHERE hq.author_id = $1
       ORDER BY hq.id DESC
       LIMIT 30`,
      [req.user.id],
    )
    res.json({ questions: await hydrateQuestions(rows) })
  }))

  // Help Inbox (verified alumni/experts see matching open questions they haven't skipped)
  app.get('/api/help/inbox', requireAuth, route(async (req, res) => {
    const isVerifiedExpert =
      req.user.status === 'verified' &&
      ['alumni', 'expert', 'faculty'].includes(req.user.role)

    if (!isVerifiedExpert) {
      return res.json({ eligible: false, questions: [] })
    }

    const { rows } = await pool.query(
      `SELECT DISTINCT hq.*, u.name AS author_name, u.role AS author_role
       FROM help_questions hq
       JOIN users u ON u.id = hq.author_id
       LEFT JOIN help_question_tags hqt ON hqt.question_id = hq.id
       LEFT JOIN tags t ON t.id = hqt.tag_id
       LEFT JOIN user_expertise_tags uet
         ON uet.tag_id = hqt.tag_id AND uet.user_id = $1 AND uet.status = 'verified'
       WHERE hq.author_id <> $1
         AND hq.status IN ('open', 'answered')
         AND NOT EXISTS (
           SELECT 1 FROM help_skips hs WHERE hs.question_id = hq.id AND hs.user_id = $1
         )
         AND (
           hq.target_expert_id = $1
           OR uet.tag_id IS NOT NULL
           OR (hq.target_expert_id IS NULL AND POSITION(t.slug IN LOWER(COALESCE($2, ''))) > 0)
         )
       ORDER BY hq.id DESC
       LIMIT 30`,
      [req.user.id, req.user.expertise || ''],
    )

    res.json({ eligible: true, questions: await hydrateQuestions(rows) })
  }))

  // Answer a question (or offer mentorship)
  app.post('/api/help/questions/:id/answers', writeLimiter, requireAuth, route(async (req, res) => {
    const questionId = parseId(req.params.id)
    const body = String(req.body?.body || '').trim()
    const offerMentorship = Boolean(req.body?.offerMentorship)
    if (!questionId) return res.status(400).json({ error: 'Invalid question id.' })
    if (body.length < 5 || body.length > 2000) {
      return res.status(400).json({ error: 'Answer must be 5–2000 characters.' })
    }

    const qRes = await pool.query(`SELECT id, author_id, title, status FROM help_questions WHERE id = $1`, [questionId])
    if (!qRes.rows[0]) return res.status(404).json({ error: 'Question not found.' })

    const ansRes = await pool.query(
      `INSERT INTO help_answers (question_id, author_id, body, is_mentorship_offer)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [questionId, req.user.id, body, offerMentorship],
    )

    if (qRes.rows[0].status === 'open') {
      await pool.query(
        `UPDATE help_questions SET status = 'answered', updated_at = NOW() WHERE id = $1`,
        [questionId],
      )
    }

    if (qRes.rows[0].author_id !== req.user.id) {
      await createNotification({
        userId: qRes.rows[0].author_id,
        kind: offerMentorship ? 'help_mentorship_offer' : 'help_answer',
        subjectId: questionId,
        payload: {
          actorName: req.user.name,
          title: qRes.rows[0].title,
        },
      })
    }

    res.status(201).json({
      answer: {
        id: ansRes.rows[0].id,
        body: ansRes.rows[0].body,
        isMentorshipOffer: ansRes.rows[0].is_mentorship_offer,
        createdAt: ansRes.rows[0].created_at,
        author: {
          id: req.user.id,
          name: req.user.name,
          role: req.user.role,
          verified: req.user.status === 'verified',
        },
      },
    })
  }))

  // Skip question from Help Inbox
  app.post('/api/help/questions/:id/skip', requireAuth, route(async (req, res) => {
    const questionId = parseId(req.params.id)
    if (!questionId) return res.status(400).json({ error: 'Invalid question id.' })
    await pool.query(
      `INSERT INTO help_skips (question_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [questionId, req.user.id],
    )
    res.json({ ok: true })
  }))

  // Asker accepts one answer -> status becomes 'solved'
  app.post('/api/help/questions/:id/accept', requireAuth, route(async (req, res) => {
    const questionId = parseId(req.params.id)
    const answerId = parseId(req.body?.answerId)
    if (!questionId || !answerId) {
      return res.status(400).json({ error: 'Valid questionId and answerId are required.' })
    }

    const qRes = await pool.query(`SELECT author_id FROM help_questions WHERE id = $1`, [questionId])
    if (!qRes.rows[0]) return res.status(404).json({ error: 'Question not found.' })
    if (qRes.rows[0].author_id !== req.user.id) {
      return res.status(403).json({ error: 'Only the person who asked can accept an answer.' })
    }

    const aRes = await pool.query(
      `SELECT id, author_id FROM help_answers WHERE id = $1 AND question_id = $2`,
      [answerId, questionId],
    )
    if (!aRes.rows[0]) return res.status(404).json({ error: 'Answer not found for this question.' })

    await pool.query(
      `UPDATE help_questions
       SET status = 'solved', accepted_answer_id = $1, updated_at = NOW()
       WHERE id = $2`,
      [answerId, questionId],
    )
    if (aRes.rows[0].author_id !== req.user.id) {
      await createNotification({
        userId: aRes.rows[0].author_id,
        kind: 'help_solved',
        subjectId: questionId,
        payload: { actorName: req.user.name },
      })
    }
    res.json({ ok: true, status: 'solved', acceptedAnswerId: answerId })
  }))
}
