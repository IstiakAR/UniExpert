import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
// Must stay first: gives this run its own throwaway database.
import '../scripts/test-db.js'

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
      email: `tags-${ts}@du.ac.bd`,
      password: 'Password123',
      role: 'student',
      department: 'CSE',
      registrationNumber: `TAG-${ts}`,
      studyYear: '2022-23',
    },
  })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  return { id: res.data.user.id, cookie: res.headers.get('set-cookie').split(';')[0] }
}

const createPost = (cookie, tags, body = 'A post with some tags') =>
  jsonReq('/api/posts', { method: 'POST', cookie, body: { body, tag: 'General', domain: 'academics', tags } })

describe('Pending tags stay private to their creator', () => {
  it('hides a pending tag from others until an admin approves it', async () => {
    const creator = await register('Tag Creator')
    const other = await register('Tag Other')
    const slug = `pending${Date.now()}`

    const made = await createPost(creator.cookie, [slug])
    assert.equal(made.status, 201)
    const postId = made.data.posts[0].id
    assert.deepEqual(made.data.posts[0].tags, [slug])

    // Creator sees the tag on the post and its page, marked pending.
    const mine = await jsonReq(`/api/tags/${slug}`, { cookie: creator.cookie })
    assert.equal(mine.status, 200)
    assert.equal(mine.data.tag.status, 'pending')

    // Others do not: not on the post, not on the tag page, not in lists or search.
    const seen = await jsonReq(`/api/posts/${postId}`, { cookie: other.cookie })
    assert.deepEqual(seen.data.post.tags, [])
    assert.equal((await jsonReq(`/api/tags/${slug}`, { cookie: other.cookie })).status, 404)
    assert.equal((await jsonReq(`/api/tags/${slug}/follow`, { method: 'POST', cookie: other.cookie })).status, 404)
    const list = await jsonReq(`/api/tags?q=${slug}`, { cookie: other.cookie })
    assert.equal(list.data.tags.length, 0)
    const search = await jsonReq(`/api/search?q=${slug}`, { cookie: other.cookie })
    assert.equal(search.data.tags.length, 0)
    const domains = await jsonReq('/api/domains', { cookie: other.cookie })
    assert.ok(!domains.data.domains.some((d) => d.tags.some((t) => t.slug === slug)))

    // Others cannot claim or attach it either.
    assert.equal((await jsonReq('/api/tags', { method: 'POST', cookie: other.cookie, body: { label: slug, domain: 'academics' } })).status, 409)
    const theirs = await createPost(other.cookie, [slug])
    assert.deepEqual(theirs.data.posts[0].tags, [])

    // After approval everyone sees it.
    await pool.query(`UPDATE tags SET status = 'approved' WHERE slug = $1`, [slug])
    const approved = await jsonReq(`/api/posts/${postId}`, { cookie: other.cookie })
    assert.deepEqual(approved.data.post.tags, [slug])
    assert.equal((await jsonReq(`/api/tags/${slug}`, { cookie: other.cookie })).status, 200)
  })
})

describe('Followed tag alerts', () => {
  it('notifies followers once per post and never the author', async () => {
    const author = await register('Alert Author')
    const follower = await register('Alert Follower')
    const bystander = await register('Alert Bystander')

    // Two approved, seeded tags (see migration 011).
    for (const slug of ['ielts', 'gre']) {
      const res = await jsonReq(`/api/tags/${slug}/follow`, { method: 'POST', cookie: follower.cookie })
      assert.equal(res.data.following, true)
    }
    await jsonReq('/api/tags/ielts/follow', { method: 'POST', cookie: author.cookie })

    const made = await createPost(author.cookie, ['ielts', 'gre'], 'IELTS and GRE prep group forming')
    const postId = made.data.posts[0].id

    const alerts = (await jsonReq('/api/notifications', { cookie: follower.cookie })).data.notifications
      .filter((n) => n.kind === 'tag_post' && n.subjectId === postId)
    assert.equal(alerts.length, 1)
    assert.equal(alerts[0].payload.actorName, 'Alert Author')

    const authorAlerts = (await jsonReq('/api/notifications', { cookie: author.cookie })).data.notifications
    assert.ok(!authorAlerts.some((n) => n.kind === 'tag_post'))
    const bystanderAlerts = (await jsonReq('/api/notifications', { cookie: bystander.cookie })).data.notifications
    assert.ok(!bystanderAlerts.some((n) => n.kind === 'tag_post'))
  })
})
