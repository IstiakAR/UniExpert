import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
// Must stay first: gives this run its own throwaway database.
import '../scripts/test-db.js'

const { createApp } = await import('../server/app.js')
const { migrate } = await import('../server/db.js')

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

let seq = 0
async function register(name) {
  seq += 1
  const ts = `${Date.now()}${seq}`
  const res = await jsonReq('/api/auth/register', {
    method: 'POST',
    body: {
      name,
      email: `links-${ts}@du.ac.bd`,
      password: 'Password123',
      role: 'student',
      department: 'CSE',
      registrationNumber: `LNK-${ts}`,
      studyYear: '2022-23',
    },
  })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  return { id: res.data.user.id, cookie: res.headers.get('set-cookie').split(';')[0] }
}

async function post(cookie, path, body) {
  return jsonReq(path, { method: 'POST', cookie, body })
}

describe('Shared post links', () => {
  it('serves a single campus post, hides group posts from non-members', async () => {
    const author = await register('Link Author')
    const outsider = await register('Link Outsider')

    const created = await post(author.cookie, '/api/posts', { body: 'A post to share by link', tag: 'General' })
    assert.equal(created.status, 201)
    const postId = created.data.posts[0].id

    const one = await jsonReq(`/api/posts/${postId}`, { cookie: outsider.cookie })
    assert.equal(one.status, 200)
    assert.equal(one.data.post.id, postId)
    assert.equal(one.data.post.author.id, author.id)

    assert.equal((await jsonReq('/api/posts/999999999', { cookie: outsider.cookie })).status, 404)
    assert.equal((await jsonReq('/api/posts/abc', { cookie: outsider.cookie })).status, 400)

    const group = await post(author.cookie, '/api/groups', { name: 'Link Group' })
    assert.equal(group.status, 201)
    const groupPost = await post(author.cookie, `/api/groups/${group.data.group.id}/posts`, { body: 'Members only post' })
    assert.equal(groupPost.status, 201, JSON.stringify(groupPost.data))
    const groupPostId = groupPost.data.posts[0].id

    assert.equal((await jsonReq(`/api/posts/${groupPostId}`, { cookie: outsider.cookie })).status, 404)
    const asMember = await jsonReq(`/api/posts/${groupPostId}`, { cookie: author.cookie })
    assert.equal(asMember.status, 200)
    assert.equal(asMember.data.post.groupId, group.data.group.id)
  })
})

describe('Reports for comments, users and groups', () => {
  it('validates targets, blocks self-reports and duplicates', async () => {
    const author = await register('Report Author')
    const reporter = await register('Report Reporter')
    const reason = 'Spam content here'

    const created = await post(author.cookie, '/api/posts', { body: 'Reportable post body', tag: 'General' })
    const postId = created.data.posts[0].id
    const commented = await post(author.cookie, `/api/posts/${postId}/comments`, { body: 'A reportable reply' })
    assert.equal(commented.status, 201, JSON.stringify(commented.data))
    const commentId = commented.data.comments[0].id

    // Comment
    assert.equal((await post(reporter.cookie, '/api/reports', { targetType: 'comment', targetId: commentId, reason })).status, 201)
    // Duplicate while still open
    assert.equal((await post(reporter.cookie, '/api/reports', { targetType: 'comment', targetId: commentId, reason })).status, 409)
    // Missing comment
    assert.equal((await post(reporter.cookie, '/api/reports', { targetType: 'comment', targetId: 999999999, reason })).status, 404)

    // User, and never yourself
    assert.equal((await post(reporter.cookie, '/api/reports', { targetType: 'user', targetId: author.id, reason })).status, 201)
    assert.equal((await post(reporter.cookie, '/api/reports', { targetType: 'user', targetId: reporter.id, reason })).status, 400)

    // Group: only someone who belongs to it (member or invitee)
    const group = await post(author.cookie, '/api/groups', { name: 'Reported Group' })
    const groupId = group.data.group.id
    assert.equal((await post(reporter.cookie, '/api/reports', { targetType: 'group', targetId: groupId, reason })).status, 404)
    await post(author.cookie, `/api/groups/${groupId}/members`, { userIds: [reporter.id] })
    assert.equal((await post(reporter.cookie, '/api/reports', { targetType: 'group', targetId: groupId, reason })).status, 201)
  })
})
