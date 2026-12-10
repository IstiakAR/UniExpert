import { useEffect, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { api } from '../../lib/api'
import { promptReport } from '../../lib/report'
import Composer from '../dashboard/Composer'
import EmptyState from '../dashboard/EmptyState'
import PostCard from '../dashboard/PostCard'

// The group's own feed. Likes and comments go through the regular post
// routes; the server only allows them for members of this group.
export default function GroupPostsTab({ group, user }) {
  const [posts, setPosts] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let alive = true
    api.groupPosts(group.id)
      .then((res) => {
        if (!alive) return
        setPosts(res.posts)
        // Arrived from a link to one of this group's posts (#group-<id>-post-<id>).
        const match = /^#group-\d+-post-(\d+)$/.exec(window.location.hash)
        if (match && res.posts.some((p) => p.id === Number(match[1]))) {
          window.setTimeout(() => {
            document.getElementById(`post-${match[1]}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }, 80)
        }
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
    return () => {
      alive = false
    }
  }, [group.id])

  async function create(body, _tag, media) {
    const res = await api.createGroupPost(group.id, body, media)
    setPosts(res.posts)
  }

  async function like(id) {
    try {
      const res = await api.likePost(id)
      setPosts(res.posts)
    } catch (err) {
      setError(err.message)
    }
  }

  async function comment(id, body) {
    const res = await api.createComment(id, body)
    setPosts((current) =>
      current.map((post) => (post.id === id ? { ...post, commentCount: res.comments.length } : post)),
    )
    return res.comments
  }

  async function report(targetType, targetId) {
    const message = await promptReport(targetType, targetId)
    if (message) setNotice(message)
  }

  return (
    <div className="group-tab">
      <Composer user={user} onCreate={create} simple audience={group.name} />
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="thread-status" role="status">{notice}</p>}
      {posts === null ? (
        <div className="loading-state">Loading posts…</div>
      ) : posts.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No posts yet"
          message="Start the conversation. Only members of this group can see what is shared here."
        />
      ) : (
        <div className="post-list">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              user={user}
              onLike={like}
              onComment={comment}
              onReport={report}
              onOpenTag={() => {}}
            />
          ))}
        </div>
      )}
    </div>
  )
}
