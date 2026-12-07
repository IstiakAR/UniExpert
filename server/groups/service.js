// Group data access: membership checks, group details and invitations.
// Route handlers live in routes.js (membership) and posts.js (group feed).
import { randomBytes } from 'node:crypto'
import { pool } from '../db.js'
import { createNotification } from '../notifications.js'
import { parseId } from '../validation.js'

// Every role can start a group and be invited into one.
export const MEMBER_ROLES = ['student', 'alumni', 'expert', 'faculty']
export const CREATOR_ROLES = new Set(MEMBER_ROLES)
export const MAX_MEMBERS = 50
export const MAX_INVITES_PER_REQUEST = 20

export function fail(res, status, error) {
  return res.status(status).json({ error })
}

export function slugify(name) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return `${base || 'group'}-${randomBytes(3).toString('hex')}`
}

export function cleanIds(value) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(parseId).filter(Boolean))]
}

// True when the user is an accepted member of the group.
export async function isActiveMember(groupId, userId) {
  const me = await membership(groupId, userId)
  return Boolean(me && me.status === 'active')
}

export async function membership(groupId, userId, client = pool) {
  const { rows } = await client.query(
    `SELECT gm.role, gm.status, g.owner_id, g.name
     FROM groups g
     LEFT JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = $2
     WHERE g.id = $1`,
    [groupId, userId],
  )
  return rows[0] ?? null
}

export async function groupDetail(groupId) {
  const [groupRes, membersRes] = await Promise.all([
    pool.query(
      `SELECT g.id, g.name, g.description, g.owner_id, g.created_at,
              owner.name AS owner_name
       FROM groups g
       JOIN users owner ON owner.id = g.owner_id
       WHERE g.id = $1`,
      [groupId],
    ),
    pool.query(
      `SELECT u.id, u.name, u.role, u.headline, u.status AS account_status,
              gm.role AS group_role, gm.status, gm.joined_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1
       ORDER BY (gm.role = 'owner') DESC, (gm.status = 'active') DESC, u.name`,
      [groupId],
    ),
  ])
  const group = groupRes.rows[0]
  if (!group) return null
  return {
    id: group.id,
    name: group.name,
    description: group.description || '',
    ownerId: group.owner_id,
    ownerName: group.owner_name,
    createdAt: group.created_at,
    members: membersRes.rows.map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      headline: m.headline || '',
      verified: m.account_status === 'verified',
      groupRole: m.group_role,
      status: m.status,
      joinedAt: m.joined_at,
    })),
  }
}

// Adds invitations for `userIds` that are eligible and not already in the
// group. Returns the invited user ids; the caller notifies after commit.
export async function inviteUsers(client, { groupId, inviter, userIds }) {
  if (!userIds.length) return []
  const { rows: eligible } = await client.query(
    `SELECT u.id FROM users u
     WHERE u.id = ANY($1::bigint[])
       AND u.id <> $2
       AND u.role = ANY($3::text[])
       AND NOT EXISTS (
         SELECT 1 FROM group_members gm WHERE gm.group_id = $4 AND gm.user_id = u.id
       )`,
    [userIds, inviter.id, MEMBER_ROLES, groupId],
  )
  const ids = eligible.map((row) => row.id)
  for (const id of ids) {
    await client.query(
      `INSERT INTO group_members (group_id, user_id, role, status, invited_by)
       VALUES ($1, $2, 'member', 'invited', $3)`,
      [groupId, id, inviter.id],
    )
  }
  return ids
}

export async function notifyInvites(ids, { groupId, groupName, inviter }) {
  await Promise.all(
    ids.map((userId) =>
      createNotification({
        userId,
        kind: 'group_invite',
        subjectId: groupId,
        payload: { groupId, groupName, actorName: inviter.name },
      }),
    ),
  )
}
