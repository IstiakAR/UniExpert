import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import '../scripts/test-db.js'

process.env.RATE_LIMIT_DISABLED = '1'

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

describe('Help System (Ask, Help Inbox, Answer, Skip, Solve)', () => {
  it('routes tagged question to matching verified expert Help Inbox, answers, and marks solved', async () => {
    const ts = Date.now()

    // 1. Register a student
    const stuRes = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Help Student',
        email: `help-stu-${ts}@du.ac.bd`,
        password: 'Password123',
        role: 'student',
        department: 'CSE',
        registrationNumber: `HSTU-${ts}`,
        studyYear: '2022-23',
      },
    })
    assert.equal(stuRes.status, 201)
    const stuCookie = stuRes.headers.get('set-cookie')?.split(';')[0]

    // 2. Register an expert/alumni and mark them verified with #ielts expertise
    const expEmail = `help-exp-${ts}@du.ac.bd`
    const expRes = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Help Alumni Expert',
        email: expEmail,
        password: 'Password123',
        role: 'alumni',
        department: 'CSE',
        registrationNumber: `HEXP-${ts}`,
        studyYear: '2018-19',
      },
    })
    assert.equal(expRes.status, 201)
    const expCookie = expRes.headers.get('set-cookie')?.split(';')[0]
    await pool.query(
      `UPDATE users SET status = 'verified', expertise = 'ielts, scholarship' WHERE LOWER(email) = $1`,
      [expEmail],
    )

    // 3. Student asks a question tagged #ielts
    const askRes = await jsonReq('/api/help/questions', {
      method: 'POST',
      cookie: stuCookie,
      body: {
        title: `How to score 7.5+ in IELTS Writing ${ts}?`,
        description: 'Looking for practical tips on Task 2 essay structure and time management.',
        domain: 'higher-studies',
        tags: ['ielts', 'scholarship'],
      },
    })
    assert.equal(askRes.status, 201)
    assert.equal(askRes.data.question.status, 'open')
    const qId = askRes.data.question.id

    // 4. Verified expert sees it in Help Inbox
    const inbox1 = await jsonReq('/api/help/inbox', { cookie: expCookie })
    assert.equal(inbox1.status, 200)
    assert.equal(inbox1.data.eligible, true)
    assert.ok(inbox1.data.questions.some((q) => q.id === qId))

    // 5. Expert answers & offers mentorship -> status becomes 'answered'
    const ansRes = await jsonReq(`/api/help/questions/${qId}/answers`, {
      method: 'POST',
      cookie: expCookie,
      body: {
        body: 'Practice 2 timed essays per week and focus on clear topic sentences.',
        offerMentorship: true,
      },
    })
    assert.equal(ansRes.status, 201)
    assert.equal(ansRes.data.answer.isMentorshipOffer, true)

    // 6. Similar answered questions API finds it
    const simRes = await jsonReq(`/api/help/similar?domain=higher-studies&q=IELTS`)
    assert.equal(simRes.status, 200)
    assert.ok(simRes.data.questions.some((q) => q.id === qId))

    // 7. Student accepts answer -> status becomes 'solved'
    const acceptRes = await jsonReq(`/api/help/questions/${qId}/accept`, {
      method: 'POST',
      cookie: stuCookie,
      body: { answerId: ansRes.data.answer.id },
    })
    assert.equal(acceptRes.status, 200)
    assert.equal(acceptRes.data.status, 'solved')

    // 8. Solved question no longer appears in open/answered Help Inbox
    const inbox2 = await jsonReq('/api/help/inbox', { cookie: expCookie })
    assert.ok(!inbox2.data.questions.some((q) => q.id === qId))
  })
})
