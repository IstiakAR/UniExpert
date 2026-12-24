// Upload + media delivery routes. Kept separate from app.js so the upload
// lifecycle lives next to its service module.
import {
  abortUpload,
  authorizeUploads,
  completeUpload,
  resolveMediaDelivery,
  signUploadRequest,
} from './service.js'

function fail(res, status, message) {
  return res.status(status).json({ error: message })
}

export function registerMediaRoutes(app, { route, requireAuth, uploadLimiter }) {
  // Step 1: authenticate, validate metadata, reserve media rows + presign.
  app.post('/api/uploads', uploadLimiter, requireAuth, route(async (req, res) => {
    const result = await authorizeUploads(req.user, req.body || {})
    res.status(201).json(result)
  }))

  // Step 2: Uppy's signRequest target for single PUT and every multipart call.
  app.post('/api/uploads/sign', uploadLimiter, requireAuth, route(async (req, res) => {
    res.json(await signUploadRequest(req.user, req.body || {}))
  }))

  // Step 3: verify the stored object and mark the media row ready.
  app.post('/api/uploads/:id/complete', uploadLimiter, requireAuth, route(async (req, res) => {
    res.json(await completeUpload(req.user, req.params.id))
  }))

  app.post('/api/uploads/:id/abort', uploadLimiter, requireAuth, route(async (req, res) => {
    res.json(await abortUpload(req.user, req.params.id))
  }))
  app.delete('/api/uploads/:id', uploadLimiter, requireAuth, route(async (req, res) => {
    res.json(await abortUpload(req.user, req.params.id))
  }))

  // Media delivery: authorize against the media row + post/group, then either
  // stream a legacy BYTEA row or redirect to object storage.
  const serveMedia = route(async (req, res) => {
    const result = await resolveMediaDelivery(req.params.id, req.user || null)
    if (result.status === 401) {
      res.setHeader('Cache-Control', 'no-store')
      return fail(res, 401, 'Please sign in to view this file.')
    }
    if (result.status === 404) {
      res.setHeader('Cache-Control', 'no-store')
      return fail(res, 404, 'That attachment could not be found.')
    }
    if (result.status === 503) {
      res.setHeader('Cache-Control', 'no-store')
      return fail(res, 503, 'File storage is not available right now.')
    }

    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Disposition', 'inline')

    if (result.bytes) {
      res.setHeader('Content-Type', result.bytes.mimeType)
      res.setHeader('Content-Length', String(result.bytes.byteSize))
      res.setHeader('Cache-Control', result.cacheControl)
      return res.end(result.bytes.data)
    }

    // Redirect responses are cached for less time than the signed URL lives.
    res.setHeader('Cache-Control', result.cacheControl)
    res.setHeader('Referrer-Policy', 'no-referrer')
    return res.redirect(302, result.location)
  })

  app.get('/api/media/:id', serveMedia)
  app.get('/media/:id', serveMedia)
}
