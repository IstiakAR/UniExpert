import { pool, transaction } from './db.js'
import { PEOPLE_ROLES } from './people.js'
import { asString, parseId } from './validation.js'

function fail(res, status, message) {
  return res.status(status).json({ error: message })
}

function isDirectoryMember(user) {
  return user.status === 'verified' && PEOPLE_ROLES.includes(user.role)
}

export function registerMessagingRoutes(
  app,
  { route, requireAuth, writeLimiter, publicUser },
) {
  app.get('/api/messages', requireAuth, route(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT c.id AS conversation_id,
              c.created_at AS conversation_created_at,
              other.*,
              latest.body AS last_message_body,
              latest.created_at AS last_message_at,
              (
                SELECT COUNT(*)::int
                FROM messages unread
                WHERE unread.conversation_id = c.id
                  AND unread.deleted_at IS NULL
                  AND unread.sender_id <> $1
                  AND (
                    mine.last_read_message_id IS NULL
                    OR unread.id > mine.last_read_message_id
                  )
              ) AS unread_count
       FROM conversations c
       JOIN conversation_members mine
         ON mine.conversation_id = c.id AND mine.user_id = $1
       JOIN conversation_members theirs
         ON theirs.conversation_id = c.id AND theirs.user_id <> $1
       JOIN users other ON other.id = theirs.user_id
       LEFT JOIN messages latest
         ON latest.id = c.last_message_id AND latest.deleted_at IS NULL
       WHERE c.kind = 'direct'
         AND other.status = 'verified'
         AND other.role = ANY($2::text[])
       ORDER BY COALESCE(latest.created_at, c.created_at) DESC, c.id DESC
       LIMIT 100`,
      [req.user.id, PEOPLE_ROLES],
    )

    res.json({
      conversations: rows.map((row) => ({
        id: row.conversation_id,
        person: publicUser(row),
        lastMessage: row.last_message_body
          ? {
              body: row.last_message_body,
              createdAt: row.last_message_at,
            }
          : null,
        unreadCount: row.unread_count,
        createdAt: row.conversation_created_at,
      })),
    })
  }))

  app.post(
    '/api/messages/conversations',
    writeLimiter,
    requireAuth,
    route(async (req, res) => {
      if (!isDirectoryMember(req.user)) {
        return fail(res, 403, 'Only verified students, faculty, and alumni can message.')
      }

      const personId = parseId(req.body?.personId)
      if (!personId) return fail(res, 400, 'Choose a valid person.')
      if (personId === Number(req.user.id)) {
        return fail(res, 400, 'You cannot start a conversation with yourself.')
      }

      const recipient = await pool.query(
        `SELECT id
         FROM users
         WHERE id = $1 AND status = 'verified' AND role = ANY($2::text[])`,
        [personId, PEOPLE_ROLES],
      )
      if (!recipient.rows[0]) {
        return fail(res, 404, 'That person could not be found.')
      }

      const participants = [Number(req.user.id), personId].sort((a, b) => a - b)
      const result = await transaction(async (client) => {
        const pairKey = `direct:${participants[0]}:${participants[1]}`
        await client.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [pairKey],
        )

        const existing = await client.query(
          `SELECT c.id
           FROM conversations c
           WHERE c.kind = 'direct'
             AND EXISTS (
               SELECT 1 FROM conversation_members
               WHERE conversation_id = c.id AND user_id = $1
             )
             AND EXISTS (
               SELECT 1 FROM conversation_members
               WHERE conversation_id = c.id AND user_id = $2
             )
             AND (
               SELECT COUNT(*) FROM conversation_members
               WHERE conversation_id = c.id
             ) = 2
           ORDER BY c.id
           LIMIT 1`,
          [req.user.id, personId],
        )
        if (existing.rows[0]) {
          return { conversationId: existing.rows[0].id, created: false }
        }

        const created = await client.query(
          `INSERT INTO conversations (kind, created_by)
           VALUES ('direct', $1)
           RETURNING id`,
          [req.user.id],
        )
        const conversationId = created.rows[0].id
        await client.query(
          `INSERT INTO conversation_members (conversation_id, user_id)
           VALUES ($1, $2), ($1, $3)`,
          [conversationId, req.user.id, personId],
        )
        return { conversationId, created: true }
      })

      res.status(result.created ? 201 : 200).json(result)
    }),
  )

  app.get(
    '/api/messages/conversations/:id',
    requireAuth,
    route(async (req, res) => {
      const conversationId = parseId(req.params.id)
      if (!conversationId) return fail(res, 400, 'That conversation id is invalid.')

      const conversation = await pool.query(
        `SELECT other.*
         FROM conversations c
         JOIN conversation_members mine
           ON mine.conversation_id = c.id AND mine.user_id = $2
         JOIN conversation_members theirs
           ON theirs.conversation_id = c.id AND theirs.user_id <> $2
         JOIN users other ON other.id = theirs.user_id
         WHERE c.id = $1 AND c.kind = 'direct'
           AND other.status = 'verified'
           AND other.role = ANY($3::text[])
         LIMIT 1`,
        [conversationId, req.user.id, PEOPLE_ROLES],
      )
      if (!conversation.rows[0]) {
        return fail(res, 404, 'That conversation could not be found.')
      }

      const messages = await pool.query(
        `SELECT recent.id, recent.sender_id, recent.body, recent.created_at,
                sender.name AS sender_name
         FROM (
           SELECT id, sender_id, body, created_at
           FROM messages
           WHERE conversation_id = $1 AND deleted_at IS NULL
           ORDER BY id DESC
           LIMIT 100
         ) recent
         JOIN users sender ON sender.id = recent.sender_id
         ORDER BY recent.id`,
        [conversationId],
      )

      res.json({
        conversation: {
          id: conversationId,
          person: publicUser(conversation.rows[0]),
        },
        messages: messages.rows.map((message) => ({
          id: message.id,
          senderId: message.sender_id,
          senderName: message.sender_name,
          body: message.body,
          createdAt: message.created_at,
        })),
      })
    }),
  )

  app.post(
    '/api/messages/conversations/:id/read',
    requireAuth,
    route(async (req, res) => {
      const conversationId = parseId(req.params.id)
      if (!conversationId) return fail(res, 400, 'That conversation id is invalid.')

      const { rowCount } = await pool.query(
        `UPDATE conversation_members
         SET last_read_message_id = COALESCE(
           (
             SELECT MAX(id)
             FROM messages
             WHERE conversation_id = $1 AND deleted_at IS NULL
           ),
           last_read_message_id
         )
         WHERE conversation_id = $1 AND user_id = $2
           AND EXISTS (
             SELECT 1 FROM conversations
             WHERE id = $1 AND kind = 'direct'
           )`,
        [conversationId, req.user.id],
      )
      if (!rowCount) return fail(res, 404, 'That conversation could not be found.')
      res.json({ ok: true })
    }),
  )

  app.post(
    '/api/messages/conversations/:id/messages',
    writeLimiter,
    requireAuth,
    route(async (req, res) => {
      if (!isDirectoryMember(req.user)) {
        return fail(res, 403, 'Only verified students, faculty, and alumni can message.')
      }

      const conversationId = parseId(req.params.id)
      if (!conversationId) return fail(res, 400, 'That conversation id is invalid.')

      const body = asString(req.body?.body).trim()
      if (!body) return fail(res, 400, 'Write a message first.')
      if (body.length > 2000) return fail(res, 400, 'Keep messages under 2,000 characters.')

      const message = await transaction(async (client) => {
        const member = await client.query(
          `SELECT 1
           FROM conversations c
           JOIN conversation_members cm ON cm.conversation_id = c.id
           WHERE c.id = $1 AND c.kind = 'direct' AND cm.user_id = $2`,
          [conversationId, req.user.id],
        )
        if (!member.rows[0]) return null

        const inserted = await client.query(
          `INSERT INTO messages (conversation_id, sender_id, body)
           VALUES ($1, $2, $3)
           RETURNING id, sender_id, body, created_at`,
          [conversationId, req.user.id, body],
        )
        const row = inserted.rows[0]
        await client.query(
          'UPDATE conversations SET last_message_id = $1 WHERE id = $2',
          [row.id, conversationId],
        )
        return row
      })
      if (!message) return fail(res, 404, 'That conversation could not be found.')

      res.status(201).json({
        message: {
          id: message.id,
          senderId: message.sender_id,
          senderName: req.user.name,
          body: message.body,
          createdAt: message.created_at,
        },
      })
    }),
  )
}
