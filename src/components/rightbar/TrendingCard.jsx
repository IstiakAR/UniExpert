import { ArrowUp, MessageCircle, TrendingUp } from 'lucide-react'
import { CATEGORIES, postParts, trendingScore } from '../dashboard/shared'
import RailCard from './RailCard'

// Most-discussed campus posts; inside a category, only that category's.
export default function TrendingCard({ posts, category, onOpenPost }) {
  const active = CATEGORIES.find((c) => c.id === category && c.id !== 'all')
  const pool = active ? posts.filter((p) => p.domain === active.id) : posts
  const top = [...pool]
    .filter((p) => trendingScore(p) > 0)
    .sort((a, b) => trendingScore(b) - trendingScore(a))
    .slice(0, 5)

  return (
    <RailCard icon={TrendingUp} title={active ? `Trending in ${active.label}` : 'Trending on DU'}>
      {top.length === 0 ? (
        <p className="rail-empty">Posts with upvotes and replies show up here.</p>
      ) : (
        <ol className="trend-list">
          {top.map((post, index) => {
            const { title } = postParts(post.body)
            return (
              <li key={post.id}>
                <button type="button" className="trend-item" onClick={() => onOpenPost(post)}>
                  <span className="trend-rank">{index + 1}</span>
                  <span className="trend-body">
                    <span className="trend-title">{title || post.body}</span>
                    <span className="trend-meta">
                      <span><ArrowUp size={12} /> {post.likes || 0}</span>
                      <span><MessageCircle size={12} /> {post.commentCount || 0}</span>
                      <span>{post.author?.name}</span>
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      )}
    </RailCard>
  )
}
