import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import pg from 'pg'
import { after, before, describe, it } from 'node:test'

// Own throwaway database, so the run never touches the development data.
process.env.NODE_ENV = 'test'
process.env.SEED_DEMO_DATA = '0'
process.env.RATE_LIMIT_DISABLED = '1'

const sourceUrl = new URL(process.env.DATABASE_URL || process.env.PG_URL || 'postgres:///postgres')
const TEST_DB_NAME = `uniexpert_test_${randomBytes(6).toString('hex')}`
const testUrl = new URL(sourceUrl)
testUrl.pathname = `/${TEST_DB_NAME}`
process.env.DATABASE_URL = testUrl.toString()
const adminUrl = new URL(sourceUrl)
adminUrl.pathname = '/postgres'

const admin = new pg.Client({ connectionString: adminUrl.toString() })
await admin.connect()
await admin.query(`CREATE DATABASE "${TEST_DB_NAME}"`)
await admin.end()

const { createApp } = await import('../server/app.js')
const { migrate, pool } = await import('../server/db.js')

let server
let baseUrl

before(async () => {
  await migrate()
  const app = createApp()
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await pool.end()
  const cleanup = new pg.Client({ connectionString: adminUrl.toString() })
  await cleanup.connect()
  await cleanup.query(`DROP DATABASE IF EXISTS "${TEST_DB_NAME}" WITH (FORCE)`)
  await cleanup.end()
})

async function jsonReq(path, { method = 'GET', body, cookie } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data, headers: res.headers }
}

const ts = Date.now()
let seq = 0

async function register(role, name) {
  seq += 1
  const email = `grp-${role}-${ts}-${seq}@du.ac.bd`
  const res = await jsonReq('/api/auth/register', {
    method: 'POST',
    body: {
      name,
      email,
      password: 'Password123',
      role,
      department: 'CSE',
      registrationNumber: `GRP-${ts}-${seq}`,
      studyYear: '2022-23',
    },
  })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  return {
    id: res.data.user.id,
    email,
    cookie: res.headers.get('set-cookie')?.split(';')[0],
  }
}

describe('Groups (create, invite, accept/decline, remove)', () => {
  it('runs the full invitation flow with notifications', async () => {
    const owner = await register('student', 'Group Owner')
    const alum = await register('alumni', 'Group Alumni')
    const other = await register('student', 'Group Decliner')
    const expertEmailUser = await register('alumni', 'Group Expert')
    await pool.query(`UPDATE users SET role = 'expert', status = 'verified' WHERE id = $1`, [expertEmailUser.id])

    // Experts (like every role) can create a group.
    const expertList = await jsonReq('/api/groups', { cookie: expertEmailUser.cookie })
    assert.equal(expertList.data.canCreate, true)
    const expertGroup = await jsonReq('/api/groups', {
      method: 'POST',
      cookie: expertEmailUser.cookie,
      body: { name: 'Expert group' },
    })
    assert.equal(expertGroup.status, 201, JSON.stringify(expertGroup.data))
    const expertGroupDel = await jsonReq(`/api/groups/${expertGroup.data.group.id}`, {
      method: 'DELETE',
      cookie: expertEmailUser.cookie,
    })
    assert.equal(expertGroupDel.status, 200)

    // Name validation.
    const bad = await jsonReq('/api/groups', {
      method: 'POST',
      cookie: owner.cookie,
      body: { name: 'x' },
    })
    assert.equal(bad.status, 400)

    // People search finds the alumni.
    const search = await jsonReq(`/api/users/search?q=${encodeURIComponent('group alumni')}`, { cookie: owner.cookie })
    assert.equal(search.status, 200)
    assert.ok(search.data.users.some((u) => u.id === alum.id))

    // Create with three invitees (student, alumni, expert).
    const created = await jsonReq('/api/groups', {
      method: 'POST',
      cookie: owner.cookie,
      body: {
        name: 'Thesis Circle',
        description: 'Weekly thesis check-ins',
        memberIds: [alum.id, other.id, expertEmailUser.id, owner.id],
      },
    })
    assert.equal(created.status, 201, JSON.stringify(created.data))
    assert.equal(created.data.invited, 3)
    const groupId = created.data.group.id
    const owners = created.data.group.members.filter((m) => m.groupRole === 'owner')
    assert.equal(owners.length, 1)

    // Invitee sees a pending invite and an actionable notification.
    const alumGroups = await jsonReq('/api/groups', { cookie: alum.cookie })
    assert.equal(alumGroups.data.groups.length, 0)
    assert.equal(alumGroups.data.invites[0].id, groupId)
    const alumNotes = await jsonReq('/api/notifications', { cookie: alum.cookie })
    const invite = alumNotes.data.notifications.find((n) => n.kind === 'group_invite')
    assert.equal(invite.subjectId, groupId)
    assert.equal(invite.inviteStatus, 'invited')

    // Not a member yet → cannot open the group.
    assert.equal((await jsonReq(`/api/groups/${groupId}`, { cookie: alum.cookie })).status, 404)

    // Accept.
    const acc = await jsonReq(`/api/groups/${groupId}/respond`, {
      method: 'POST',
      cookie: alum.cookie,
      body: { accept: true },
    })
    assert.equal(acc.status, 200)
    const detail = await jsonReq(`/api/groups/${groupId}`, { cookie: alum.cookie })
    assert.equal(detail.status, 200)
    assert.equal(detail.data.group.members.find((m) => m.id === alum.id).status, 'active')
    const afterNotes = await jsonReq('/api/notifications', { cookie: alum.cookie })
    assert.equal(afterNotes.data.notifications.find((n) => n.kind === 'group_invite').inviteStatus, 'active')

    // Decline.
    const dec = await jsonReq(`/api/groups/${groupId}/respond`, {
      method: 'POST',
      cookie: other.cookie,
      body: { accept: false },
    })
    assert.equal(dec.status, 200)
    const declinedNotes = await jsonReq('/api/notifications', { cookie: other.cookie })
    assert.equal(declinedNotes.data.notifications.find((n) => n.kind === 'group_invite').inviteStatus, null)

    // Owner is told about both answers.
    const ownerNotes = await jsonReq('/api/notifications', { cookie: owner.cookie })
    const kinds = ownerNotes.data.notifications.map((n) => n.kind)
    assert.ok(kinds.includes('group_invite_accepted'))
    assert.ok(kinds.includes('group_invite_declined'))

    // Group posts: members post, react and comment; outsiders see nothing.
    const posted = await jsonReq(`/api/groups/${groupId}/posts`, {
      method: 'POST',
      cookie: alum.cookie,
      body: { body: 'First group post — welcome everyone' },
    })
    assert.equal(posted.status, 201, JSON.stringify(posted.data))
    const groupPost = posted.data.posts[0]
    assert.equal(groupPost.groupId, groupId)

    const feed = await jsonReq('/api/posts', { cookie: alum.cookie })
    assert.ok(!feed.data.posts.some((p) => p.id === groupPost.id), 'group post leaked into campus feed')

    const liked = await jsonReq(`/api/posts/${groupPost.id}/like`, { method: 'POST', cookie: owner.cookie })
    assert.equal(liked.status, 200)
    assert.equal(liked.data.posts.find((p) => p.id === groupPost.id).likes, 1)

    const commented = await jsonReq(`/api/posts/${groupPost.id}/comments`, {
      method: 'POST',
      cookie: owner.cookie,
      body: { body: 'Glad to be here' },
    })
    assert.equal(commented.status, 201)
    assert.equal(commented.data.comments.length, 1)

    // `other` declined the invite, so is an outsider.
    assert.equal((await jsonReq(`/api/groups/${groupId}/posts`, { cookie: other.cookie })).status, 404)
    assert.equal((await jsonReq(`/api/posts/${groupPost.id}/like`, { method: 'POST', cookie: other.cookie })).status, 404)
    assert.equal((await jsonReq(`/api/posts/${groupPost.id}/comments`, { cookie: other.cookie })).status, 404)
    assert.equal((await jsonReq(`/api/posts/${groupPost.id}/comments`)).status, 404)
    assert.equal(
      (await jsonReq(`/api/groups/${groupId}/posts`, { method: 'POST', cookie: other.cookie, body: { body: 'sneaky post' } })).status,
      404,
    )

    // A plain member cannot add or remove people.
    const memberAdd = await jsonReq(`/api/groups/${groupId}/members`, {
      method: 'POST',
      cookie: alum.cookie,
      body: { userIds: [other.id] },
    })
    assert.equal(memberAdd.status, 403)

    // Owner re-invites the decliner, then withdraws the invite.
    const add = await jsonReq(`/api/groups/${groupId}/members`, {
      method: 'POST',
      cookie: owner.cookie,
      body: { userIds: [other.id] },
    })
    assert.equal(add.status, 200)
    assert.equal(add.data.invited, 1)
    const withdraw = await jsonReq(`/api/groups/${groupId}/members/${other.id}`, {
      method: 'DELETE',
      cookie: owner.cookie,
    })
    assert.equal(withdraw.status, 200)

    // Owner cannot leave; a member can.
    assert.equal((await jsonReq(`/api/groups/${groupId}/members/${owner.id}`, { method: 'DELETE', cookie: owner.cookie })).status, 400)
    assert.equal((await jsonReq(`/api/groups/${groupId}/members/${alum.id}`, { method: 'DELETE', cookie: alum.cookie })).status, 200)

    // Only the owner can delete the group.
    assert.equal((await jsonReq(`/api/groups/${groupId}`, { method: 'DELETE', cookie: expertEmailUser.cookie })).status, 404)
    assert.equal((await jsonReq(`/api/groups/${groupId}`, { method: 'DELETE', cookie: owner.cookie })).status, 200)
    const gone = await jsonReq('/api/groups', { cookie: expertEmailUser.cookie })
    assert.equal(gone.data.invites.length, 0)
  })
})
