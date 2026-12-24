// Thin command + presign layer over Neon Object Storage.
//
// Routes never talk to the S3 SDK directly: they ask this module for a
// short-lived presigned URL or for an object's metadata. File bytes never pass
// through Express on the upload path. The migration/cleanup scripts use the
// server-side putObjectBytes/deleteObject helpers because they run outside a
// request and are explicitly invoked.
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { config } from '../config.js'
import { getBucket, getS3Client } from './s3.js'

export {
  getBucket,
  mediaStorageConfigured,
  resetS3Client,
  setS3ClientForTests,
} from './s3.js'

function requireClient() {
  const client = getS3Client()
  if (!client) {
    const error = new Error('File storage is not configured on this server.')
    error.status = 503
    error.code = 'STORAGE_UNCONFIGURED'
    throw error
  }
  return client
}

function isNotFoundError(error) {
  const status = error?.$metadata?.httpStatusCode
  const code = error?.Code || error?.code || error?.name
  return (
    status === 404 ||
    code === 'NotFound' ||
    code === 'NoSuchKey' ||
    code === 'NoSuchUpload' ||
    code === '404'
  )
}

export { isNotFoundError }

export function publicObjectUrl(key) {
  const endpoint = config.media.endpoint.replace(/\/+$/, '')
  const bucket = encodeURIComponent(getBucket())
  const safeKey = String(key).split('/').map(encodeURIComponent).join('/')
  return `${endpoint}/${bucket}/${safeKey}`
}

// ---------- Presigned URLs (browser talks directly to Neon) ----------

// Content-Type is excluded from presigned headers by default; we re-enable it
// (`signableHeaders`) so the browser cannot upload a different type than the
// one authorized. Do not add Cache-Control or Content-Disposition here: the
// browser cannot set them on XHR/fetch, and a signed forbidden header makes
// every upload fail with SignatureDoesNotMatch.
const SIGNED_HEADERS = new Set(['content-type'])

export async function presignPut({ key, mimeType, expiresIn }) {
  const client = requireClient()
  const url = await getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: getBucket(),
      Key: key,
      ContentType: mimeType,
    }),
    {
      expiresIn: expiresIn || config.media.uploadUrlTtlSeconds,
      signableHeaders: SIGNED_HEADERS,
    },
  )
  // The browser must send exactly the headers that were signed.
  return { url, headers: { 'Content-Type': mimeType } }
}

export async function presignGet({ key, mimeType, expiresIn }) {
  const client = requireClient()
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: getBucket(),
      Key: key,
      ResponseContentType: mimeType,
      ResponseContentDisposition: 'inline',
    }),
    { expiresIn: expiresIn || config.media.downloadUrlTtlSeconds },
  )
}

export async function presignMultipartCreate({ key, mimeType, expiresIn }) {
  const client = requireClient()
  return getSignedUrl(
    client,
    new CreateMultipartUploadCommand({
      Bucket: getBucket(),
      Key: key,
      ContentType: mimeType,
    }),
    {
      expiresIn: expiresIn || config.media.uploadUrlTtlSeconds,
      signableHeaders: SIGNED_HEADERS,
    },
  )
}

export async function presignUploadPart({ key, uploadId, partNumber, expiresIn }) {
  const client = requireClient()
  return getSignedUrl(
    client,
    new UploadPartCommand({
      Bucket: getBucket(),
      Key: key,
      UploadId: uploadId,
      PartNumber: partNumber,
    }),
    { expiresIn: expiresIn || config.media.uploadUrlTtlSeconds },
  )
}

export async function presignListParts({ key, uploadId, partNumberMarker, expiresIn }) {
  const client = requireClient()
  const input = {
    Bucket: getBucket(),
    Key: key,
    UploadId: uploadId,
  }
  if (partNumberMarker) input.PartNumberMarker = partNumberMarker
  return getSignedUrl(client, new ListPartsCommand(input), {
    expiresIn: expiresIn || config.media.uploadUrlTtlSeconds,
  })
}

export async function presignCompleteMultipart({ key, uploadId, expiresIn }) {
  const client = requireClient()
  return getSignedUrl(
    client,
    new CompleteMultipartUploadCommand({
      Bucket: getBucket(),
      Key: key,
      UploadId: uploadId,
    }),
    { expiresIn: expiresIn || config.media.uploadUrlTtlSeconds },
  )
}

export async function presignAbortMultipart({ key, uploadId, expiresIn }) {
  const client = requireClient()
  return getSignedUrl(
    client,
    new AbortMultipartUploadCommand({
      Bucket: getBucket(),
      Key: key,
      UploadId: uploadId,
    }),
    { expiresIn: expiresIn || config.media.uploadUrlTtlSeconds },
  )
}

// ---------- Server-side operations (verification, migration, cleanup) ----------

export async function headObject(key) {
  const client = requireClient()
  try {
    const response = await client.send(
      new HeadObjectCommand({ Bucket: getBucket(), Key: key }),
    )
    return {
      contentLength: Number(response.ContentLength ?? 0),
      contentType: response.ContentType || '',
      etag: response.ETag || '',
    }
  } catch (error) {
    if (isNotFoundError(error)) return null
    throw error
  }
}

export async function putObjectBytes({ key, body, mimeType }) {
  const client = requireClient()
  const result = await client.send(
    new PutObjectCommand({
      Bucket: getBucket(),
      Key: key,
      Body: body,
      ContentType: mimeType,
      ContentDisposition: 'inline',
      CacheControl: 'private, max-age=31536000, immutable',
      ContentLength: body.byteLength,
    }),
  )
  return { etag: result.ETag || '' }
}

export async function deleteObject(key) {
  const client = requireClient()
  try {
    await client.send(new DeleteObjectCommand({ Bucket: getBucket(), Key: key }))
  } catch (error) {
    if (!isNotFoundError(error)) throw error
  }
}

export async function abortMultipartUpload({ key, uploadId }) {
  const client = requireClient()
  try {
    await client.send(
      new AbortMultipartUploadCommand({
        Bucket: getBucket(),
        Key: key,
        UploadId: uploadId,
      }),
    )
  } catch (error) {
    if (!isNotFoundError(error)) throw error
  }
}

export async function listMultipartUploads() {
  const client = requireClient()
  const uploads = []
  let keyMarker
  let uploadIdMarker
  do {
    const page = await client.send(
      new ListMultipartUploadsCommand({
        Bucket: getBucket(),
        ...(keyMarker ? { KeyMarker: keyMarker } : {}),
        ...(uploadIdMarker ? { UploadIdMarker: uploadIdMarker } : {}),
      }),
    )
    for (const upload of page.Uploads || []) uploads.push(upload)
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined
    uploadIdMarker = page.IsTruncated ? page.NextUploadIdMarker : undefined
  } while (keyMarker)
  return uploads
}
