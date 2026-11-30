import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  BookOpen,
  BriefcaseBusiness,
  CalendarDays,
  Clock,
  Flame,
  GraduationCap,
  Home,
  LogOut,
  MessageCircle,
  MessageSquare,
  MessageSquareReply,
  Palette,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import './DashboardPage.css'

const TAGS = [
  'General',
  'Research',
  'Design',
  'Careers',
  'Study Group',
  'Events',
  'Internships',
  'Jobs',
]

const CATEGORIES = [
  { id: 'all', label: 'All posts', tags: null },
  { id: 'campus-life', label: 'Campus Life', tags: ['General', 'Study Group'] },
  { id: 'events', label: 'Events', tags: ['Events'] },
  { id: 'internships', label: 'Internships', tags: ['Internships'] },
  { id: 'jobs', label: 'Jobs', tags: ['Jobs'] },
]

const GROUPS = [
  {
    tag: 'General',
    name: 'Campus Life',
    note: 'Everything happening around Dhaka University.',
    icon: Home,
  },
  {
    tag: 'Study Group',
    name: 'Study Groups',
    note: 'Course notes, revision plans, study partners.',
    icon: BookOpen,
  },
  {
    tag: 'Events',
    name: 'Events & Clubs',
    note: 'Seminars, culture nights, and club meetups.',
    icon: CalendarDays,
  },
  {
    tag: 'Internships',
    name: 'Internships',
    note: 'Summer placements and application tips.',
    icon: BriefcaseBusiness,
  },
  {
    tag: 'Jobs',
    name: 'Jobs',
    note: 'Graduate roles and campus hiring.',
    icon: BriefcaseBusiness,
  },
  {
    tag: 'Careers',
    name: 'Career Prep',
    note: 'Interviews, CVs, and breaking into industry.',
    icon: BriefcaseBusiness,
  },
  {
    tag: 'Research',
    name: 'Research Circle',
    note: 'Papers, supervisors, and thesis life.',
    icon: GraduationCap,
  },
  {
    tag: 'Design',
    name: 'Design House',
    note: 'Portfolios, critiques, and creative work.',
    icon: Palette,
  },
]

const AVATAR_PAIRS = [
  ['#a855f7', '#6366f1'],
  ['#f59e0b', '#f43f5e'],
  ['#14b8a6', '#0ea5e9'],
  ['#ec4899', '#8b5cf6'],
  ['#22c55e', '#0d9488'],
]

function initials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

function avatarStyle(name = '') {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 997
  const [from, to] = AVATAR_PAIRS[hash % AVATAR_PAIRS.length]
  return { background: `linear-gradient(135deg, ${from}, ${to})` }
}

function dateValue(value) {
  if (!value) return Date.now()
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`
  return new Date(iso).getTime()
}

function timeAgo(value) {
  if (!value) return ''
  const minutes = Math.round((Date.now() - dateValue(value)) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

// Blind-style cards lead with a headline; pull the first sentence out of the
// post body so longer thoughts still get a scannable title.
function postParts(body = '') {
  const match = body.match(/^(.{12,120}?[.!?])\s+(\S[\s\S]*)$/)
  if (match) return { title: match[1], body: match[2] }
  return { title: null, body }
}

function hotScore(post) {
  const ageHours = Math.max(0, (Date.now() - dateValue(post.createdAt)) / 3600000)
  return (
    (post.likes || 0) * 4 +
    (post.commentCount || 0) * 3 +
    Math.max(0, 72 - ageHours) / 6
  )
}

function Avatar({ name, size = 'md' }) {
  return (
    <span
      className={`dash-avatar dash-avatar--${size}`}
      style={avatarStyle(name)}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}

function Composer({ user, onCreate }) {
  const [body, setBody] = useState('')
  const [tag, setTag] = useState('General')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    if (busy || body.trim().length < 3) return
    setBusy(true)
    setError('')
    try {
      await onCreate(body.trim(), tag)
      setBody('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="dash-composer" onSubmit={submit}>
      <div className="dash-composer-head">
        <Avatar name={user.name} size="sm" />
        <span>
          Share with <strong>University of Dhaka</strong>
        </span>
      </div>
      <textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Ask a question, share an opportunity, start a study group…"
        maxLength={600}
        rows={3}
      />
      <div className="dash-composer-foot">
        <select
          className="dash-select"
          value={tag}
          onChange={(event) => setTag(event.target.value)}
          aria-label="Post topic"
        >
          {TAGS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <span className="dash-count">{body.length}/600</span>
        <button
          type="submit"
          className="dash-btn dash-btn--sm"
          disabled={busy || body.trim().length < 3}
        >
          <Send size={14} />
          {busy ? 'Posting…' : 'Post'}
        </button>
      </div>
      {error && <p className="dash-inline-error">{error}</p>}
    </form>
  )
}

function CommentThread({ post, user, onComment }) {
  const [comments, setComments] = useState(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef(null)

  useEffect(() => {
    let alive = true
    api
      .comments(post.id)
      .then(({ comments: rows }) => {
        if (alive) setComments(rows)
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
    return () => {
      alive = false
    }
  }, [post.id])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const rows = comments ?? []

  async function submit(event) {
    event.preventDefault()
    if (busy || draft.trim().length < 2) return
    setBusy(true)
    setError('')
    try {
      const next = await onComment(post.id, draft.trim())
      setComments(next)
      setDraft('')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="dash-thread" aria-label="Replies">
      {comments === null && !error && (
        <p className="dash-thread-status">Loading replies…</p>
      )}

      {rows.map((comment) => (
        <article className="dash-comment" key={comment.id}>
          <Avatar name={comment.author.name} size="xs" />
          <div className="dash-comment-body">
            <div className="dash-comment-meta">
              <strong>{comment.author.name}</strong>
              <span>{timeAgo(comment.createdAt)}</span>
            </div>
            <p>{comment.body}</p>
          </div>
        </article>
      ))}

      {comments !== null && rows.length === 0 && (
        <p className="dash-thread-status">
          No replies yet — start the conversation.
        </p>
      )}

      <form className="dash-reply" onSubmit={submit}>
        <Avatar name={user.name} size="xs" />
        <input
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={`Reply as ${user.name.split(' ')[0]}…`}
          maxLength={400}
          aria-label="Write a reply"
        />
        <button
          type="submit"
          className="dash-btn dash-btn--sm"
          disabled={busy || draft.trim().length < 2}
        >
          <Send size={13} />
          {busy ? 'Sending…' : 'Reply'}
        </button>
      </form>
      {error && <p className="dash-inline-error">{error}</p>}
    </section>
  )
}

function PostCard({ post, user, onLike, onComment }) {
  const [threadOpen, setThreadOpen] = useState(false)
  const { title, body } = postParts(post.body)
  const replies = post.commentCount || 0

  return (
    <article className={`dash-post dash-fade${threadOpen ? ' is-open' : ''}`}>
      <header className="dash-post-head">
        <Avatar name={post.author.name} size="sm" />
        <div className="dash-post-id">
          <strong>{post.author.name}</strong>
          <span>
            University of Dhaka · {timeAgo(post.createdAt)}
          </span>
        </div>
        {post.tag && <span className="dash-tag dash-tag--topic">{post.tag}</span>}
      </header>

      <div className="dash-post-copy">
        {title && <h3 className="dash-post-title">{title}</h3>}
        <p className="dash-post-body">{body}</p>
      </div>

      <footer className="dash-post-foot">
        <button
          type="button"
          className={`dash-vote${post.liked ? ' is-liked' : ''}`}
          onClick={() => onLike(post.id)}
          aria-pressed={post.liked}
          aria-label={post.liked ? 'Remove upvote' : 'Upvote'}
        >
          <ArrowUp size={14} strokeWidth={2.6} />
          <span>{post.likes}</span>
        </button>
        <button
          type="button"
          className={`dash-post-action${threadOpen ? ' is-open' : ''}`}
          onClick={() => setThreadOpen((open) => !open)}
          aria-expanded={threadOpen}
        >
          <MessageCircle size={15} />
          {replies} {replies === 1 ? 'reply' : 'replies'}
        </button>
        <button
          type="button"
          className="dash-post-action"
          onClick={() => setThreadOpen(true)}
        >
          <MessageSquareReply size={15} />
          Reply
        </button>
      </footer>

      {threadOpen && (
        <CommentThread post={post} user={user} onComment={onComment} />
      )}
    </article>
  )
}

function HomeFeed({
  user,
  stats,
  posts,
  term,
  category,
  groupTag,
  onCreate,
  onOpenGroup,
  onSelectTag,
  onLike,
  onComment,
}) {
  const [sort, setSort] = useState('hot')

  const hour = new Date().getHours()
  const greeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const firstName = user.name.split(' ')[0]

  const counts = new Map()
  for (const post of posts) {
    const tag = post.tag || 'General'
    counts.set(tag, (counts.get(tag) || 0) + 1)
  }
  const trending = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)

  const activeCategory = CATEGORIES.find((item) => item.id === category)
  const activeGroup = GROUPS.find((group) => group.tag === groupTag)
  const allowedTags = activeGroup
    ? [activeGroup.tag]
    : activeCategory?.tags ?? null

  const needle = term.trim().toLowerCase()
  const visiblePosts = posts
    .filter(
      (post) => !allowedTags || allowedTags.includes(post.tag || 'General'),
    )
    .filter(
      (post) =>
        !needle ||
        [post.body, post.author.name, post.tag]
          .filter(Boolean)
          .some((field) => field.toLowerCase().includes(needle)),
    )
    .sort(
      sort === 'hot'
        ? (a, b) => hotScore(b) - hotScore(a)
        : (a, b) => dateValue(b.createdAt) - dateValue(a.createdAt),
    )

  const feedTitle = activeGroup
    ? activeGroup.name
    : category === 'all'
      ? 'Campus feed'
      : activeCategory.label

  return (
    <div className="dash-home">
      <div className="dash-feed">
        <section className="dash-hero dash-hero--compact">
          <div>
            <p className="dash-eyebrow">
              <Sparkles size={13} />
              University of Dhaka
            </p>
            <h1>
              {greeting}, {firstName}.
            </h1>
            <p className="dash-hero-sub">
              Catch up on campus life, events, internships, and jobs — all from
              your university.
            </p>
          </div>
          <button
            type="button"
            className="dash-btn dash-btn--sm"
            onClick={onOpenGroup}
          >
            Explore groups
            <ArrowRight size={14} />
          </button>
        </section>

        <Composer user={user} onCreate={onCreate} />

        <div className="dash-feed-label">
          <span>
            {feedTitle}
            <strong>{visiblePosts.length}</strong>
          </span>
          <div className="dash-sort" role="group" aria-label="Sort posts">
            <button
              type="button"
              className={sort === 'hot' ? 'is-active' : ''}
              onClick={() => setSort('hot')}
              aria-pressed={sort === 'hot'}
            >
              <Flame size={13} />
              Hot
            </button>
            <button
              type="button"
              className={sort === 'new' ? 'is-active' : ''}
              onClick={() => setSort('new')}
              aria-pressed={sort === 'new'}
            >
              <Clock size={13} />
              New
            </button>
          </div>
        </div>

        {visiblePosts.length === 0 ? (
          <div className="dash-empty dash-empty--boxed">
            <MessageSquare size={22} />
            <p>
              {needle
                ? `Nothing matches “${term.trim()}”.`
                : `No posts here yet — be the first to share something in ${feedTitle}.`}
            </p>
          </div>
        ) : (
          <div className="dash-posts">
            {visiblePosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                user={user}
                onLike={onLike}
                onComment={onComment}
              />
            ))}
          </div>
        )}
      </div>

      <aside className="dash-rail" aria-label="Campus highlights">
        <section className="dash-rail-card">
          <div className="dash-rail-head">
            <TrendingUp size={15} />
            <h3>Trending topics</h3>
          </div>
          {trending.length === 0 ? (
            <p className="dash-rail-note">Topics appear as the feed fills up.</p>
          ) : (
            <ol className="dash-trend-list">
              {trending.map(([tag, total], index) => (
                <li key={tag}>
                  <button
                    type="button"
                    className={groupTag === tag ? 'is-active' : ''}
                    onClick={() => onSelectTag(tag)}
                  >
                    <span className="dash-trend-rank">{index + 1}</span>
                    <span className="dash-trend-body">
                      <strong>{tag}</strong>
                      <span>
                        {total} post{total === 1 ? '' : 's'}
                      </span>
                    </span>
                    <ArrowRight size={13} />
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="dash-rail-card">
          <div className="dash-rail-head">
            <Users size={15} />
            <h3>Campus groups</h3>
            <button
              type="button"
              className="dash-link"
              onClick={onOpenGroup}
            >
              See all
            </button>
          </div>
          <div className="dash-rail-groups">
            {GROUPS.slice(0, 4).map((group) => (
              <button
                type="button"
                className="dash-rail-group"
                key={group.tag}
                onClick={() => onSelectTag(group.tag)}
              >
                <group.icon size={15} />
                <span>{group.name}</span>
                <ArrowRight size={13} />
              </button>
            ))}
          </div>
        </section>

        <section className="dash-rail-card">
          <div className="dash-rail-head">
            <Radio size={15} />
            <h3>Campus pulse</h3>
          </div>
          <dl className="dash-pulse">
            <div>
              <dt>Posts</dt>
              <dd>{stats?.posts ?? '—'}</dd>
            </div>
            <div>
              <dt>Students</dt>
              <dd>{stats?.students ?? '—'}</dd>
            </div>
            <div>
              <dt>Groups</dt>
              <dd>{GROUPS.length}</dd>
            </div>
          </dl>
        </section>

        <p className="dash-rail-foot">
          <ShieldCheck size={13} />
          Only University of Dhaka students and alumni can post here.
        </p>
      </aside>
    </div>
  )
}

function GroupsView({ posts, term, onOpenGroup }) {
  const needle = term.trim().toLowerCase()
  const groups = GROUPS.filter((group) =>
    [group.name, group.note, group.tag]
      .join(' ')
      .toLowerCase()
      .includes(needle),
  )

  return (
    <div className="dash-stack">
      <div className="dash-head">
        <div>
          <h2>Campus groups</h2>
          <p>
            Communities for University of Dhaka students and alumni. Open one
            to see its posts.
          </p>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="dash-empty dash-empty--boxed">
          <Users size={22} />
          <p>No groups match “{term.trim()}”.</p>
        </div>
      ) : (
        <div className="dash-group-grid">
          {groups.map((group) => {
            const Icon = group.icon
            const total = posts.filter(
              (post) => (post.tag || 'General') === group.tag,
            ).length
            return (
              <article className="dash-group-card dash-fade" key={group.tag}>
                <span className="dash-group-icon">
                  <Icon size={18} />
                </span>
                <h3>{group.name}</h3>
                <p>{group.note}</p>
                <div className="dash-group-foot">
                  <span>{total} posts</span>
                  <button
                    type="button"
                    className="dash-link"
                    onClick={() => onOpenGroup(group.tag)}
                  >
                    View posts
                    <ArrowRight size={13} />
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function DashboardPage({ user, onSignOut }) {
  const [tab, setTab] = useState('home')
  const [stats, setStats] = useState(null)
  const [posts, setPosts] = useState([])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [groupTag, setGroupTag] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let alive = true
    Promise.all([api.stats(), api.posts()])
      .then(([statsData, postsData]) => {
        if (!alive) return
        setStats(statsData)
        setPosts(postsData.posts)
        setLoading(false)
      })
      .catch((err) => {
        if (!alive) return
        setError(err.message)
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'groups', label: 'Groups', icon: Users },
  ]

  function openCategory(next) {
    setCategory(next)
    setGroupTag(null)
    setTab('home')
  }

  function openGroup(tag) {
    setGroupTag(tag)
    setCategory('all')
    setTab('home')
  }

  async function handleCreatePost(body, tag) {
    const data = await api.createPost(body, tag)
    setPosts(data.posts)
  }

  async function handleLike(id) {
    try {
      const data = await api.likePost(id)
      setPosts(data.posts)
    } catch (err) {
      setNotice(err.message)
    }
  }

  async function handleComment(id, body) {
    const data = await api.createComment(id, body)
    setPosts((prev) =>
      prev.map((post) =>
        post.id === id ? { ...post, commentCount: data.comments.length } : post,
      ),
    )
    return data.comments
  }

  const searchPlaceholder =
    tab === 'groups'
      ? 'Search campus groups'
      : 'Search posts, groups, events, jobs…'

  return (
    <div className="dash">
      <aside className="dash-side">
        <div className="dash-brand">
          <span className="dash-brand-mark">
            <GraduationCap size={22} strokeWidth={2.3} />
          </span>
          <span className="dash-brand-name">
            Uni<span>Expert</span>
          </span>
        </div>
        <span className="dash-brand-campus">University of Dhaka</span>

        <nav className="dash-nav" aria-label="Dashboard">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`dash-nav-item${tab === item.id ? ' is-active' : ''}`}
              onClick={() => setTab(item.id)}
              aria-current={tab === item.id ? 'page' : undefined}
            >
              <item.icon size={18} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="dash-side-foot">
          <div className="dash-me">
            <Avatar name={user.name} size="sm" />
            <div className="dash-me-text">
              <strong>{user.name}</strong>
              <span>University of Dhaka</span>
            </div>
          </div>
          <button
            type="button"
            className="dash-signout"
            onClick={onSignOut}
            title="Sign out"
          >
            <LogOut size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <main className="dash-main">
        <header className="dash-top">
          <nav className="dash-categories" aria-label="Feed sections">
            {CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={
                  category === item.id && !groupTag ? 'is-active' : undefined
                }
                onClick={() => openCategory(item.id)}
                aria-pressed={category === item.id && !groupTag}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <label className="dash-search">
            <Search size={17} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label="Search"
            />
          </label>

          <span
            className={`dash-verify${
              user.status === 'verified' ? ' is-ok' : ' is-pending'
            }`}
          >
            {user.status === 'verified' ? (
              <BadgeCheck size={15} />
            ) : (
              <Clock size={15} />
            )}
            {user.status === 'verified' ? 'Verified DU account' : 'Pending'}
          </span>
        </header>

        {error && <div className="dash-alert">{error}</div>}

        {loading ? (
          <div className="dash-loading">
            <span className="dash-spinner" />
            Loading your campus…
          </div>
        ) : tab === 'home' ? (
          <HomeFeed
            user={user}
            stats={stats}
            posts={posts}
            term={query}
            category={category}
            groupTag={groupTag}
            onCreate={handleCreatePost}
            onOpenGroup={() => setTab('groups')}
            onSelectTag={openGroup}
            onLike={handleLike}
            onComment={handleComment}
          />
        ) : (
          <GroupsView posts={posts} term={query} onOpenGroup={openGroup} />
        )}
      </main>

      {notice && (
        <div className="dash-toast" role="status">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  )
}
