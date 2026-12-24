// Direct-to-object-storage uploads with Uppy.
//
// Flow:
//   1. POST /api/uploads authorizes the files (auth, MIME, extension, size,
//      quota) and reserves one media row per file with a randomized key.
//   2. Uppy's AwsS3 plugin uploads straight to Neon Object Storage. Small
//      files use one presigned PUT; larger files use S3 multipart upload with
//      10 MiB chunks and bounded concurrency. Every request is signed by
//      POST /api/uploads/sign, which only ever signs the fixed key of a
//      pending upload owned by the signed-in member.
//   3. After each file finishes, POST /api/uploads/:id/complete asks the
//      server to verify the stored object (HeadObject) and mark it ready.
//   4. If the user cancels or an upload fails, pending uploads are aborted so
//      no parts or objects are left behind.
import Uppy from '@uppy/core'
import AwsS3 from '@uppy/aws-s3'
import { api } from './api'

const DEFAULT_LIMITS = {
  multipartThresholdBytes: 10 * 1024 * 1024,
  multipartChunkBytes: 10 * 1024 * 1024,
  uploadConcurrency: 3,
  maxAttachments: 4,
}

export const UPLOAD_CATEGORY_LABELS = {
  post: 'Post attachment',
  profile: 'Profile photo',
  cover: 'Cover photo',
}

function abortError() {
  const error = new Error('Upload cancelled.')
  error.name = 'AbortError'
  return error
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError())
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

// Signing calls are tiny and idempotent; retry transient failures twice.
async function signWithRetry(payload, signal) {
  let lastError
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal?.aborted) throw abortError()
    try {
      return await api.signUpload(payload)
    } catch (error) {
      lastError = error
      const status = Number(error?.status || 0)
      if (status >= 400 && status < 500) throw error
      if (attempt < 2) await delay(500 * 2 ** attempt, signal)
    }
  }
  throw lastError
}

// Uploads already-validated files and resolves with the ready media
// descriptors in the same order as `files`. Each descriptor has
// `{ id, url, name, mimeType, type, size }`.
export async function uploadFiles(files, { category = 'post', onProgress, signal } = {}) {
  const list = Array.from(files || [])
  if (!list.length) return []

  const config = await api.config().catch(() => null)
  if (config?.mediaStorage === 'unconfigured') {
    throw new Error('File storage is not configured on this server yet.')
  }
  const limits = { ...DEFAULT_LIMITS, ...(config?.media || {}) }

  const authorized = await api.authorizeUploads(
    category,
    list.map((file) => ({
      name: file.name,
      mimeType: file.type,
      size: file.size,
    })),
  )
  const uploads = authorized.uploads || []
  if (uploads.length !== list.length) {
    throw new Error('The server did not authorize every file. Try again.')
  }

  const byUploadId = new Map()
  const completedMedia = new Map()
  const completionPromises = new Map()
  const settledErrors = []
  let currentBytesTotal = 0
  let bytesPerUpload = new Map()
  let finishedBytes = 0

  const reportProgress = () => {
    if (!onProgress) return
    let loaded = finishedBytes
    for (const [id, bytes] of bytesPerUpload) {
      if (!completedMedia.has(id)) loaded += bytes
    }
    const percent = currentBytesTotal > 0 ? Math.min(100, Math.round((loaded / currentBytesTotal) * 100)) : 0
    onProgress({ loaded, total: currentBytesTotal, percent })
  }

  const uppy = new Uppy({
    id: 'uniexpert-upload',
    autoProceed: true,
    allowMultipleUploadBatches: false,
    restrictions: {
      maxNumberOfFiles: limits.maxAttachments,
      allowedFileTypes: [
        'image/jpeg', 'image/png', 'image/webp', 'image/gif',
        'video/mp4', 'video/webm', 'video/quicktime',
      ],
    },
    onBeforeFileAdded: () => true,
  })

  uppy.use(AwsS3, {
    id: 'AwsS3',
    limit: limits.uploadConcurrency,
    shouldUseMultipart: (file) => file.meta.mode === 'multipart',
    getChunkSize: () => limits.multipartChunkBytes,
    generateObjectKey: (file) => file.meta.objectKey,
    signRequest: async (request) => {
      const signed = await signWithRetry(
        {
          method: request.method,
          key: request.key,
          uploadId: request.uploadId,
          partNumber: request.partNumber,
          partNumberMarker: request.partNumberMarker,
          contentType: request.contentType,
        },
        signal,
      )
      // Keep reporting the key the server assigned; the signer never relocates
      // an object, so Uppy's requested key already matches.
      return { url: signed.url, headers: signed.headers, key: request.key }
    },
  })

  uppy.on('upload-progress', (file, progress) => {
    const id = file?.meta?.uploadId
    if (!id) return
    bytesPerUpload.set(id, progress.bytesUploaded || 0)
    reportProgress()
  })

  uppy.on('upload-success', (file) => {
    const id = file?.meta?.uploadId
    if (!id) return
    bytesPerUpload.set(id, file.size || 0)
    const promise = api.completeUpload(id)
      .then((result) => {
        completedMedia.set(id, result.media)
        finishedBytes += file.size || 0
        reportProgress()
      })
      .catch((error) => {
        settledErrors.push(error)
      })
    completionPromises.set(id, promise)
  })

  uppy.on('upload-error', (file, error) => {
    settledErrors.push(error || new Error('Upload failed.'))
  })

  try {
    for (let index = 0; index < list.length; index += 1) {
      const file = list[index]
      const upload = uploads[index]
      byUploadId.set(upload.id, upload)
      bytesPerUpload.set(upload.id, 0)
      currentBytesTotal += file.size || 0
      uppy.addFile({
        name: file.name,
        type: file.type || upload.mimeType,
        data: file,
        meta: {
          uploadId: upload.id,
          objectKey: upload.objectKey,
          mode: upload.mode,
        },
      })
    }
  } catch (error) {
    // Restrictions rejected a file before anything was uploaded. Release the
    // reserved uploads so they do not linger as pending rows.
    await Promise.allSettled(uploads.map((upload) => api.abortUpload(upload.id)))
    uppy.destroy()
    const reason = uppy.getState().info?.find((item) => item.type === 'error')?.message
    throw new Error(reason || error?.message || 'One of those files cannot be uploaded.', { cause: error })
  }
  // In case restriction checks rejected a file before Uppy started.
  const added = uppy.getFiles()
  if (added.length !== list.length) {
    await Promise.allSettled(uploads.map((upload) => api.abortUpload(upload.id)))
    uppy.destroy()
    const reason = uppy.getState().info?.find((item) => item.type === 'error')?.message
    throw new Error(reason || 'One of those files cannot be uploaded.')
  }

  let aborted = false
  const abortPending = async () => {
    if (aborted) return
    aborted = true
    await Promise.allSettled(
      [...byUploadId.keys()]
        .filter((id) => !completedMedia.has(id))
        .map((id) => api.abortUpload(id)),
    )
  }

  const onAbort = () => {
    try {
      uppy.cancelAll()
    } catch {
      // Uppy may already be idle; the abort calls below still run.
    }
    void abortPending()
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    if (signal?.aborted) throw abortError()
    await uppy.upload()
    await Promise.allSettled([...completionPromises.values()])

    if (settledErrors.length > 0) {
      await abortPending()
      throw settledErrors[0]
    }
    const missing = [...byUploadId.keys()].filter((id) => !completedMedia.has(id))
    if (missing.length > 0) {
      await abortPending()
      throw new Error('Some files did not finish uploading. Try again.')
    }
    reportProgress()
    return uploads.map((upload) => completedMedia.get(upload.id))
  } catch (error) {
    await abortPending()
    throw error
  } finally {
    signal?.removeEventListener('abort', onAbort)
    // Uppy's destroy removes listeners and aborts anything still in flight.
    // Defer so completion listeners finish before teardown.
    setTimeout(() => {
      try {
        uppy.destroy()
      } catch {
        // Already destroyed.
      }
    }, 0)
  }
}
