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

describe('Feed Pagination & Global Search', () => {
  it('supports limit/offset pagination and global search across posts, tags, and people', async () => {
    const ts = Date.now()
    const uniqueToken = `uniqsearch${ts}`

    const reg = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: {
        name: `Searcher ${ts}`,
        email: `search-${ts}@du.ac.bd`,
        password: 'Password123',
        role: 'student',
        department: 'CSE',
        registrationNumber: `SRCH-${ts}`,
        studyYear: '2022-23',
      },
    })
    assert.equal(reg.status, 201)
    const cookie = reg.headers.get('set-cookie')?.split(';')[0]

    for (let i = 1; i <= 3; i++) {
      const p = await jsonReq('/api/posts', {
        method: 'POST',
        cookie,
        body: {
          body: `Post ${i} containing ${uniqueToken}`,
          tag: 'General',
          domain: 'academics',
          tags: ['notes'],
        },
      })
      assert.equal(p.status, 201)
    }

    const page1 = await jsonReq('/api/posts?limit=2&offset=0', { cookie })
    assert.equal(page1.status, 200)
    assert.equal(page1.data.posts.length, 2)
    assert.equal(page1.data.hasMore, true)

    const page2 = await jsonReq('/api/posts?limit=2&offset=2', { cookie })
    assert.equal(page2.status, 200)
    assert.ok(page2.data.posts.length >= 1)
    assert.notEqual(page1.data.posts[0].id, page2.data.posts[0].id)

    const search = await jsonReq(`/api/search?q=${uniqueToken}`, { cookie })
    assert.equal(search.status, 200)
    assert.equal(search.data.posts.length, 3)

    const tagSearch = await jsonReq('/api/search?q=ielts', { cookie })
    assert.equal(tagSearch.status, 200)
    assert.ok(tagSearch.data.tags.some((t) => t.slug === 'ielts'))
  })
})
