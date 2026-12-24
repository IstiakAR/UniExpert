// Group feed: list and create posts inside a group. Likes, comments, edits
// and deletes reuse the /api/posts/:id routes, which check group membership
// through loadVisiblePost.
import { query } from '../db.js'
import { cleanPostMedia, persistPostMedia } from '../posts/media.js'
import { listPosts } from '../posts/queries.js'
import { asString, parseId } from '../validation.js'
import { fail, isActiveMember } from './service.js'

export function registerGroupPostRoutes(app, { route, requireAuth, writeLimiter }) {
  app.get('/api/groups/:id/posts', requireAuth, route(async (req, res) => {
    const groupId = parseId(req.params.id)
    if (!groupId) return fail(res, 400, 'That group id is invalid.')
    if (!(await isActiveMember(groupId, req.user.id))) {
      return fail(res, 404, 'That group could not be found.')
    }
    res.json({ posts: await listPosts(req.user.id, { groupId }) })
  }))

  app.post('/api/groups/:id/posts', writeLimiter, requireAuth, route(async (req, res) => {
    const groupId = parseId(req.params.id)
    if (!groupId) return fail(res, 400, 'That group id is invalid.')
    if (!(await isActiveMember(groupId, req.user.id))) {
      return fail(res, 404, 'That group could not be found.')
    }

    const body = asString(req.body?.body).trim()
    const media = cleanPostMedia(req.body?.media || [])
    if (media === null) return fail(res, 400, 'Attach up to four uploaded files. Upload files before posting.')
    if (body.length < 3 && media.length === 0) return fail(res, 400, 'Write a caption or add an attachment.')
    if (body.length > 600) return fail(res, 400, 'Keep posts under 600 characters.')

    const persisted = await persistPostMedia(media, req.user.id)
    if (persisted.error) return fail(res, persisted.status || 400, persisted.error)
    const storedMedia = persisted.media
    await query(
      `INSERT INTO posts (author_id, body, tag, group_id, visibility, media)
       VALUES ($1, $2, NULL, $3, 'group', $4)`,
      [req.user.id, body, groupId, JSON.stringify(storedMedia)],
    )
    res.status(201).json({ posts: await listPosts(req.user.id, { groupId }) })
  }))
}
