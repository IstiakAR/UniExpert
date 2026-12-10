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

describe('Database-Synced Bookmarks', () => {
  it('toggles bookmarks in PostgreSQL and persists across requests', async () => {
    const ts = Date.now()
    const reg = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Bookmark Tester',
        email: `bmk-${ts}@du.ac.bd`,
        password: 'Password123',
        role: 'student',
        department: 'CSE',
        registrationNumber: `BMK-${ts}`,
        studyYear: '2022-23',
      },
    })
    assert.equal(reg.status, 201)
    const cookie = reg.headers.get('set-cookie')?.split(';')[0]

    const postRes = await jsonReq('/api/posts', {
      method: 'POST',
      cookie,
      body: { body: 'Bookmark persistence check post', tag: 'General', domain: 'academics', tags: ['notes'] },
    })
    assert.equal(postRes.status, 201)
    const postId = postRes.data.posts[0].id

    const save = await jsonReq(`/api/bookmarks/${postId}`, { method: 'POST', cookie })
    assert.equal(save.status, 200)
    assert.equal(save.data.saved, true)
    assert.ok(save.data.postIds.includes(postId))

    const list1 = await jsonReq('/api/bookmarks', { cookie })
    assert.equal(list1.status, 200)
    assert.ok(list1.data.postIds.includes(postId))

    const remove = await jsonReq(`/api/bookmarks/${postId}`, { method: 'POST', cookie })
    assert.equal(remove.status, 200)
    assert.equal(remove.data.saved, false)
    assert.ok(!remove.data.postIds.includes(postId))
  })
})
