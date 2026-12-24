// Read-side queries for posts and comments, shared by the campus feed
// (server/app.js) and group feeds (server/groups/posts.js).
import { query } from '../db.js'

function shapePost(row) {
  return {
    id: row.id,
    body: row.body,
    tag: row.tag,
    domain: row.domain || null,
    groupId: row.group_id ?? null,
    tags: Array.isArray(row.post_tags) ? row.post_tags : [],
    media: Array.isArray(row.media) ? row.media : [],
    createdAt: row.created_at,
    likes: row.like_count,
    liked: Boolean(row.liked),
    commentCount: row.comment_count,
    author: {
      id: row.author_id,
      name: row.author_name,
      role: row.author_role,
      campus: row.author_campus,
      profilePhoto: row.author_profile_photo,
    },
  }
}

// Without `groupId` this is the campus feed, which never includes group
// posts. With it, only that group's posts are returned; callers must check
// membership first.
// With `postId`, only that post is returned, campus or group alike; callers
// must check visibility first (see loadVisiblePost).
export async function listPosts(viewerId, { groupId = null, authorId = null, postId = null, limit = 50, offset = 0 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50))
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0)
  const params = [viewerId ?? -1]
  const filters = ['posts.deleted_at IS NULL']
  if (postId) {
    params.push(postId)
    filters.push(`posts.id = $${params.length}`)
  } else if (groupId) {
    params.push(groupId)
    filters.push(`posts.group_id = $${params.length}`)
  } else {
    filters.push('posts.group_id IS NULL')
  }
  if (authorId) {
    params.push(authorId)
    filters.push(`posts.author_id = $${params.length}`)
  }
  const { rows } = await query(
    `SELECT posts.*, users.name AS author_name, users.role AS author_role,
            users.campus AS author_campus,
            CASE
              WHEN users.profile_photo_id IS NOT NULL
                THEN '/api/media/' || users.profile_photo_id::text
              WHEN users.profile_data->>'profilePhoto' NOT LIKE 'data:%'
                THEN users.profile_data->>'profilePhoto'
            END AS author_profile_photo,
            (SELECT COUNT(*)::int FROM post_comments
              WHERE post_id = posts.id AND deleted_at IS NULL) AS comment_count,
            COALESCE(
              (SELECT ARRAY_AGG(t.slug ORDER BY t.slug)
               FROM post_tags pt
               JOIN tags t ON t.id = pt.tag_id
               WHERE pt.post_id = posts.id
                 AND (t.status = 'approved' OR t.created_by = $1)),
              ARRAY[]::text[]
            ) AS post_tags,
            EXISTS(
              SELECT 1 FROM post_reactions
              WHERE post_id = posts.id AND user_id = $1
            ) AS liked
     FROM posts
     JOIN users ON users.id = posts.author_id
     WHERE ${filters.join(' AND ')}
     ORDER BY posts.id DESC
     LIMIT ${safeLimit} OFFSET ${safeOffset}`,
    params,
  )
  return rows.map(shapePost)
}

export function listPostsByAuthor(authorId, viewerId) {
  return listPosts(viewerId, { authorId })
}

export async function listComments(postId) {
  const { rows } = await query(
    `SELECT post_comments.*, users.name AS author_name,
            users.role AS author_role, users.campus AS author_campus,
            CASE
              WHEN users.profile_photo_id IS NOT NULL
                THEN '/api/media/' || users.profile_photo_id::text
              WHEN users.profile_data->>'profilePhoto' NOT LIKE 'data:%'
                THEN users.profile_data->>'profilePhoto'
            END AS author_profile_photo
     FROM post_comments
     JOIN users ON users.id = post_comments.author_id
     WHERE post_comments.post_id = $1 AND post_comments.deleted_at IS NULL
     ORDER BY post_comments.id ASC`,
    [postId],
  )

  return rows.map((row) => ({
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    author: {
      id: row.author_id,
      name: row.author_name,
      role: row.author_role,
      campus: row.author_campus,
      profilePhoto: row.author_profile_photo,
    },
  }))
}

// A live post the viewer may see: every campus post, and a group post only
// for active members of its group. Returns null otherwise, so callers answer
// 404 and never reveal that a private post exists.
export async function loadVisiblePost(postId, viewerId) {
  const { rows } = await query(
    `SELECT p.id, p.author_id, p.media, p.group_id,
            (p.group_id IS NULL OR EXISTS (
              SELECT 1 FROM group_members gm
              WHERE gm.group_id = p.group_id AND gm.user_id = $2 AND gm.status = 'active'
            )) AS visible
     FROM posts p
     WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [postId, viewerId ?? -1],
  )
  const row = rows[0]
  return row && row.visible ? row : null
}

// One post in feed shape, or null when it is gone or the viewer may not see it.
export async function getVisiblePost(postId, viewerId) {
  if (!(await loadVisiblePost(postId, viewerId))) return null
  const [post] = await listPosts(viewerId, { postId, limit: 1 })
  return post || null
}

// After a change to a post, send back the list it belongs to.
export function listPostsFor(post, viewerId) {
  return listPosts(viewerId, { groupId: post.group_id })
}
