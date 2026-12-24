import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, beforeEach, describe, it } from 'node:test'

// Environment must be set before any server module reads config.js.
process.env.RATE_LIMIT_DISABLED = '1'
process.env.MEDIA_BUCKET = 'test-bucket'
process.env.AWS_ENDPOINT_URL_S3 = 'https://storage.test.invalid'
process.env.AWS_REGION = 'ap-southeast-1'
process.env.AWS_ACCESS_KEY_ID = 'test-access-key'
process.env.AWS_SECRET_ACCESS_KEY = 'test-secret-key'

await import('../scripts/test-db.js')
const {
  S3Client,
  HeadObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  AbortMultipartUploadCommand,
  ListMultipartUploadsCommand,
} = await import('@aws-sdk/client-s3')
const { createApp } = await import('../server/app.js')
const { migrate, query } = await import('../server/db.js')
const { config } = await import('../server/config.js')
const storage = await import('../server/storage/index.js')
const { migrateLegacyPostMedia, migrateProfilePhotos } = await import(
  '../scripts/migrate-media-to-storage.js'
)
const { expireStalePendingUploads, findOrphanedMedia } = await import(
  '../server/media/service.js'
)

await migrate()

// ---------------------------------------------------------------------------
// Fake Neon Object Storage: a real S3Client (so presigned URLs are genuinely
// signed) with `send` stubbed out. No network or credentials needed.
// ---------------------------------------------------------------------------
const objects = new Map() // key -> { body?, length, contentType }
const multipartUploads = new Map() // uploadId -> { Key, UploadId, Initiated }
const commands = []
const failPutKeys = new Set()

function isNotFound(command) {
  return command instanceof HeadObjectCommand
}
function notFound() {
  const error = new Error('NotFound')
  error.name = 'NotFound'
  error.$metadata = { httpStatusCode: 404 }
  return error
}

const fakeS3 = new S3Client({
  region: config.media.region,
  endpoint: config.media.endpoint,
  forcePathStyle: true,
  credentials: { accessKeyId: 'test-access-key', secretAccessKey: 'test-secret-key' },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
})
fakeS3.send = async (command) => {
  commands.push(command.constructor.name)
  const input = command.input
  if (isNotFound(command)) {
    const stored = objects.get(input.Key)
    if (!stored) throw notFound()
    return {
      ContentLength: stored.length ?? stored.body.byteLength,
      ContentType: stored.contentType,
      ETag: '"fake-etag"',
    }
  }
  if (command instanceof PutObjectCommand) {
    if (failPutKeys.has(input.Key)) {
      failPutKeys.delete(input.Key)
      throw new Error('simulated storage outage')
    }
    const body = Buffer.from(input.Body)
    objects.set(input.Key, { body, length: body.byteLength, contentType: input.ContentType })
    return { ETag: '"fake-etag"' }
  }
  if (command instanceof DeleteObjectCommand) {
    objects.delete(input.Key)
    return {}
  }
  if (command instanceof AbortMultipartUploadCommand) {
    multipartUploads.delete(input.UploadId)
    return {}
  }
  if (command instanceof ListMultipartUploadsCommand) {
    return { Uploads: [...multipartUploads.values()], IsTruncated: false }
  }
  throw new Error(`Unexpected S3 command in test: ${command.constructor.name}`)
}
storage.setS3ClientForTests(fakeS3)

function simulateStored(key, { bytes, size, contentType }) {
  const body = bytes ? Buffer.from(bytes) : undefined
  objects.set(key, {
    body,
    length: size ?? body.byteLength,
    contentType,
  })
}

let server
let baseUrl

before(async () => {
  server = createApp().listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  storage.resetS3Client()
  await new Promise((resolve) => server.close(resolve))
})

beforeEach(async () => {
  objects.clear()
  multipartUploads.clear()
  commands.length = 0
  failPutKeys.clear()
  await query(`
    TRUNCATE users, posts, post_comments, groups, group_members, sessions,
             media_objects
    RESTART IDENTITY CASCADE
  `)
})

async function req(method, path, { body, cookie, redirect = 'follow' } = {}) {
  const headers = {}
  if (cookie) headers.Cookie = cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect,
  })
  const text = await response.text()
  let data
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    data = { raw: text }
  }
  return { status: response.status, data, headers: response.headers, text }
}

let userCounter = 0
async function registerUser(name = 'Media Tester') {
  userCounter += 1
  const stamp = `${Date.now()}-${userCounter}`
  const res = await req('POST', '/api/auth/register', {
    body: {
      name,
      email: `media-${stamp}@du.ac.bd`,
      password: 'Password123',
      role: 'student',
      department: 'CSE',
      registrationNumber: `MED-${stamp}`,
      studyYear: '2022-23',
    },
  })
  assert.equal(res.status, 201, JSON.stringify(res.data))
  const cookie = res.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  return { id: res.data.user.id, cookie, user: res.data.user }
}

async function authorize(cookie, files, category = 'post') {
  return req('POST', '/api/uploads', { cookie, body: { category, files } })
}

// Simulates the browser uploading the bytes directly to storage and then
// telling the server the upload finished.
async function uploadAndComplete(cookie, file, { category = 'post', stored } = {}) {
  const auth = await authorize(cookie, [file], category)
  assert.equal(auth.status, 201, JSON.stringify(auth.data))
  const upload = auth.data.uploads[0]
  simulateStored(upload.objectKey, {
    bytes: stored?.bytes,
    size: stored?.size ?? file.size,
    contentType: stored?.contentType ?? file.mimeType,
  })
  const complete = await req('POST', upload.completeUrl, { cookie })
  return { upload, complete }
}

const jpeg = (name = 'photo.jpg', size = 2048) => ({
  name,
  mimeType: 'image/jpeg',
  size,
})

describe('Media upload authorization', () => {
  it('requires authentication for every upload endpoint', async () => {
    const cases = [
      ['POST', '/api/uploads', { category: 'post', files: [jpeg()] }],
      ['POST', '/api/uploads/sign', { method: 'PUT', key: 'post/x.jpg', contentType: 'image/jpeg' }],
      ['POST', `/api/uploads/${randomUUID()}/complete`, undefined],
      ['POST', `/api/uploads/${randomUUID()}/abort`, undefined],
      ['DELETE', `/api/uploads/${randomUUID()}`, undefined],
    ]
    for (const [method, path, body] of cases) {
      const res = await req(method, path, { body })
      assert.equal(res.status, 401, `${method} ${path}`)
    }
  })

  it('rejects bad categories, MIME types, mismatched extensions, empty files and too many files', async () => {
    const { cookie } = await registerUser()
    const badCases = [
      [[jpeg()], 'avatar', 400],
      [[{ name: 'note.txt', mimeType: 'text/plain', size: 10 }], 'post', 400],
      [[{ name: 'photo.png', mimeType: 'image/jpeg', size: 10 }], 'post', 400],
      [[{ name: 'photo', mimeType: 'image/png', size: 10 }], 'post', 400],
      [[{ name: 'empty.jpg', mimeType: 'image/jpeg', size: 0 }], 'post', 400],
      [[{ name: 'video.mov', mimeType: 'image/jpeg', size: 10 }], 'post', 400],
      [[jpeg('a.jpg'), jpeg('b.jpg'), jpeg('c.jpg'), jpeg('d.jpg'), jpeg('e.jpg')], 'post', 400],
      [[jpeg('p.jpg'), jpeg('q.jpg')], 'profile', 400],
      [[], 'post', 400],
    ]
    for (const [files, category, expected] of badCases) {
      const res = await authorize(cookie, files, category)
      assert.equal(res.status, expected, JSON.stringify({ files, category, got: res.data }))
    }
    // Allowed categories succeed up to their limits.
    const okPost = await authorize(cookie, [jpeg()], 'post')
    assert.equal(okPost.status, 201)
    const okProfile = await authorize(cookie, [{ name: 'me.png', mimeType: 'image/png', size: 100 }], 'profile')
    assert.equal(okProfile.status, 201)
    const okCover = await authorize(cookie, [{ name: 'cover.webp', mimeType: 'image/webp', size: 100 }], 'cover')
    assert.equal(okCover.status, 201)
  })

  it('accepts a valid profile upload but nothing larger than MAX_PROFILE_BYTES', async () => {
    const { cookie } = await registerUser()
    const tooBig = await authorize(
      cookie,
      [{ name: 'me.jpg', mimeType: 'image/jpeg', size: config.maxProfileBytes + 1 }],
      'profile',
    )
    assert.equal(tooBig.status, 413)
    const tooBigCover = await authorize(
      cookie,
      [{ name: 'cover.jpg', mimeType: 'image/jpeg', size: config.maxProfileBytes + 1 }],
      'cover',
    )
    assert.equal(tooBigCover.status, 413)
  })

  it('enforces per-file and per-post size ceilings', async () => {
    const { cookie } = await registerUser()
    const overFile = await authorize(cookie, [
      { name: 'huge.mp4', mimeType: 'video/mp4', size: config.maxUploadBytes + 1 },
    ])
    assert.equal(overFile.status, 413)

    const overPost = await authorize(cookie, [
      { name: 'a.mp4', mimeType: 'video/mp4', size: 30_000_000 },
      { name: 'b.mp4', mimeType: 'video/mp4', size: 30_000_000 },
    ])
    assert.equal(overPost.status, 413)
  })

  it('enforces per-user quotas and pending upload limits from existing rows', async () => {
    const { id, cookie } = await registerUser()
    await query(
      `INSERT INTO media_objects
         (id, user_id, object_key, original_name, mime_type, byte_size, category, status)
       VALUES ($1, $2, $3, 'big.jpg', 'image/jpeg', $4, 'post', 'ready')`,
      [randomUUID(), id, `post/${randomUUID()}.jpg`, config.media.userQuotaBytes],
    )
    const quota = await authorize(cookie, [jpeg()])
    assert.equal(quota.status, 413)
    assert.match(quota.data.error, /quota/i)

    // Pending uploads count toward the free slot limit.
    const owner = await registerUser()
    for (let index = 0; index < config.media.maxPendingUploads; index += 1) {
      await query(
        `INSERT INTO media_objects
           (id, user_id, object_key, original_name, mime_type, byte_size, category, status)
         VALUES ($1, $2, $3, 'p.jpg', 'image/jpeg', 100, 'post', 'pending')`,
        [randomUUID(), owner.id, `post/${randomUUID()}.jpg`],
      )
    }
    const pendingLimit = await authorize(owner.cookie, [jpeg()])
    assert.equal(pendingLimit.status, 429)
  })
})

describe('Single PUT upload lifecycle', () => {
  it('authorizes a presigned PUT with signed Content-Type and completes after HeadObject verification', async () => {
    const { id: userId, cookie } = await registerUser()
    const auth = await authorize(cookie, [jpeg('My Photo.JPG', 2048)])
    assert.equal(auth.status, 201)
    const upload = auth.data.uploads[0]
    assert.equal(upload.mode, 'single')
    assert.match(upload.objectKey, new RegExp(`^post/${upload.id}\\.jpg$`))
    assert.equal(upload.name, 'My Photo.JPG')
    assert.equal(upload.upload.method, 'PUT')
    assert.ok(upload.upload.url.startsWith('https://storage.test.invalid/test-bucket/'))
    const signedUrl = new URL(upload.upload.url)
    assert.match(signedUrl.searchParams.get('X-Amz-SignedHeaders'), /content-type/)
    assert.ok(!signedUrl.searchParams.get('X-Amz-SignedHeaders').includes('cache-control'))
    assert.equal(upload.upload.headers['Content-Type'], 'image/jpeg')
    assert.equal(auth.data.signUrl, '/api/uploads/sign')

    const pending = await query('SELECT * FROM media_objects WHERE id = $1', [upload.id])
    assert.equal(pending.rows[0].status, 'pending')
    assert.equal(pending.rows[0].user_id, userId)

    // Completing before the object exists must fail and leave the row pending.
    const missing = await req('POST', upload.completeUrl, { cookie })
    assert.equal(missing.status, 404)
    assert.equal((await query('SELECT status FROM media_objects WHERE id = $1', [upload.id])).rows[0].status, 'pending')

    simulateStored(upload.objectKey, { bytes: Buffer.alloc(2048, 1), contentType: 'image/jpeg' })
    const completed = await req('POST', upload.completeUrl, { cookie })
    assert.equal(completed.status, 200)
    assert.equal(completed.data.media.id, upload.id)
    assert.equal(completed.data.media.url, `/api/media/${upload.id}`)
    assert.equal(completed.data.media.size, 2048)
    assert.equal(completed.data.media.category, 'post')

    // Idempotent re-completion returns the same media without another HeadObject.
    const headCountBefore = commands.filter((name) => name === 'HeadObjectCommand').length
    const again = await req('POST', upload.completeUrl, { cookie })
    assert.equal(again.status, 200)
    assert.equal(again.data.media.id, upload.id)
    assert.equal(commands.filter((name) => name === 'HeadObjectCommand').length, headCountBefore)
  })

  it('deletes the stored object and fails the row when the real size or type does not match', async () => {
    const { cookie } = await registerUser()
    const auth = await authorize(cookie, [jpeg('size.jpg', 2048)])
    const upload = auth.data.uploads[0]
    simulateStored(upload.objectKey, { bytes: Buffer.alloc(10), contentType: 'image/jpeg' })
    const badSize = await req('POST', upload.completeUrl, { cookie })
    assert.equal(badSize.status, 400)
    assert.equal(objects.has(upload.objectKey), false)
    const row = (await query('SELECT status, deleted_at FROM media_objects WHERE id = $1', [upload.id])).rows[0]
    assert.equal(row.status, 'failed')
    assert.ok(row.deleted_at)

    const auth2 = await authorize(cookie, [jpeg('type.jpg', 2048)])
    const upload2 = auth2.data.uploads[0]
    simulateStored(upload2.objectKey, { bytes: Buffer.alloc(2048), contentType: 'image/png' })
    const badType = await req('POST', upload2.completeUrl, { cookie })
    assert.equal(badType.status, 400)
    assert.equal(objects.has(upload2.objectKey), false)
  })

  it('never lets another user sign, complete or abort an upload they do not own', async () => {
    const owner = await registerUser('Owner')
    const intruder = await registerUser('Intruder')
    const auth = await authorize(owner.cookie, [jpeg()])
    const upload = auth.data.uploads[0]

    const sign = await req('POST', '/api/uploads/sign', {
      cookie: intruder.cookie,
      body: { method: 'PUT', key: upload.objectKey, contentType: 'image/jpeg' },
    })
    assert.equal(sign.status, 404)

    const complete = await req('POST', upload.completeUrl, { cookie: intruder.cookie })
    assert.equal(complete.status, 404)

    const abort = await req('POST', upload.abortUrl, { cookie: intruder.cookie })
    assert.equal(abort.status, 404)

    const unknownKey = await req('POST', '/api/uploads/sign', {
      cookie: owner.cookie,
      body: { method: 'PUT', key: 'post/not-a-real-key.jpg', contentType: 'image/jpeg' },
    })
    assert.equal(unknownKey.status, 404)
  })

  it('rejects mismatched content type and invalid part numbers when signing', async () => {
    const { cookie } = await registerUser()
    const auth = await authorize(cookie, [jpeg()])
    const key = auth.data.uploads[0].objectKey

    const wrongType = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'PUT', key, contentType: 'image/png' },
    })
    assert.equal(wrongType.status, 400)

    const badMethod = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'PATCH', key },
    })
    assert.equal(badMethod.status, 400)

    const noUploadId = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'PUT', key, partNumber: 1 },
    })
    assert.equal(noUploadId.status, 400)

    const badPart = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'PUT', key, uploadId: 'mp-1', partNumber: 0 },
    })
    assert.equal(badPart.status, 400)

    const signedOk = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'PUT', key, contentType: 'image/jpeg' },
    })
    assert.equal(signedOk.status, 200)
    assert.equal(signedOk.data.headers['Content-Type'], 'image/jpeg')
    assert.ok(signedOk.data.url.startsWith('https://storage.test.invalid/test-bucket/'))
  })
})

describe('Multipart upload lifecycle', () => {
  const largeVideo = (size = config.media.multipartThresholdBytes + 1_000_000) => ({
    name: 'lecture.mp4',
    mimeType: 'video/mp4',
    size,
  })

  it('chooses multipart above the configured threshold and reports chunk settings', async () => {
    const { cookie } = await registerUser()
    const file = largeVideo()
    const auth = await authorize(cookie, [file])
    assert.equal(auth.status, 201)
    const upload = auth.data.uploads[0]
    assert.equal(upload.mode, 'multipart')
    assert.equal(upload.upload, undefined)
    assert.equal(upload.multipart.chunkSize, config.media.multipartChunkBytes)
    assert.equal(upload.multipart.concurrency, config.media.uploadConcurrency)
    assert.equal(upload.multipart.chunkSize >= 5 * 1024 * 1024, true)
  })

  it('initializes, signs parts, lists parts, completes and verifies a multipart upload', async () => {
    const { cookie } = await registerUser()
    const file = largeVideo(22_000_000)
    const auth = await authorize(cookie, [file])
    const upload = auth.data.uploads[0]
    const key = upload.objectKey

    const create = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'POST', key },
    })
    assert.equal(create.status, 200)
    assert.ok(create.data.url.startsWith('https://storage.test.invalid/test-bucket/'))
    assert.match(new URL(create.data.url).searchParams.get('X-Amz-SignedHeaders'), /content-type/)

    const uploadId = 'mp-upload-1'
    multipartUploads.set(uploadId, { Key: key, UploadId: uploadId, Initiated: new Date() })

    for (const partNumber of [1, 2]) {
      const part = await req('POST', '/api/uploads/sign', {
        cookie,
        body: { method: 'PUT', key, uploadId, partNumber },
      })
      assert.equal(part.status, 200)
      const parsed = new URL(part.data.url)
      assert.equal(parsed.searchParams.get('partNumber'), String(partNumber))
      assert.equal(parsed.searchParams.get('uploadId'), uploadId)
    }
    const row = (await query('SELECT multipart_upload_id FROM media_objects WHERE id = $1', [upload.id])).rows[0]
    assert.equal(row.multipart_upload_id, uploadId)

    const list = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'GET', key, uploadId, partNumberMarker: 0 },
    })
    assert.equal(list.status, 200)
    assert.equal(new URL(list.data.url).searchParams.get('uploadId'), uploadId)

    const complete = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'POST', key, uploadId },
    })
    assert.equal(complete.status, 200)
    assert.equal(new URL(complete.data.url).searchParams.get('uploadId'), uploadId)

    simulateStored(key, { size: file.size, contentType: 'video/mp4' })
    const finished = await req('POST', upload.completeUrl, { cookie })
    assert.equal(finished.status, 200)
    assert.equal(finished.data.media.type, 'video')
    assert.equal(finished.data.media.mimeType, 'video/mp4')
    const ready = (await query('SELECT status, multipart_upload_id FROM media_objects WHERE id = $1', [upload.id])).rows[0]
    assert.equal(ready.status, 'ready')
    assert.equal(ready.multipart_upload_id, null)
  })

  it('aborts a multipart upload and deletes any partial object', async () => {
    const { cookie } = await registerUser()
    const auth = await authorize(cookie, [largeVideo()])
    const upload = auth.data.uploads[0]
    const uploadId = 'mp-abort-me'
    multipartUploads.set(uploadId, { Key: upload.objectKey, UploadId: uploadId, Initiated: new Date() })
    await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'PUT', key: upload.objectKey, uploadId, partNumber: 1 },
    })

    const abort = await req('POST', upload.abortUrl, { cookie })
    assert.equal(abort.status, 200)
    assert.equal(abort.data.ok, true)
    assert.ok(commands.includes('AbortMultipartUploadCommand'))
    assert.equal(multipartUploads.has(uploadId), false)

    // Signing is refused once the upload is aborted (the row is gone).
    const late = await req('POST', '/api/uploads/sign', {
      cookie,
      body: { method: 'PUT', key: upload.objectKey, uploadId, partNumber: 1 },
    })
    assert.equal(late.status, 404)
  })
})

describe('Post attachments reference media by id', () => {
  it('rejects base64 payloads, foreign media, and reusing an attachment on a second post', async () => {
    const author = await registerUser('Author')
    const other = await registerUser('Other')

    const base64 = await req('POST', '/api/posts', {
      cookie: author.cookie,
      body: {
        body: 'Old style attachment',
        tag: 'General',
        media: [{ data: 'data:image/jpeg;base64,AAAA', type: 'image', mimeType: 'image/jpeg', name: 'a.jpg' }],
      },
    })
    assert.equal(base64.status, 400)

    const { upload, complete } = await uploadAndComplete(author.cookie, jpeg('lecture.jpg'))
    assert.equal(complete.status, 200)

    const foreign = await req('POST', '/api/posts', {
      cookie: other.cookie,
      body: { body: 'Stealing an attachment', tag: 'General', media: [upload.id] },
    })
    assert.equal(foreign.status, 400)

    const pendingAuth = await authorize(other.cookie, [jpeg('pending.jpg')])
    const pending = await req('POST', '/api/posts', {
      cookie: other.cookie,
      body: { body: 'Using an unfinished upload', tag: 'General', media: [pendingAuth.data.uploads[0].id] },
    })
    assert.equal(pending.status, 400)

    const created = await req('POST', '/api/posts', {
      cookie: author.cookie,
      body: { body: 'Lecture notes attached', tag: 'Study Group', media: [complete.data.media.url] },
    })
    assert.equal(created.status, 201)
    const post = created.data.posts[0]
    assert.deepEqual(post.media, [
      { type: 'image', mimeType: 'image/jpeg', name: 'lecture.jpg', url: `/api/media/${upload.id}` },
    ])

    const reuse = await req('POST', '/api/posts', {
      cookie: author.cookie,
      body: { body: 'Same attachment in another post', tag: 'General', media: [upload.id] },
    })
    assert.equal(reuse.status, 409)
  })
})

describe('Media delivery and authorization', () => {
  async function createCampusPostWithMedia(author) {
    const { upload, complete } = await uploadAndComplete(author.cookie, jpeg('pic.jpg'))
    assert.equal(complete.status, 200)
    const created = await req('POST', '/api/posts', {
      cookie: author.cookie,
      body: { body: 'A campus post with a photo', tag: 'General', media: [upload.id] },
    })
    assert.equal(created.status, 201)
    return { upload, post: created.data.posts[0] }
  }

  it('redirects signed-in viewers to a short-lived presigned GET and refuses signed-out requests', async () => {
    const author = await registerUser('Author')
    const viewer = await registerUser('Viewer')
    const { upload } = await createCampusPostWithMedia(author)

    const anon = await req('GET', `/api/media/${upload.id}`, { redirect: 'manual' })
    assert.equal(anon.status, 401)

    const allowed = await req('GET', `/api/media/${upload.id}`, {
      cookie: viewer.cookie,
      redirect: 'manual',
    })
    assert.equal(allowed.status, 302)
    const location = allowed.headers.get('location')
    assert.ok(location.startsWith(`https://storage.test.invalid/test-bucket/${upload.objectKey}?`))
    assert.match(location, /X-Amz-Signature=/)
    assert.match(location, /response-content-type=image%2Fjpeg/)
    assert.match(allowed.headers.get('cache-control'), /^private, max-age=/)
    assert.equal(allowed.headers.get('x-content-type-options'), 'nosniff')

    // Legacy /media/:id path resolves to the same media.
    const legacy = await req('GET', `/media/${upload.id}`, { cookie: viewer.cookie, redirect: 'manual' })
    assert.equal(legacy.status, 302)

    const badId = await req('GET', '/api/media/not-a-uuid', { cookie: viewer.cookie })
    assert.equal(badId.status, 404)
  })

  it('restricts private group attachments to active group members', async () => {
    const author = await registerUser('Group Owner')
    const outsider = await registerUser('Outsider')
    const group = await query(
      `INSERT INTO groups (slug, name, description, owner_id, visibility)
       VALUES ($1, 'Private Study', 'hidden', $2, 'private') RETURNING id`,
      [`private-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, author.id],
    )
    const groupId = group.rows[0].id
    await query(
      `INSERT INTO group_members (group_id, user_id, role, status)
       VALUES ($1, $2, 'owner', 'active')`,
      [groupId, author.id],
    )

    const { upload, complete } = await uploadAndComplete(author.cookie, jpeg('secret.jpg'))
    assert.equal(complete.status, 200)
    const post = await req('POST', `/api/groups/${groupId}/posts`, {
      cookie: author.cookie,
      body: { body: 'Members only notes', media: [upload.id] },
    })
    assert.equal(post.status, 201)
    assert.equal(post.data.posts[0].media[0].url, `/api/media/${upload.id}`)

    const denied = await req('GET', `/api/media/${upload.id}`, {
      cookie: outsider.cookie,
      redirect: 'manual',
    })
    assert.equal(denied.status, 404)

    const anon = await req('GET', `/api/media/${upload.id}`, { redirect: 'manual' })
    assert.equal(anon.status, 401)

    const allowed = await req('GET', `/api/media/${upload.id}`, {
      cookie: author.cookie,
      redirect: 'manual',
    })
    assert.equal(allowed.status, 302)
  })

  it('lets the owner preview an unattached upload but hides it from everyone else', async () => {
    const owner = await registerUser('Owner')
    const stranger = await registerUser('Stranger')
    const { upload, complete } = await uploadAndComplete(owner.cookie, jpeg())
    assert.equal(complete.status, 200)

    const mine = await req('GET', `/api/media/${upload.id}`, { cookie: owner.cookie, redirect: 'manual' })
    assert.equal(mine.status, 302)
    const theirs = await req('GET', `/api/media/${upload.id}`, { cookie: stranger.cookie, redirect: 'manual' })
    assert.equal(theirs.status, 404)
    const anon = await req('GET', `/api/media/${upload.id}`, { redirect: 'manual' })
    assert.equal(anon.status, 401)
  })

  it('keeps serving legacy BYTEA rows unchanged through both URL forms', async () => {
    const author = await registerUser('Legacy Author')
    const id = randomUUID()
    const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    await query(
      `INSERT INTO media_objects (id, mime_type, byte_size, data)
       VALUES ($1, 'image/png', $2, $3)`,
      [id, bytes.byteLength, bytes],
    )
    await query(
      `INSERT INTO posts (author_id, body, tag, media) VALUES ($1, 'Old post', 'General', $2)`,
      [
        author.id,
        JSON.stringify([{ type: 'image', mimeType: 'image/png', name: 'old.png', url: `/api/media/${id}` }]),
      ],
    )

    for (const path of [`/api/media/${id}`, `/media/${id}`]) {
      const res = await fetch(`${baseUrl}${path}`, { headers: { Cookie: author.cookie } })
      assert.equal(res.status, 200)
      assert.equal(res.headers.get('content-type'), 'image/png')
      assert.equal(res.headers.get('content-length'), String(bytes.byteLength))
      assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable')
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes)
    }

    const anon = await req('GET', `/api/media/${id}`, { redirect: 'manual' })
    assert.equal(anon.status, 401)
  })

  it('does not serve pending, failed or deleted media', async () => {
    const { cookie } = await registerUser()
    const auth = await authorize(cookie, [jpeg()])
    const upload = auth.data.uploads[0]
    simulateStored(upload.objectKey, { size: 2048, contentType: 'image/jpeg' })
    // Still pending (never completed).
    const pending = await req('GET', `/api/media/${upload.id}`, { cookie })
    assert.equal(pending.status, 404)

    await req('POST', upload.completeUrl, { cookie })
    const aborted = await req('DELETE', `/api/uploads/${upload.id}`, { cookie })
    assert.equal(aborted.status, 200)
    const gone = await req('GET', `/api/media/${upload.id}`, { cookie })
    assert.equal(gone.status, 404)
    assert.equal(objects.has(upload.objectKey), false)
  })
})

describe('Profile and cover photos as media references', () => {
  it('saves owned profile/cover media ids and returns URLs instead of base64', async () => {
    const { id, cookie } = await registerUser('Profile Owner')
    const profile = await uploadAndComplete(
      cookie,
      { name: 'me.png', mimeType: 'image/png', size: 512 },
      { category: 'profile' },
    )
    assert.equal(profile.complete.status, 200)
    const profileId = profile.complete.data.media.id
    assert.match(profile.upload.objectKey, new RegExp(`^profile/${profileId}\\.png$`))

    const cover = await uploadAndComplete(
      cookie,
      { name: 'cover.webp', mimeType: 'image/webp', size: 1024 },
      { category: 'cover' },
    )
    assert.equal(cover.complete.status, 200)
    const coverId = cover.complete.data.media.id

    const saved = await req('PUT', '/api/profile', {
      cookie,
      body: {
        name: 'Profile Owner',
        profileData: {
          profilePhoto: profile.complete.data.media.url,
          coverPhoto: coverId,
          headline: 'Hello',
        },
      },
    })
    assert.equal(saved.status, 200, JSON.stringify(saved.data))
    assert.equal(saved.data.user.profileData.profilePhoto, `/api/media/${profileId}`)
    assert.equal(saved.data.user.profileData.coverPhoto, `/api/media/${coverId}`)
    assert.ok(!JSON.stringify(saved.data).includes('data:image'))

    const row = (await query('SELECT profile_photo_id, cover_photo_id FROM users WHERE id = $1', [id])).rows[0]
    assert.equal(row.profile_photo_id, profileId)
    assert.equal(row.cover_photo_id, coverId)

    // Profile photos are visible to signed-in members, including in posts.
    const feed = await req('GET', '/api/auth/me', { cookie })
    assert.equal(feed.data.user.profileData.profilePhoto, `/api/media/${profileId}`)
    const photo = await req('GET', `/api/media/${profileId}`, { cookie, redirect: 'manual' })
    assert.equal(photo.status, 302)
    const anon = await req('GET', `/api/media/${profileId}`, { redirect: 'manual' })
    assert.equal(anon.status, 401)

    // The attached media can no longer be discarded from the composer.
    const remove = await req('DELETE', `/api/uploads/${profileId}`, { cookie })
    assert.equal(remove.status, 409)

    // Clearing the photo and failing validation paths.
    const wrongCategory = await uploadAndComplete(cookie, jpeg('post.jpg'), { category: 'post' })
    const rejected = await req('PUT', '/api/profile', {
      cookie,
      body: { name: 'Profile Owner', profileData: { profilePhoto: wrongCategory.complete.data.media.url } },
    })
    assert.equal(rejected.status, 400)

    const foreignUser = await registerUser('Other User')
    const foreign = await uploadAndComplete(foreignUser.cookie, jpeg('foreign.jpg'), { category: 'profile' })
    const stolen = await req('PUT', '/api/profile', {
      cookie,
      body: { name: 'Profile Owner', profileData: { profilePhoto: foreign.complete.data.media.url } },
    })
    assert.equal(stolen.status, 400)

    const cleared = await req('PUT', '/api/profile', {
      cookie,
      body: { name: 'Profile Owner', profileData: { profilePhoto: '', coverPhoto: null } },
    })
    assert.equal(cleared.status, 200)
    assert.equal(Object.hasOwn(cleared.data.user.profileData, 'profilePhoto'), false)
    assert.equal(Object.hasOwn(cleared.data.user.profileData, 'coverPhoto'), false)
    const clearedRow = (await query('SELECT profile_photo_id, cover_photo_id FROM users WHERE id = $1', [id])).rows[0]
    assert.equal(clearedRow.profile_photo_id, null)
    assert.equal(clearedRow.cover_photo_id, null)
  })
})

describe('Migration script (legacy BYTEA and base64 profile photos)', () => {
  const silentLogger = (entries) => ({
    info: (message) => entries.push(['info', message]),
    ok: (message) => entries.push(['ok', message]),
    plan: (message) => entries.push(['plan', message]),
    warn: (message) => entries.push(['warn', message]),
    summary: () => {},
  })

  it('migrates a legacy BYTEA attachment, verifies it, keeps the original bytes, and is rerunnable', async () => {
    const author = await registerUser('Legacy Owner')
    const mediaId = randomUUID()
    const bytes = Buffer.from('legacy attachment bytes')
    await query(
      `INSERT INTO media_objects (id, mime_type, byte_size, data, created_at)
       VALUES ($1, 'image/jpeg', $2, $3, now() - interval '1 day')`,
      [mediaId, bytes.byteLength, bytes],
    )
    await query(
      `INSERT INTO posts (author_id, body, tag, media) VALUES ($1, 'Legacy', 'General', $2)`,
      [author.id, JSON.stringify([{ type: 'image', mimeType: 'image/jpeg', name: 'old.jpg', url: `/api/media/${mediaId}` }])],
    )

    const dryEntries = []
    const dry = await migrateLegacyPostMedia({
      apply: false,
      limit: Infinity,
      force: false,
      logger: silentLogger(dryEntries),
    })
    assert.equal(dry.total, 1)
    assert.equal(dry.migrated, 1)
    assert.equal(objects.size, 0)
    assert.equal((await query('SELECT object_key FROM media_objects WHERE id = $1', [mediaId])).rows[0].object_key, null)

    const entries = []
    const applied = await migrateLegacyPostMedia({
      apply: true,
      limit: Infinity,
      force: false,
      logger: silentLogger(entries),
    })
    assert.equal(applied.migrated, 1)
    assert.equal(applied.failed, 0)
    const key = `post/${mediaId}.jpg`
    assert.equal(objects.get(key).body.equals(bytes), true)
    assert.equal(objects.get(key).contentType, 'image/jpeg')
    const row = (
      await query(
        'SELECT object_key, original_name, user_id, category, status, data FROM media_objects WHERE id = $1',
        [mediaId],
      )
    ).rows[0]
    assert.equal(row.object_key, key)
    assert.equal(row.original_name, 'attachment.jpg')
    assert.equal(Number(row.user_id), author.id)
    assert.equal(row.category, 'post')
    assert.equal(row.status, 'ready')
    // Original BYTEA bytes are never deleted by the migration.
    assert.ok(row.data)
    assert.equal(Buffer.from(row.data).equals(bytes), true)

    // Delivery now redirects to storage instead of streaming Postgres bytes.
    const delivery = await req('GET', `/api/media/${mediaId}`, {
      cookie: author.cookie,
      redirect: 'manual',
    })
    assert.equal(delivery.status, 302)
    assert.ok(delivery.headers.get('location').includes(`/test-bucket/${key}?`))

    // Running again finds nothing to do.
    const second = await migrateLegacyPostMedia({
      apply: true,
      limit: Infinity,
      force: false,
      logger: silentLogger([]),
    })
    assert.equal(second.total, 0)
  })

  it('migrates a base64 profile photo to a media row and strips the inline value, idempotently', async () => {
    const user = await registerUser('Photo Owner')
    const bytes = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    const dataUrl = `data:image/png;base64,${bytes.toString('base64')}`
    await query(
      `UPDATE users SET profile_data = jsonb_build_object('profilePhoto', $1::text, 'headline', 'keep me') WHERE id = $2`,
      [dataUrl, user.id],
    )

    const dryEntries = []
    const dry = await migrateProfilePhotos({
      apply: false,
      limit: Infinity,
      categoryFilter: null,
      logger: silentLogger(dryEntries),
    })
    assert.equal(dry.migrated, 1)
    assert.equal(objects.size, 0)

    const entries = []
    const applied = await migrateProfilePhotos({
      apply: true,
      limit: Infinity,
      categoryFilter: null,
      logger: silentLogger(entries),
    })
    assert.equal(applied.migrated, 1)
    assert.equal(applied.failed, 0)
    const row = (
      await query(
        'SELECT profile_photo_id, profile_data FROM users WHERE id = $1',
        [user.id],
      )
    ).rows[0]
    assert.ok(row.profile_photo_id)
    assert.equal(row.profile_data.profilePhoto, undefined)
    assert.equal(row.profile_data.headline, 'keep me')

    const media = await query('SELECT * FROM media_objects WHERE id = $1', [row.profile_photo_id])
    assert.equal(media.rows[0].category, 'profile')
    assert.equal(media.rows[0].status, 'ready')
    assert.equal(media.rows[0].user_id, user.id)
    assert.match(media.rows[0].object_key, /^profile\/.+\.png$/)
    assert.equal(objects.get(media.rows[0].object_key).body.equals(bytes), true)

    // Second run is a no-op.
    const again = await migrateProfilePhotos({
      apply: true,
      limit: Infinity,
      categoryFilter: null,
      logger: silentLogger([]),
    })
    assert.equal(again.total, 0)

    // The profile now exposes the media URL instead of base64.
    const me = await req('GET', '/api/auth/me', { cookie: user.cookie })
    assert.equal(me.data.user.profileData.profilePhoto, `/api/media/${row.profile_photo_id}`)
    assert.ok(!JSON.stringify(me.data).includes('data:image'))
  })

  it('logs a failed upload, continues with the rest, and leaves the failing row untouched for a retry', async () => {
    const badId = randomUUID()
    const goodId = randomUUID()
    const bytes = Buffer.from('some bytes to store')
    for (const id of [badId, goodId]) {
      await query(
        `INSERT INTO media_objects (id, mime_type, byte_size, data)
         VALUES ($1, 'image/jpeg', $2, $3)`,
        [id, bytes.byteLength, bytes],
      )
    }
    failPutKeys.add(`post/${badId}.jpg`)

    const entries = []
    const result = await migrateLegacyPostMedia({
      apply: true,
      limit: Infinity,
      force: false,
      logger: silentLogger(entries),
    })
    assert.equal(result.total, 2)
    assert.equal(result.migrated, 1)
    assert.equal(result.failed, 1)
    assert.ok(entries.some(([level, message]) => level === 'warn' && message.includes(badId) && message.includes('simulated storage outage')))

    const badRow = (await query('SELECT object_key, status, data FROM media_objects WHERE id = $1', [badId])).rows[0]
    assert.equal(badRow.object_key, null)
    assert.ok(badRow.data)
    const goodRow = (await query('SELECT object_key, status FROM media_objects WHERE id = $1', [goodId])).rows[0]
    assert.equal(goodRow.object_key, `post/${goodId}.jpg`)
    assert.equal(goodRow.status, 'ready')

    // Retrying after the outage clears only moves the failed row.
    const retry = await migrateLegacyPostMedia({
      apply: true,
      limit: Infinity,
      force: false,
      logger: silentLogger([]),
    })
    assert.equal(retry.total, 1)
    assert.equal(retry.migrated, 1)
    assert.equal(retry.failed, 0)
  })
})

describe('Abandoned upload cleanup helpers', () => {
  it('expires stale pending uploads and aborts their multipart uploads and objects', async () => {
    const user = await registerUser('Cleanup Owner')
    const staleId = randomUUID()
    const key = `post/${staleId}.jpg`
    await query(
      `INSERT INTO media_objects
         (id, user_id, object_key, original_name, mime_type, byte_size, category, status, multipart_upload_id, created_at)
       VALUES ($1, $2, $3, 'x.jpg', 'image/jpeg', 100, 'post', 'pending', 'mp-stale', now() - interval '48 hours')`,
      [staleId, user.id, key],
    )
    objects.set(key, { body: Buffer.alloc(0), length: 100, contentType: 'image/jpeg' })
    multipartUploads.set('mp-stale', { Key: key, UploadId: 'mp-stale', Initiated: new Date(Date.now() - 48 * 3600 * 1000) })

    const dry = await expireStalePendingUploads({ olderThanMs: 24 * 3600 * 1000, dryRun: true })
    assert.equal(dry.candidates, 1)
    assert.equal(objects.has(key), true)

    const applied = await expireStalePendingUploads({ olderThanMs: 24 * 3600 * 1000 })
    assert.equal(applied.marked, 1)
    assert.equal(applied.aborted, 1)
    assert.equal(applied.deletedObjects, 1)
    assert.equal(objects.has(key), false)
    assert.equal(multipartUploads.has('mp-stale'), false)
    const row = (await query('SELECT status, deleted_at FROM media_objects WHERE id = $1', [staleId])).rows[0]
    assert.equal(row.status, 'failed')
    assert.ok(row.deleted_at)
  })

  it('finds only unreferenced ready media past the grace period', async () => {
    const user = await registerUser('Orphan Owner')
    const orphanId = randomUUID()
    const attachedId = randomUUID()
    const photoId = randomUUID()
    for (const [id, category, age] of [
      [orphanId, 'post', '48 hours'],
      [attachedId, 'post', '48 hours'],
      [photoId, 'profile', '48 hours'],
    ]) {
      await query(
        `INSERT INTO media_objects
           (id, user_id, object_key, original_name, mime_type, byte_size, category, status, created_at)
         VALUES ($1, $2, $3, 'file.jpg', 'image/jpeg', 100, $4, 'ready', now() - $5::interval)`,
        [id, user.id, `${category}/${id}.jpg`, category, age],
      )
    }
    await query(
      `INSERT INTO posts (author_id, body, tag, media) VALUES ($1, 'Attached', 'General', $2)`,
      [user.id, JSON.stringify([{ type: 'image', mimeType: 'image/jpeg', name: 'file.jpg', url: `/api/media/${attachedId}` }])],
    )
    await query('UPDATE users SET profile_photo_id = $1 WHERE id = $2', [photoId, user.id])

    const rows = await findOrphanedMedia({ olderThanMs: 24 * 3600 * 1000, limit: 50 })
    const ids = rows.map((row) => row.id)
    assert.deepEqual(ids, [orphanId])

    // Within the grace period nothing is considered orphaned.
    const fresh = await findOrphanedMedia({ olderThanMs: 72 * 3600 * 1000, limit: 50 })
    assert.equal(fresh.length, 0)
  })

  it('lists multipart uploads for the cleanup script', async () => {
    multipartUploads.set('mp-1', { Key: 'post/a.jpg', UploadId: 'mp-1', Initiated: new Date() })
    const uploads = await storage.listMultipartUploads()
    assert.equal(uploads.length, 1)
    assert.equal(uploads[0].UploadId, 'mp-1')
  })
})
