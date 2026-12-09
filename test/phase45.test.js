import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import '../scripts/test-db.js'

process.env.RATE_LIMIT_DISABLED = '1'

const { createApp } = await import('../server/app.js')
const { migrate, pool } = await import('../server/db.js')
const { hashPassword } = await import('../server/auth.js')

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

async function jsonReq(path, { method = 'GET', body, cookie, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data, headers: res.headers }
}

describe('Phase 4–5: Lockout, Notifications, Reports & Admin Tag/Expertise Management', () => {
  it('locks account for 15 minutes after 5 failed login attempts', async () => {
    const ts = Date.now()
    const email = `lockout-${ts}@du.ac.bd`
    const reg = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Lockout User',
        email,
        password: 'CorrectPassword123',
        role: 'student',
        department: 'CSE',
        registrationNumber: `LOCK-${ts}`,
        studyYear: '2022-23',
      },
    })
    assert.equal(reg.status, 201)

    for (let i = 0; i < 5; i++) {
      const bad = await jsonReq('/api/auth/login', {
        method: 'POST',
        body: { email, password: 'WrongPassword!' },
      })
      assert.equal(bad.status, 401)
    }

    // 6th attempt even with the right password must be locked (429)
    const locked = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: { email, password: 'CorrectPassword123' },
    })
    assert.equal(locked.status, 429)
  })

  it('supports reports, notifications, admin tag merge/approve/delete, and per-tag expertise verification', async () => {
    const ts = Date.now()

    // Create admin directly for test
    const adminEmail = `phase45-admin-${ts}@du.ac.bd`
    await pool.query(
      `INSERT INTO users (name, email, password_hash, role, campus, status)
       VALUES ($1, $2, $3, 'admin', 'University of Dhaka', 'verified')`,
      ['Phase45 Admin', adminEmail, hashPassword('AdminPass123!')],
    )
    const adminLogin = await jsonReq('/admin/api/login', {
      method: 'POST',
      body: { email: adminEmail, password: 'AdminPass123!' },
    })
    assert.equal(adminLogin.status, 200)
    const adminCookie = adminLogin.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
    const csrf = adminLogin.data.csrfToken

    // Register a member & create a post + report it
    const memberEmail = `phase45-mem-${ts}@du.ac.bd`
    const memReg = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Member Reporter',
        email: memberEmail,
        password: 'Password123',
        role: 'alumni',
        department: 'CSE',
        registrationNumber: `MEM-${ts}`,
        studyYear: '2018-19',
      },
    })
    assert.equal(memReg.status, 201)
    const memCookie = memReg.headers.get('set-cookie')?.split(';')[0]
    const memId = memReg.data.user.id

    const postRes = await jsonReq('/api/posts', {
      method: 'POST',
      cookie: memCookie,
      body: { body: 'Test post for report moderation check', tag: 'General', domain: 'community', tags: ['startup'] },
    })
    const postId = postRes.data.posts[0].id

    const repRes = await jsonReq('/api/reports', {
      method: 'POST',
      cookie: memCookie,
      body: { targetType: 'post', targetId: postId, reason: 'Testing moderation queue' },
    })
    assert.equal(repRes.status, 201)

    // Admin reviews & removes reported post
    const adminReports = await jsonReq('/admin/api/reports', { cookie: adminCookie })
    assert.ok(adminReports.data.reports.some((r) => r.id === repRes.data.report.id))
    const resolveRes = await jsonReq(`/admin/api/reports/${repRes.data.report.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      headers: { 'X-Admin-CSRF': csrf },
      body: { decision: 'resolved', removeContent: true, note: 'Cleaned up' },
    })
    assert.equal(resolveRes.status, 200)

    // Admin updates member status with reason -> triggers notification
    const statusRes = await jsonReq(`/admin/api/users/${memId}/status`, {
      method: 'PATCH',
      cookie: adminCookie,
      headers: { 'X-Admin-CSRF': csrf },
      body: { status: 'verified', reason: 'Transcript verified' },
    })
    assert.equal(statusRes.status, 200)

    const notifs = await jsonReq('/api/notifications', { cookie: memCookie })
    assert.equal(notifs.status, 200)
    assert.ok(notifs.data.unreadCount >= 1)
    assert.ok(notifs.data.notifications.some((n) => n.kind === 'verification_update'))

    // Admin Tag Management: create two custom tags, approve one, merge one into another
    const t1 = await jsonReq('/api/tags', {
      method: 'POST',
      cookie: memCookie,
      body: { label: `#dup${ts}`, domain: 'career' },
    })
    const t2 = await jsonReq('/api/tags', {
      method: 'POST',
      cookie: memCookie,
      body: { label: `#main${ts}`, domain: 'career' },
    })
    const approveRes = await jsonReq(`/admin/api/tags/${t2.data.tag.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      headers: { 'X-Admin-CSRF': csrf },
      body: { status: 'approved' },
    })
    assert.equal(approveRes.status, 200)
    assert.equal(approveRes.data.tag.status, 'approved')

    const mergeRes = await jsonReq('/admin/api/tags/merge', {
      method: 'POST',
      cookie: adminCookie,
      headers: { 'X-Admin-CSRF': csrf },
      body: { sourceTagId: t1.data.tag.id, targetTagId: t2.data.tag.id },
    })
    assert.equal(mergeRes.status, 200)

    // Per-tag expertise verification
    const expTagRes = await jsonReq('/admin/api/expertise-tags', {
      method: 'PATCH',
      cookie: adminCookie,
      headers: { 'X-Admin-CSRF': csrf },
      body: { userId: memId, tagId: t2.data.tag.id, status: 'verified', reason: 'Confirmed experience' },
    })
    assert.equal(expTagRes.status, 200)
    assert.equal(expTagRes.data.item.status, 'verified')

    const delTagRes = await jsonReq(`/admin/api/tags/${t2.data.tag.id}`, {
      method: 'DELETE',
      cookie: adminCookie,
      headers: { 'X-Admin-CSRF': csrf },
    })
    assert.equal(delTagRes.status, 200)
  })
})
