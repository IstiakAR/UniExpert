// Throwaway database bootstrap. Must stay the first import: it points
// DATABASE_URL at a fresh local database before any server module loads, so
// a run with a hosted DATABASE_URL in .env never writes to it.
import '../scripts/test-db.js'
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

process.env.RATE_LIMIT_DISABLED = '1'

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

async function register(tag, ts) {
  const res = await jsonReq('/api/auth/register', {
    method: 'POST',
    body: {
      name: `Activity ${tag}`,
      email: `activity-${tag}-${ts}@du.ac.bd`,
      password: 'Password123',
      role: 'student',
      department: 'CSE',
      registrationNumber: `ACT-${tag}-${ts}`,
      studyYear: '2022-23',
    },
  })
  assert.equal(res.status, 201)
  return res.headers.get('set-cookie')?.split(';')[0]
}

describe('My Activity endpoint', () => {
  it('returns only the member’s own posts with accurate counters', async () => {
    const ts = Date.now()
    const alice = await register('alice', ts)
    const bob = await register('bob', ts)

    const first = await jsonReq('/api/posts', {
      method: 'POST',
      cookie: alice,
      body: { body: 'Alice activity post one', tag: 'General', domain: 'academics', tags: ['notes'] },
    })
    assert.equal(first.status, 201)
    const ownPostId = first.data.posts[0].id

    const second = await jsonReq('/api/posts', {
      method: 'POST',
      cookie: alice,
      body: { body: 'Alice activity post two', tag: 'General', domain: 'academics', tags: [] },
    })
    assert.equal(second.status, 201)

    const other = await jsonReq('/api/posts', {
      method: 'POST',
      cookie: bob,
      body: { body: 'Bob post should not appear for Alice', tag: 'General', domain: 'academics', tags: [] },
    })
    assert.equal(other.status, 201)

    // Bob likes and comments on Alice's first post.
    await jsonReq(`/api/posts/${ownPostId}/like`, { method: 'POST', cookie: bob })
    await jsonReq(`/api/posts/${ownPostId}/comments`, {
      method: 'POST',
      cookie: bob,
      body: { body: 'Nice one' },
    })

    const activity = await jsonReq('/api/activity', { cookie: alice })
    assert.equal(activity.status, 200)
    assert.equal(activity.data.posts.length, 2)
    assert.ok(activity.data.posts.every((post) => post.author.name === `Activity alice`))
    assert.equal(activity.data.stats.posts, 2)
    assert.equal(activity.data.stats.likes, 1)
    assert.equal(activity.data.stats.replies, 1)
    assert.equal(activity.data.hasMore, false)

    const anonymous = await jsonReq('/api/activity')
    assert.equal(anonymous.status, 401)
  })
})
