import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import '../scripts/test-db.js'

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

describe('6 Domains & Tags System', () => {
  it('lists all 6 domains and supports #tag autocomplete', async () => {
    const domainsRes = await jsonReq('/api/domains')
    assert.equal(domainsRes.status, 200)
    assert.equal(domainsRes.data.domains.length, 6)
    const ids = domainsRes.data.domains.map((d) => d.id)
    assert.deepEqual(ids, [
      'academics',
      'career',
      'higher-studies',
      'skills-projects',
      'community',
      'campus-life',
    ])

    const autoRes = await jsonReq('/api/tags?domain=career&q=int')
    assert.equal(autoRes.status, 200)
    assert.ok(autoRes.data.tags.some((t) => t.slug === 'internship'))
  })

  it('creates custom tags, attaches up to 5 tags to posts, and toggles tag follow', async () => {
    const email = `tags-tester-${Date.now()}@du.ac.bd`
    const reg = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Tags Tester',
        email,
        password: 'Password123',
        role: 'student',
        department: 'CSE',
        registrationNumber: `TAG-${Date.now()}`,
        studyYear: '2022-23',
      },
    })
    assert.equal(reg.status, 201)
    const cookie = reg.headers.get('set-cookie')?.split(';')[0]
    assert.ok(cookie)

    const customSlug = `custom${Date.now().toString().slice(-5)}`
    const createTag = await jsonReq('/api/tags', {
      method: 'POST',
      cookie,
      body: { label: `#${customSlug}`, domain: 'skills-projects' },
    })
    assert.equal(createTag.status, 201)
    assert.equal(createTag.data.tag.slug, customSlug)
    assert.equal(createTag.data.tag.domain, 'skills-projects')

    const postRes = await jsonReq('/api/posts', {
      method: 'POST',
      cookie,
      body: {
        body: 'Looking for teammates for the upcoming hackathon!',
        tag: 'Research',
        domain: 'skills-projects',
        tags: ['hackathon', 'teamup', customSlug],
      },
    })
    assert.equal(postRes.status, 201)
    const createdPost = postRes.data.posts[0]
    assert.equal(createdPost.domain, 'skills-projects')
    assert.ok(createdPost.tags.includes('hackathon'))
    assert.ok(createdPost.tags.includes(customSlug))

    const followRes = await jsonReq(`/api/tags/${customSlug}/follow`, {
      method: 'POST',
      cookie,
    })
    assert.equal(followRes.status, 200)
    assert.equal(followRes.data.following, true)
    assert.equal(followRes.data.followerCount, 1)

    const tagPage = await jsonReq(`/api/tags/${customSlug}`, { cookie })
    assert.equal(tagPage.status, 200)
    assert.equal(tagPage.data.tag.following, true)
    assert.equal(tagPage.data.posts.length, 1)

    const followedRes = await jsonReq('/api/tags/followed', { cookie })
    assert.equal(followedRes.status, 200)
    assert.ok(followedRes.data.slugs.includes(customSlug))

    const unfollowRes = await jsonReq(`/api/tags/${customSlug}/follow`, {
      method: 'POST',
      cookie,
    })
    assert.equal(unfollowRes.status, 200)
    assert.equal(unfollowRes.data.following, false)
    assert.equal(unfollowRes.data.followerCount, 0)
  })
})
