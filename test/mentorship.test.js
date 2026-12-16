import assert from 'node:assert/strict'
import { after, before, it } from 'node:test'
import '../scripts/test-db.js'

const { createApp } = await import('../server/app.js')
const { migrate, pool } = await import('../server/db.js')
const { campusDate, makeSchedule } = await import('../server/mentorship-schedule.js')

let server
let origin

before(async () => {
  await migrate()
  server = createApp().listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
})

async function request(path, { cookie, method = 'GET', body, connection } = {}) {
  const res = await fetch(origin + path, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(connection ? { 'X-Mentorship-Connection': connection } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, data: await res.json(), headers: res.headers }
}

let sequence = 0
async function member(name, mentor = false) {
  const registration = `mentorship-${++sequence}`
  const res = await request('/api/auth/register', {
    method: 'POST',
    body: {
      name, email: `${registration}@du.ac.bd`, password: 'Password123', role: 'student',
      department: 'CSE', registrationNumber: registration, studyYear: '2022-23',
    },
  })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  const { id } = res.data.user
  if (mentor) await pool.query("UPDATE users SET role = 'expert', status = 'verified' WHERE id = $1", [id])
  const cookie = res.headers.getSetCookie()[0].split(';')[0]
  return {
    id,
    cookie,
    get: (path, connection) => request(path, { cookie, connection }),
    post: (path, body, connection) => request(path, { method: 'POST', cookie, body, connection }),
    put: (path, body) => request(path, { method: 'PUT', cookie, body }),
    patch: (path, body) => request(path, { method: 'PATCH', cookie, body }),
    delete: (path) => request(path, { method: 'DELETE', cookie }),
  }
}

const api = '/api/mentorship'
const tomorrow = () => campusDate(Date.now() + 86_400_000)

it('fits fixed-duration sessions around hourly breaks and rejects invalid availability', () => {
  const fields = { date: tomorrow(), startTime: '09:00', endTime: '12:00', durationMinutes: 25, modes: ['text'] }
  const schedule = makeSchedule(fields)
  const minutes = (date) => (date - schedule.startsAt) / 60_000
  assert.deepEqual(schedule.slots.map((slot) => [minutes(slot.startsAt), minutes(slot.endsAt)]), [
    [0, 25], [25, 50], [70, 95], [95, 120], [140, 165],
  ])
  assert.equal(makeSchedule({ ...fields, endTime: '09:20' }), null)
  assert.equal(makeSchedule({ ...fields, date: '2026-02-30' }), null)
  assert.equal(makeSchedule({ ...fields, modes: ['text', 'text'] }), null)
  const now = Date.parse(`${fields.date}T09:05:00+06:00`)
  const today = makeSchedule(fields, now)
  assert.equal(today.slots[0].startsAt.toISOString(), schedule.slots[0].startsAt.toISOString())
  assert.equal(makeSchedule(fields, Date.parse(`${fields.date}T12:00:00+06:00`)), null)
})

it('edits vacant slots and preserves confirmed bookings', async () => {
  const [mentor, otherMentor, learner] = await Promise.all([
    member('Schedule Editor', true), member('Another Mentor', true), member('Scheduled Learner'),
  ])
  const fields = {
    date: tomorrow(), startTime: '10:00', endTime: '12:00', durationMinutes: 30,
    modes: ['audio', 'text'],
  }
  const published = await mentor.post(`${api}/days`, fields)
  assert.equal(published.status, 201)
  const id = published.data.id
  const url = `${api}/days/${id}`
  const slots = async () => (await learner.get(`${api}/mentors/${mentor.id}/slots`)).data.days[0].slots
  const original = await slots()
  assert.equal((await otherMentor.put(url, fields)).status, 404)
  const edited = await mentor.put(url, { ...fields, durationMinutes: 20 })
  assert.equal(edited.status, 200, JSON.stringify(edited.data))
  const revised = await slots()
  assert.equal(revised.length, 5)
  assert.ok(revised.every((slot) => !original.some((previous) => previous.id === slot.id)))
  const booking = { title: 'Review my schedule', modes: ['audio'] }
  assert.equal((await learner.post(`${api}/slots/${original[0].id}/book`, booking)).status, 404)
  const confirmed = await learner.post(`${api}/slots/${revised[0].id}/book`, booking)
  assert.equal(confirmed.status, 201)
  const [beforeEdit] = (await learner.get(`${api}/dashboard`)).data.bookings
  assert.equal((await mentor.put(url, { ...fields, durationMinutes: 15 })).status, 409)
  assert.equal((await mentor.put(url, { ...fields, durationMinutes: 20, modes: ['text'] })).status, 409)
  assert.equal((await mentor.put(url, { ...fields, durationMinutes: 20, endTime: '12:40' })).status, 200)
  const [afterEdit] = (await learner.get(`${api}/dashboard`)).data.bookings
  assert.deepEqual(afterEdit, beforeEdit)
  assert.equal((await slots())[0].id, revised[0].id)
})

it('generates availability from My Profile and turns an accepted request into a booked session', async () => {
  const [mentor, learner] = await Promise.all([member('Weekly Mentor'), member('Accepted Learner')])
  await pool.query("UPDATE users SET role = 'faculty', status = 'verified' WHERE id = $1", [mentor.id])
  const date = tomorrow()
  const dayName = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', weekday: 'long' })
    .format(new Date(`${date}T12:00:00+06:00`))
  const availability = {
    enabled: true, days: [dayName], startTime: '09:16', endTime: '11:30',
    durationMinutes: 30, modes: ['audio', 'text'],
  }
  const saveAvailability = (settings) => mentor.put('/api/profile', {
    name: 'Weekly Mentor', profileData: { mentorship: settings },
  })
  assert.equal((await saveAvailability(availability)).status, 200)

  const dashboard = async (user) => (await user.get(`${api}/dashboard`)).data
  const { days, bookings } = await dashboard(mentor)
  assert.deepEqual(bookings, [])
  assert.equal(days.length, 4)
  assert.equal(days[0].date, date)
  assert.equal(days[0].startsAt, new Date(`${date}T09:16:00+06:00`).toISOString())
  assert.deepEqual(days[0].slots.map((slot) => (Date.parse(slot.startsAt) - Date.parse(days[0].startsAt)) / 60_000), [0, 30, 70, 100])
  await pool.query('UPDATE users SET mentorship_generated_on = NULL WHERE id = $1', [mentor.id])
  const publicDays = (await learner.get(`${api}/mentors/${mentor.id}/slots`)).data.days
  assert.deepEqual(publicDays[0].slots, days[0].slots)

  const { data: { request: incoming } } = await learner.post('/api/requests', {
    expertId: mentor.id, message: 'I would like to discuss research options.',
  })
  assert.equal((await dashboard(mentor)).acceptedRequests.length, 0)
  assert.equal((await mentor.patch(`/api/requests/${incoming.id}`, { status: 'accepted' })).status, 200)
  assert.equal((await dashboard(mentor)).acceptedRequests[0].id, incoming.id)
  assert.equal((await dashboard(learner)).acceptedRequests[0].hosting, false)

  const slot = days[0].slots[0]
  const details = { title: 'Research options', modes: ['audio'], requestId: incoming.id }
  const booked = await learner.post(`${api}/slots/${slot.id}/book`, details)
  assert.equal(booked.status, 201, JSON.stringify(booked.data))
  assert.equal((await dashboard(mentor)).acceptedRequests.length, 0)
  assert.equal((await dashboard(learner)).bookings[0].id, booked.data.id)
  assert.equal((await learner.post(`${api}/slots/${days[0].slots[1].id}/book`, details)).status, 409)

  const bookedFirst = await learner.post(`${api}/slots/${days[0].slots[1].id}/book`, {
    title: 'Follow-up session', modes: ['audio'],
  })
  assert.equal(bookedFirst.status, 201)
  const { data: { request: followUp } } = await learner.post('/api/requests', {
    expertId: mentor.id, message: 'I would like a follow-up on the research plan.',
  })
  assert.equal((await mentor.patch(`/api/requests/${followUp.id}`, { status: 'accepted' })).status, 200)
  assert.equal((await dashboard(mentor)).acceptedRequests.length, 0)

  assert.equal((await saveAvailability({ ...availability, startTime: '13:00', endTime: '15:00', durationMinutes: 20 })).status, 200)
  const edited = (await dashboard(mentor)).days
  assert.equal(edited[0].startsAt, days[0].startsAt)
  assert.equal(edited[0].slots[0].id, slot.id)
  assert.ok(edited[0].slots.every((slot) => slot.status === 'booked'))
  assert.equal(edited[1].durationMinutes, 20)

  const roomPath = `${api}/days/${days[0].id}/room`
  await pool.query(
    `UPDATE mentorship_days SET session_date = (now() AT TIME ZONE 'Asia/Dhaka')::date,
       starts_at = now() + interval '1 minute', ends_at = now() + interval '2 hours' WHERE id = $1`,
    [days[0].id],
  )
  assert.equal((await mentor.post(roomPath)).status, 409)
  await pool.query("UPDATE mentorship_days SET starts_at = now() - interval '1 second' WHERE id = $1", [days[0].id])
  assert.equal((await mentor.post(roomPath)).status, 200)
})

it('publishes a fixed date by itself and avoids duplicate slots when it matches a weekly day', async () => {
  const [mentor, learner] = await Promise.all([member('Fixed Date Mentor', true), member('Fixed Date Learner')])
  const fixedDate = campusDate(Date.now() + 45 * 86_400_000)
  const settings = {
    enabled: true, days: [], fixedDate, startTime: '14:00', endTime: '15:30',
    durationMinutes: 20, modes: ['text'],
  }
  const save = (mentorship) => mentor.put('/api/profile', {
    name: 'Fixed Date Mentor', profileData: { mentorship },
  })
  const list = async () => (await learner.get(`${api}/mentors/${mentor.id}/slots`)).data.days
  for (const invalid of ['2027-02-30', campusDate(Date.now() - 86_400_000)]) {
    assert.equal((await save({ ...settings, fixedDate: invalid })).status, 400)
  }
  const saved = await save(settings)
  assert.equal(saved.status, 200, JSON.stringify(saved.data))
  assert.equal(saved.data.user.profileData.mentorship.fixedDate, fixedDate)
  const directory = (await learner.get('/api/experts')).data.experts
  assert.equal(directory.find((person) => person.id === mentor.id).profileData.mentorship.fixedDate, fixedDate)

  const days = await list()
  assert.deepEqual(days.map((day) => day.date), [fixedDate])
  const [oldDay] = days
  assert.equal(oldDay.startsAt, new Date(`${fixedDate}T14:00:00+06:00`).toISOString())
  assert.equal(oldDay.slots.length, 4)
  assert.equal((await mentor.post(`${api}/days/${oldDay.id}/room`)).status, 409)
  const [oldSlot] = oldDay.slots
  assert.equal((await learner.post(`${api}/slots/${oldSlot.id}/book`, {
    title: 'Fixed-date discussion', modes: ['text'],
  })).status, 201)

  const nextDate = tomorrow()
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', weekday: 'long' })
    .format(new Date(`${nextDate}T12:00:00+06:00`))
  assert.equal((await save({ ...settings, fixedDate: nextDate, days: [weekday] })).status, 200)
  const updated = await list()
  assert.equal(updated.length, 5)
  assert.equal(updated.filter((day) => day.date === nextDate).length, 1)
  assert.deepEqual(updated.find((day) => day.id === oldDay.id).slots, [{ ...oldSlot, status: 'booked' }])
})

it('holds requested slots, confirms only on approval, and releases changed or withdrawn slots', async () => {
  const [mentor, learner, other] = await Promise.all([
    member('Request Mentor', true), member('Request Learner'), member('Another Learner'),
  ])
  assert.equal((await mentor.post(`${api}/days`, {
    date: tomorrow(), startTime: '10:00', endTime: '12:00', durationMinutes: 20, modes: ['text'],
  })).status, 201)
  const list = async () => (await learner.get(`${api}/mentors/${mentor.id}/slots`)).data.days[0].slots
  const [first, second, third, fourth] = await list()
  const details = (slot) => ({ slotId: slot.id, title: 'Career planning', description: 'Discuss next steps.', modes: ['text'] })
  const send = (user, slot) => user.post('/api/requests', { ...details(slot), expertId: mentor.id })
  const concurrent = await Promise.all([send(learner, first), send(other, first)])
  assert.deepEqual(concurrent.map((result) => result.status).sort(), [201, 409], JSON.stringify(concurrent))
  const won = concurrent[0].status === 201
  const [owner, outsider] = won ? [learner, other] : [other, learner]
  const pending = concurrent[won ? 0 : 1].data.request
  const url = `/api/requests/${pending.id}`
  const dashboard = async (user) => (await user.get(`${api}/dashboard`)).data
  assert.equal(pending.status, 'pending')
  assert.equal(pending.session.slotId, first.id)
  assert.equal((await list())[0].status, 'reserved')
  assert.equal((await dashboard(owner)).bookings.length, 0)
  assert.equal((await owner.post(`${api}/bookings/${pending.session.bookingId}/room/join`, {})).status, 404)

  const another = await send(outsider, second)
  const otherUrl = `/api/requests/${another.data.request.id}`
  assert.equal(another.status, 201)
  assert.equal((await mentor.patch(`${url}/slot`, details(third))).status, 403)
  assert.equal((await outsider.delete(url)).status, 403)
  assert.equal((await owner.patch(`${url}/slot`, details(second))).status, 409)
  assert.equal((await list())[0].status, 'reserved')
  const changed = await owner.patch(`${url}/slot`, details(third))
  assert.equal(changed.status, 200, JSON.stringify(changed.data))
  assert.equal(changed.data.request.session.slotId, third.id)
  assert.equal((await list())[0].status, 'available')
  assert.equal((await mentor.patch(url, { status: 'accepted', bookingId: pending.session.bookingId })).status, 409)
  assert.equal((await mentor.patch(url, { status: 'accepted', bookingId: changed.data.request.session.bookingId })).status, 200)
  const [confirmed] = (await dashboard(owner)).bookings
  assert.equal(confirmed.status, 'confirmed')
  assert.equal(confirmed.code, undefined)
  assert.equal((await pool.query('SELECT kind FROM notifications WHERE mentorship_booking_id = $1', [confirmed.id])).rows[0].kind, 'mentorship_reminder')

  const changedAgain = await owner.patch(`${url}/slot`, details(fourth))
  assert.equal(changedAgain.status, 200)
  assert.equal(changedAgain.data.request.status, 'pending')
  assert.notEqual(changedAgain.data.request.session.bookingId, confirmed.id)
  assert.equal((await owner.post(`${api}/bookings/${confirmed.id}/room/join`)).status, 404)
  assert.equal((await list())[2].status, 'available')
  assert.equal((await mentor.patch(url, { status: 'accepted' })).status, 200)
  const withdrawn = await owner.delete(url)
  assert.equal(withdrawn.data.request.status, 'withdrawn')
  assert.equal((await list())[3].status, 'available')
  assert.equal((await dashboard(owner)).bookings.length, 0)
  assert.equal((await mentor.patch(otherUrl, { status: 'declined' })).status, 200)
  assert.equal((await list())[1].status, 'available')

  const expires = await send(owner, first)
  await pool.query(`UPDATE mentorship_slots SET starts_at = now() - interval '1 second' WHERE id = $1`, [first.id])
  const requests = (await mentor.get('/api/requests')).data.incoming
  assert.equal(requests.find((item) => item.id === expires.data.request.id).status, 'expired')
  assert.equal((await mentor.patch(`/api/requests/${expires.data.request.id}`, { status: 'accepted' })).status, 409)
  assert.equal((await send(owner, third)).status, 201)
})

it('lets a host run a room alone, admit approved learners, share private media and extend around bookings', async () => {
  const [mentor, learner, guest, next] = await Promise.all([
    member('Room Host', true), member('Booked Learner'), member('Approved Guest'), member('Next Learner'),
  ])
  const modes = ['text', 'audio', 'video']
  const scheduled = await mentor.post(`${api}/days`, {
    date: tomorrow(), startTime: '10:00', endTime: '12:00', durationMinutes: 30, modes,
  })
  assert.equal(scheduled.status, 201)
  const dayId = scheduled.data.id
  const [first, second, third] = (await learner.get(`${api}/mentors/${mentor.id}/slots`)).data.days[0].slots
  const proposed = await learner.post('/api/requests', { expertId: mentor.id, slotId: first.id, modes })
  assert.equal(proposed.status, 201, JSON.stringify(proposed.data))
  assert.equal(proposed.data.request.session.title, 'Mentorship session')
  assert.equal((await mentor.patch(`/api/requests/${proposed.data.request.id}`, { status: 'accepted' })).status, 200)
  const approved = await guest.post('/api/requests', { expertId: mentor.id, message: 'Join the discussions today.' })
  assert.equal((await mentor.patch(`/api/requests/${approved.data.request.id}`, { status: 'accepted' })).status, 200)
  assert.equal((await next.post(`${api}/slots/${third.id}/book`, { modes })).status, 201)

  await pool.query(
    `UPDATE mentorship_days SET session_date = (now() AT TIME ZONE 'Asia/Dhaka')::date,
       starts_at = now() - interval '1 minute', ends_at = now() + interval '119 minutes' WHERE id = $1`,
    [dayId],
  )
  await pool.query(
    `UPDATE mentorship_slots s SET starts_at = d.starts_at + make_interval(mins => offsets.minutes),
                                   ends_at = d.starts_at + make_interval(mins => offsets.minutes + 30)
     FROM mentorship_days d, unnest($2::bigint[], ARRAY[0, 30, 70]) AS offsets(slot_id, minutes)
     WHERE d.id = $1 AND s.id = offsets.slot_id`,
    [dayId, [first.id, second.id, third.id]],
  )
  assert.equal((await mentor.post(`${api}/days/${dayId}/room`)).status, 200)
  const id = proposed.data.request.session.bookingId
  const room = `${api}/bookings/${id}/room`
  const host = await mentor.post(`${room}/join`)
  assert.equal(host.status, 200)
  const hostToken = host.data.connectionId
  const solo = (await mentor.get(room, hostToken)).data
  assert.deepEqual(solo.participants.map((person) => person.id), [mentor.id])
  assert.deepEqual(solo.approved, [{ id: guest.id, name: 'Approved Guest', invited: false }])
  assert.equal((await guest.post(`${room}/join`)).status, 404)
  assert.equal((await mentor.post(`${room}/guests/${guest.id}`, {}, hostToken)).status, 409)

  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXhUAAAAASUVORK5CYII='
  assert.equal((await mentor.post(`${room}/messages`, {
    body: 'This was shared before the invitation.',
    attachment: { data: png, name: 'photo.png' },
  }, hostToken)).status, 201)
  assert.equal((await request(`${room}/capacity`, { method: 'PATCH', cookie: mentor.cookie, body: { capacity: 2 }, connection: hostToken })).status, 200)
  assert.equal((await mentor.post(`${room}/guests/${next.id}`, {}, hostToken)).status, 404)
  assert.equal((await mentor.post(`${room}/guests/${guest.id}`, {}, hostToken)).status, 200)
  const guestDashboard = (await guest.get(`${api}/dashboard`)).data
  assert.equal(guestDashboard.bookings[0].id, id)
  assert.equal(guestDashboard.bookings[0].guest, true)
  const guestToken = (await guest.post(`${room}/join`)).data.connectionId
  const learnerToken = (await learner.post(`${room}/join`)).data.connectionId
  const group = (await guest.get(room, guestToken)).data
  assert.equal(group.participants.length, 3)
  assert.deepEqual(group.approved, [])
  assert.deepEqual(group.messages, [])
  const privateMessage = (await mentor.get(room, hostToken)).data.messages[0]
  const privateAttachment = `${room}/messages/${privateMessage.id}/attachment`
  assert.equal((await guest.get(privateAttachment, guestToken)).status, 404)
  assert.equal((await learner.get(privateAttachment)).status, 403)
  const photo = await fetch(origin + privateAttachment, {
    headers: { Cookie: learner.cookie, 'X-Mentorship-Connection': learnerToken },
  })
  assert.equal(photo.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), Buffer.from(png.split(',')[1], 'base64'))
  assert.equal((await guest.post(`${room}/messages`, { attachment: { name: 'photo.png', data: png } }, guestToken)).status, 201)

  const extended = await mentor.post(`${room}/extend`, { minutes: 5 }, hostToken)
  assert.equal(extended.status, 200)
  assert.equal(Date.parse(extended.data.expiresAt) - Date.parse(host.data.expiresAt), 300_000)
  assert.equal((await guest.get(room, guestToken)).data.expiresAt, extended.data.expiresAt)
  assert.equal((await guest.post(`${room}/extend`, { minutes: 5 }, guestToken)).status, 403)
  const currentSlots = (await next.get(`${api}/mentors/${mentor.id}/slots`)).data.days[0].slots
  assert.equal(currentSlots.find((item) => item.id === second.id).status, 'reserved')
  assert.equal((await next.post(`${api}/slots/${second.id}/book`, { modes })).status, 409)
  assert.equal((await mentor.post(`${room}/extend`, { minutes: 30 }, hostToken)).status, 200)
  assert.equal((await mentor.post(`${room}/extend`, { minutes: 10 }, hostToken)).status, 409)

  const hostMedia = (await mentor.post(`${room}/media`, { enabled: true }, hostToken)).data.mediaId
  const guestMedia = (await guest.post(`${room}/media`, { enabled: true }, guestToken)).data.mediaId
  const learnerMedia = (await learner.post(`${room}/media`, { enabled: true }, learnerToken)).data.mediaId
  for (const [media, sdp] of [[guestMedia, 'v=0 guest'], [learnerMedia, 'v=0 learner']]) {
    assert.equal((await mentor.post(`${room}/signal`, { senderMediaId: hostMedia, recipientMediaId: media, sdp }, hostToken)).status, 200)
  }
  assert.equal((await guest.get(room, guestToken)).data.participants.find((person) => person.id === mentor.id).sdp, 'v=0 guest')
  assert.equal((await learner.get(room, learnerToken)).data.participants.find((person) => person.id === mentor.id).sdp, 'v=0 learner')

  assert.equal((await request(`${room}/guests/${guest.id}`, {
    method: 'DELETE', cookie: mentor.cookie, connection: hostToken,
  })).status, 200)
  assert.equal((await guest.get(room, guestToken)).status, 404)
})

it('confirms a single booking, delivers scheduled alerts, and restricts each room to its assigned slot', async () => {
  const [mentor, otherMentor, one, two] = await Promise.all([
    member('Mentor One', true), member('Mentor Two', true), member('Student One'), member('Student Two'),
  ])
  const fields = {
    date: tomorrow(), startTime: '10:00', endTime: '12:00', durationMinutes: 30,
    modes: ['audio', 'text'],
  }
  assert.equal((await one.post(`${api}/days`, fields)).status, 403)
  const published = await mentor.post(`${api}/days`, fields)
  assert.equal(published.status, 201, JSON.stringify(published.data))
  assert.equal(published.data.slotCount, 3)
  const dayId = published.data.id
  assert.equal((await mentor.post(`${api}/days`, fields)).status, 409)
  assert.equal((await otherMentor.post(`${api}/days`, fields)).status, 201)
  const [day] = (await one.get(`${api}/mentors/${mentor.id}/slots`)).data.days
  const [first, second, third] = day.slots
  const book = (user, slot = first, body = {}) => user.post(`${api}/slots/${slot.id}/book`, {
    title: 'Portfolio review', description: 'Review my work.', modes: ['audio', 'text'], ...body,
  })
  assert.equal((await book(one, first, { title: ' ' })).status, 400)
  assert.equal((await book(one, first, { modes: ['video'] })).status, 400)

  const options = await Promise.all([book(one), book(two)])
  assert.deepEqual(options.map((result) => result.status).sort(), [201, 409], JSON.stringify(options))
  const won = options.findIndex((result) => result.status === 201)
  const bookingId = options[won].data.id
  const [learner, other] = won === 0 ? [one, two] : [two, one]
  const [overlappingDay] = (await learner.get(`${api}/mentors/${otherMentor.id}/slots`)).data.days
  assert.equal((await book(learner, overlappingDay.slots[0])).status, 409)
  assert.equal((await book(other, second, { modes: ['text'] })).status, 201)
  assert.equal((await learner.get(`${api}/mentors/${mentor.id}/slots`)).data.days[0].slots[0].status, 'booked')
  const dashboard = await learner.get(`${api}/dashboard`)
  assert.equal(dashboard.headers.get('cache-control'), 'no-store')
  assert.equal(dashboard.data.bookings[0].code, undefined)
  assert.equal((await mentor.get(`${api}/dashboard`)).data.bookings[0].code, undefined)
  assert.equal((await learner.get('/api/notifications')).data.unreadCount, 0)
  await learner.post('/api/notifications/read', {})
  await pool.query(`UPDATE notifications SET created_at = now() WHERE kind = 'mentorship_reminder' AND subject_id = $1`, [bookingId])
  const alerts = (await learner.get('/api/notifications')).data
  assert.equal(alerts.unreadCount, 1)
  assert.equal(alerts.notifications[0].kind, 'mentorship_reminder')

  const room = `${api}/bookings/${bookingId}/room`
  const dayRoom = `${api}/days/${dayId}/room`
  assert.equal((await mentor.post(dayRoom)).status, 409)
  assert.equal((await learner.post(`${room}/join`)).status, 409)
  assert.equal((await other.post(`${room}/join`)).status, 404)

  // Advance this schedule into today's active window without waiting.
  await pool.query(
    `UPDATE mentorship_days SET session_date = (now() AT TIME ZONE 'Asia/Dhaka')::date,
       starts_at = now() - interval '1 minute', ends_at = now() + interval '119 minutes' WHERE id = $1`,
    [dayId],
  )
  await pool.query(
    `UPDATE mentorship_slots s SET starts_at = d.starts_at + make_interval(mins => offsets.minutes),
                                   ends_at = d.starts_at + make_interval(mins => offsets.minutes + 30)
     FROM mentorship_days d, unnest($2::bigint[], ARRAY[0, 30, 70]) AS offsets(slot_id, minutes)
     WHERE d.id = $1 AND s.id = offsets.slot_id`,
    [dayId, [first.id, second.id, third.id]],
  )
  assert.equal((await learner.post(`${room}/join`)).status, 409)
  assert.equal((await other.post(dayRoom)).status, 404)
  assert.equal((await mentor.post(dayRoom)).status, 200)
  assert.equal((await mentor.post(dayRoom)).status, 200)
  assert.equal((await mentor.put(`${api}/days/${dayId}`, fields)).status, 409)
  for (const user of [learner, other]) {
    const notifications = (await user.get('/api/notifications')).data.notifications
    assert.equal(notifications.filter((item) => item.kind === 'mentorship_room_ready').length, 1)
  }
  const otherBookingId = (await other.get(`${api}/dashboard`)).data.bookings[0].id
  assert.equal((await other.post(`${api}/bookings/${otherBookingId}/room/join`)).status, 409)
  assert.equal((await request(`${room}/join`, { method: 'POST' })).status, 401)
  assert.equal((await other.post(`${room}/join`)).status, 404)
  assert.equal((await learner.get(room)).status, 403)

  const hosted = await mentor.post(`${room}/join`)
  const joined = await learner.post(`${room}/join`)
  assert.equal(hosted.status, 200, JSON.stringify(hosted.data))
  assert.equal(joined.status, 200, JSON.stringify(joined.data))
  const hostConnection = hosted.data.connectionId
  const learnerConnection = joined.data.connectionId
  assert.equal((await other.get(room, learnerConnection)).status, 404)
  assert.equal((await learner.get(room, hostConnection)).status, 403)
  assert.equal((await learner.post(`${room}/messages`, { body: 'Hello mentor' }, learnerConnection)).status, 201)
  const hostState = (await mentor.get(room, hostConnection)).data
  assert.equal(hostState.peerPresent, true)
  assert.equal(hostState.messages[0].body, 'Hello mentor')

  const hostMedia = (await mentor.post(`${room}/media`, { enabled: true }, hostConnection)).data.mediaId
  const learnerMedia = (await learner.post(`${room}/media`, { enabled: true }, learnerConnection)).data.mediaId
  const sdp = 'v=0\r\n'
  assert.equal((await mentor.post(`${room}/signal`, {
    sdp, senderMediaId: hostMedia, recipientMediaId: learnerMedia,
  }, hostConnection)).status, 200)
  assert.equal((await learner.get(room, learnerConnection)).data.sdp, sdp)

  const rejoined = await learner.post(`${room}/join`)
  assert.equal((await learner.get(room, learnerConnection)).status, 403)
  await pool.query(`UPDATE mentorship_slots SET starts_at = now() - interval '30 minutes',
    ends_at = now() - interval '1 second' WHERE id = $1`, [first.id])
  assert.equal((await learner.get(room, rejoined.data.connectionId)).status, 410)
  assert.equal((await learner.post(`${room}/messages`, { body: 'Late message' }, rejoined.data.connectionId)).status, 410)
  const past = (await learner.get(`${api}/dashboard`)).data.bookings[0]
  assert.equal(past.status, 'completed')
  assert.equal(past.code, undefined)
})
