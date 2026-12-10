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
      email: `events-${ts}@du.ac.bd`,
      password: 'Password123',
      role: 'student',
      department: 'CSE',
      registrationNumber: `EVT-${ts}`,
      studyYear: '2022-23',
    },
  })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  return { id: res.data.user.id, cookie: res.headers.get('set-cookie').split(';')[0] }
}

const inHours = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString()
const post = (cookie, path, body) => jsonReq(path, { method: 'POST', cookie, body })

describe('Events', () => {
  it('creates, validates, lists, edits and RSVPs to campus events', async () => {
    const organiser = await register('Event Organiser')
    const guest = await register('Event Guest')

    // Validation
    assert.equal((await post(organiser.cookie, '/api/events', { title: 'x', startsAt: inHours(2) })).status, 400)
    assert.equal((await post(organiser.cookie, '/api/events', { title: 'Past talk', startsAt: inHours(-2) })).status, 400)
    assert.equal((await post(organiser.cookie, '/api/events', { title: 'Backwards', startsAt: inHours(3), endsAt: inHours(2) })).status, 400)

    const created = await post(organiser.cookie, '/api/events', {
      title: 'Thesis writing workshop',
      description: 'Bring a draft.',
      location: 'CSE Seminar Room',
      startsAt: inHours(24),
      endsAt: inHours(26),
    })
    assert.equal(created.status, 201, JSON.stringify(created.data))
    const eventId = created.data.event.id
    assert.equal(created.data.event.canEdit, true)

    const list = await jsonReq('/api/events', { cookie: guest.cookie })
    assert.ok(list.data.events.some((e) => e.id === eventId))

    // Only the organiser edits.
    assert.equal((await jsonReq(`/api/events/${eventId}`, { method: 'PUT', cookie: guest.cookie, body: { title: 'Hijacked', startsAt: inHours(24) } })).status, 403)
    const edited = await jsonReq(`/api/events/${eventId}`, {
      method: 'PUT',
      cookie: organiser.cookie,
      body: { title: 'Thesis writing workshop (room changed)', location: 'Room 401', startsAt: inHours(24), endsAt: inHours(26) },
    })
    assert.equal(edited.status, 200, JSON.stringify(edited.data))
    assert.equal(edited.data.event.location, 'Room 401')

    // RSVP, and the organiser hears about "going" only once per person.
    const going = await post(guest.cookie, `/api/events/${eventId}/rsvp`, { status: 'going' })
    assert.equal(going.status, 200)
    assert.equal(going.data.event.myStatus, 'going')
    assert.equal(going.data.event.goingCount, 1)
    await post(guest.cookie, `/api/events/${eventId}/rsvp`, { status: 'interested' })
    await post(guest.cookie, `/api/events/${eventId}/rsvp`, { status: 'going' })
    const alerts = (await jsonReq('/api/notifications', { cookie: organiser.cookie })).data.notifications
      .filter((n) => n.kind === 'event_going' && n.subjectId === eventId)
    assert.equal(alerts.length, 1)

    const mine = await jsonReq('/api/events?mine=1', { cookie: guest.cookie })
    assert.ok(mine.data.events.some((e) => e.id === eventId))

    const withdrawn = await post(guest.cookie, `/api/events/${eventId}/rsvp`, { status: null })
    assert.equal(withdrawn.data.event.myStatus, null)
    assert.equal(withdrawn.data.event.goingCount, 0)

    // Ended events show under "past" and take no RSVPs.
    await pool.query(`UPDATE events SET starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour' WHERE id = $1`, [eventId])
    const past = await jsonReq('/api/events?scope=past', { cookie: guest.cookie })
    assert.ok(past.data.events.some((e) => e.id === eventId))
    assert.equal((await post(guest.cookie, `/api/events/${eventId}/rsvp`, { status: 'going' })).status, 409)
  })

  it('keeps group events to members and tells attendees when one is cancelled', async () => {
    const owner = await register('Group Event Owner')
    const member = await register('Group Event Member')
    const outsider = await register('Group Event Outsider')

    const group = await post(owner.cookie, '/api/groups', { name: 'Event Circle', memberIds: [member.id] })
    const groupId = group.data.group.id
    await post(member.cookie, `/api/groups/${groupId}/respond`, { accept: true })

    // Only members may add an event to the group.
    assert.equal((await post(outsider.cookie, '/api/events', { title: 'Gatecrash', startsAt: inHours(5), groupId })).status, 403)
    const created = await post(owner.cookie, '/api/events', { title: 'Circle meetup', startsAt: inHours(5), groupId })
    assert.equal(created.status, 201, JSON.stringify(created.data))
    const eventId = created.data.event.id

    assert.equal((await jsonReq(`/api/events/${eventId}`, { cookie: outsider.cookie })).status, 404)
    const outsiderList = await jsonReq('/api/events', { cookie: outsider.cookie })
    assert.ok(!outsiderList.data.events.some((e) => e.id === eventId))
    const groupList = await jsonReq(`/api/events?groupId=${groupId}`, { cookie: member.cookie })
    assert.ok(groupList.data.events.some((e) => e.id === eventId))

    await post(member.cookie, `/api/events/${eventId}/rsvp`, { status: 'interested' })

    assert.equal((await jsonReq(`/api/events/${eventId}`, { method: 'DELETE', cookie: member.cookie })).status, 403)
    assert.equal((await jsonReq(`/api/events/${eventId}`, { method: 'DELETE', cookie: owner.cookie })).status, 200)

    const cancelled = (await jsonReq('/api/notifications', { cookie: member.cookie })).data.notifications
      .filter((n) => n.kind === 'event_cancelled' && n.subjectId === eventId)
    assert.equal(cancelled.length, 1)
    assert.equal(cancelled[0].payload.title, 'Circle meetup')
  })
})
