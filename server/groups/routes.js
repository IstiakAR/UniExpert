// Group membership routes: create, list, invite, answer, remove, delete.
import { pool } from '../db.js'
import { createNotification } from '../notifications.js'
import { parseId } from '../validation.js'
import {
  CREATOR_ROLES,
  MAX_INVITES_PER_REQUEST,
  MAX_MEMBERS,
  MEMBER_ROLES,
  cleanIds,
  fail,
  groupDetail,
  inviteUsers,
  membership,
  notifyInvites,
  slugify,
} from './service.js'

export function registerGroupMembershipRoutes(app, { route, requireAuth, writeLimiter }) {
  // People search for the member picker.
  app.get('/api/users/search', requireAuth, route(async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 60)
    if (q.length < 2) return res.json({ users: [] })
    const { rows } = await pool.query(
      `SELECT id, name, role, headline, status FROM users
       WHERE role = ANY($1::text[])
         AND id <> $2
         AND (LOWER(name) LIKE $3 OR LOWER(email) LIKE $3)
       ORDER BY name
       LIMIT 8`,
      [MEMBER_ROLES, req.user.id, `%${q.replace(/[%_\\]/g, '\\$&')}%`],
    )
    res.json({
      users: rows.map((u) => ({
        id: u.id,
        name: u.name,
        role: u.role,
        headline: u.headline || '',
        verified: u.status === 'verified',
      })),
    })
  }))

  // Groups I belong to, plus invitations waiting for an answer.
  app.get('/api/groups', requireAuth, route(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT g.id, g.name, g.description, g.owner_id, g.created_at,
              gm.role AS my_role, gm.status AS my_status,
              inviter.name AS inviter_name,
              (SELECT COUNT(*)::int FROM group_members x
                WHERE x.group_id = g.id AND x.status = 'active') AS member_count
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       LEFT JOIN users inviter ON inviter.id = gm.invited_by
       WHERE gm.user_id = $1
       ORDER BY g.created_at DESC`,
      [req.user.id],
    )
    const shape = (row) => ({
      id: row.id,
      name: row.name,
      description: row.description || '',
      ownerId: row.owner_id,
      myRole: row.my_role,
      memberCount: row.member_count,
      invitedBy: row.inviter_name || null,
      createdAt: row.created_at,
    })
    res.json({
      canCreate: CREATOR_ROLES.has(req.user.role),
      groups: rows.filter((r) => r.my_status === 'active').map(shape),
      invites: rows.filter((r) => r.my_status === 'invited').map(shape),
    })
  }))

  app.post('/api/groups', writeLimiter, requireAuth, route(async (req, res) => {
    if (!CREATOR_ROLES.has(req.user.role)) {
      return fail(res, 403, 'Your account cannot create groups.')
    }
    const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ')
    const description = String(req.body?.description || '').trim()
    const memberIds = cleanIds(req.body?.memberIds)
    if (name.length < 3 || name.length > 60) {
      return fail(res, 400, 'Group name must be 3–60 characters.')
    }
    if (description.length > 300) {
      return fail(res, 400, 'Keep the description under 300 characters.')
    }
    if (memberIds.length > MAX_INVITES_PER_REQUEST) {
      return fail(res, 400, `Invite up to ${MAX_INVITES_PER_REQUEST} people at a time.`)
    }

    const client = await pool.connect()
    let groupId
    let invited
    try {
      await client.query('BEGIN')
      const { rows } = await client.query(
        `INSERT INTO groups (slug, name, description, owner_id, visibility)
         VALUES ($1, $2, $3, $4, 'private')
         RETURNING id`,
        [slugify(name), name, description || null, req.user.id],
      )
      groupId = rows[0].id
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role, status)
         VALUES ($1, $2, 'owner', 'active')`,
        [groupId, req.user.id],
      )
      invited = await inviteUsers(client, {
        groupId,
        inviter: req.user,
        userIds: memberIds,
      })
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }

    await notifyInvites(invited, { groupId, groupName: name, inviter: req.user })
    res.status(201).json({ group: await groupDetail(groupId), invited: invited.length })
  }))

  app.get('/api/groups/:id', requireAuth, route(async (req, res) => {
    const groupId = parseId(req.params.id)
    if (!groupId) return fail(res, 400, 'That group id is invalid.')
    const me = await membership(groupId, req.user.id)
    if (!me || me.status !== 'active') return fail(res, 404, 'That group could not be found.')
    res.json({ group: await groupDetail(groupId) })
  }))

  // Owner adds more people.
  app.post('/api/groups/:id/members', writeLimiter, requireAuth, route(async (req, res) => {
    const groupId = parseId(req.params.id)
    if (!groupId) return fail(res, 400, 'That group id is invalid.')
    const me = await membership(groupId, req.user.id)
    if (!me || me.status !== 'active') return fail(res, 404, 'That group could not be found.')
    if (me.role !== 'owner') return fail(res, 403, 'Only the group creator can add people.')

    const userIds = cleanIds(req.body?.userIds)
    if (!userIds.length) return fail(res, 400, 'Pick at least one person to add.')
    if (userIds.length > MAX_INVITES_PER_REQUEST) {
      return fail(res, 400, `Invite up to ${MAX_INVITES_PER_REQUEST} people at a time.`)
    }
    const { rows } = await pool.query(
      'SELECT COUNT(*)::int AS count FROM group_members WHERE group_id = $1',
      [groupId],
    )
    if (rows[0].count + userIds.length > MAX_MEMBERS) {
      return fail(res, 400, `A group can have up to ${MAX_MEMBERS} people.`)
    }

    const invited = await inviteUsers(pool, {
      groupId,
      inviter: req.user,
      userIds,
    })
    await notifyInvites(invited, { groupId, groupName: me.name, inviter: req.user })
    res.json({ group: await groupDetail(groupId), invited: invited.length })
  }))

  // Invitee accepts or declines.
  app.post('/api/groups/:id/respond', requireAuth, route(async (req, res) => {
    const groupId = parseId(req.params.id)
    if (!groupId) return fail(res, 400, 'That group id is invalid.')
    const accept = req.body?.accept === true
    if (req.body?.accept !== true && req.body?.accept !== false) {
      return fail(res, 400, 'Say whether you accept the invitation.')
    }
    const me = await membership(groupId, req.user.id)
    if (!me || !me.status) return fail(res, 404, 'That invitation no longer exists.')
    if (me.status !== 'invited') return fail(res, 409, 'You are already a member of this group.')

    if (accept) {
      await pool.query(
        `UPDATE group_members SET status = 'active', joined_at = now()
         WHERE group_id = $1 AND user_id = $2`,
        [groupId, req.user.id],
      )
    } else {
      await pool.query(
        'DELETE FROM group_members WHERE group_id = $1 AND user_id = $2',
        [groupId, req.user.id],
      )
    }
    await pool.query(
      `UPDATE notifications SET read_at = COALESCE(read_at, now())
       WHERE user_id = $1 AND kind = 'group_invite' AND subject_id = $2`,
      [req.user.id, groupId],
    )
    await createNotification({
      userId: me.owner_id,
      kind: accept ? 'group_invite_accepted' : 'group_invite_declined',
      subjectId: groupId,
      payload: { groupId, groupName: me.name, actorName: req.user.name },
    })
    res.json({ ok: true, status: accept ? 'active' : 'declined' })
  }))

  // Owner removes someone (or cancels an invite); a member removes themself.
  app.delete('/api/groups/:id/members/:userId', requireAuth, route(async (req, res) => {
    const groupId = parseId(req.params.id)
    const userId = parseId(req.params.userId)
    if (!groupId || !userId) return fail(res, 400, 'That request is invalid.')
    const me = await membership(groupId, req.user.id)
    if (!me || me.status !== 'active') return fail(res, 404, 'That group could not be found.')

    const self = userId === req.user.id
    if (self && me.role === 'owner') {
      return fail(res, 400, 'The group creator cannot leave. Delete the group instead.')
    }
    if (!self && me.role !== 'owner') {
      return fail(res, 403, 'Only the group creator can remove people.')
    }
    const { rowCount } = await pool.query(
      'DELETE FROM group_members WHERE group_id = $1 AND user_id = $2',
      [groupId, userId],
    )
    if (!rowCount) return fail(res, 404, 'That person is not in this group.')
    if (!self) {
      await pool.query(
        `DELETE FROM notifications
         WHERE user_id = $1 AND kind = 'group_invite' AND subject_id = $2 AND read_at IS NULL`,
        [userId, groupId],
      )
    }
    res.json({ ok: true })
  }))

  app.delete('/api/groups/:id', requireAuth, route(async (req, res) => {
    const groupId = parseId(req.params.id)
    if (!groupId) return fail(res, 400, 'That group id is invalid.')
    const me = await membership(groupId, req.user.id)
    if (!me || me.status !== 'active') return fail(res, 404, 'That group could not be found.')
    if (me.role !== 'owner') return fail(res, 403, 'Only the group creator can delete it.')
    await pool.query(
      `DELETE FROM notifications WHERE kind = 'group_invite' AND subject_id = $1`,
      [groupId],
    )
    await pool.query('DELETE FROM groups WHERE id = $1', [groupId])
    res.json({ ok: true })
  }))
}
