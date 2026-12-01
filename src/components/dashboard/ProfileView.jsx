import { useState } from 'react'
import {
  BriefcaseBusiness,
  GraduationCap,
  MapPin,
  MessageSquare,
  Pencil,
  ThumbsUp,
  X,
} from 'lucide-react'
import Avatar from './Avatar'
import EmptyState from './EmptyState'
import PostCard from './PostCard'
import { sortPosts } from './shared'

function joined(value) {
  if (!value) return '—'
  const date = new Date(value.includes('T') ? value : `${value}Z`)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
      })
}

export default function ProfileView({
  user,
  posts,
  term,
  bookmarkedIds,
  openThreadId,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenThreadChange,
  onSaveProfile,
}) {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [form, setForm] = useState(() => ({
    about: user.about || '',
    department: user.department || '',
    studyYear: user.studyYear || '',
    location: user.location || '',
    interestsText: (user.interests || []).join(', '),
  }))
  const mine = sortPosts(
    posts.filter(
      (post) =>
        post.author?.id === user.id &&
        (!term.trim() ||
          [post.body, post.tag]
            .filter(Boolean)
            .some((field) => field.toLowerCase().includes(term.trim().toLowerCase()))),
    ),
    'new',
  )
  const upvotes = mine.reduce((total, post) => total + (post.likes || 0), 0)
  const replies = mine.reduce(
    (total, post) => total + (post.commentCount || 0),
    0,
  )

  function updateField(event) {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }))
  }

  async function saveProfile(event) {
    event.preventDefault()
    setSaving(true)
    setSaveError('')
    try {
      const interests = [
        ...new Set(
          form.interestsText
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
        ),
      ].slice(0, 12)
      await onSaveProfile({
        about: form.about,
        department: form.department,
        studyYear: form.studyYear,
        location: form.location,
        interests,
      })
      setForm((current) => ({ ...current, interestsText: interests.join(', ') }))
      setEditing(false)
    } catch (error) {
      setSaveError(error.message || 'Could not save your profile.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>My Profile</h1>
          <p className="page-subtitle">
            Your activity in the University of Dhaka community.
          </p>
        </div>
      </section>

      <section className="profile-card">
        <Avatar name={user.name} size="lg" />
        <div className="profile-identity">
          <h2>{user.name}</h2>
          <p>{user.headline || 'University of Dhaka community member'}</p>
          <div className="profile-meta">
            <span>{user.email}</span>
            <span>{user.role === 'student' ? 'Student' : 'Alumni / Faculty'}</span>
            <span>Joined {joined(user.joinedAt)}</span>
          </div>
        </div>
        <button
          type="button"
          className="button button--ghost button--sm profile-edit"
          onClick={() => setEditing((open) => !open)}
        >
          {editing ? <X size={14} /> : <Pencil size={14} />}
          {editing ? 'Cancel' : 'Edit profile'}
        </button>
      </section>

      {editing ? (
        <form className="profile-section profile-edit-form" onSubmit={saveProfile}>
          <div className="profile-section-head">
            <h2>Edit your profile</h2>
            <span>Share what you study and follow.</span>
          </div>
          <label>
            About
            <textarea
              name="about"
              value={form.about}
              onChange={updateField}
              maxLength={500}
              rows={3}
              placeholder="A little about you…"
            />
          </label>
          <div className="profile-form-grid">
            <label>
              Department
              <input name="department" value={form.department} onChange={updateField} maxLength={100} placeholder="e.g. Computer Science" />
            </label>
            <label>
              Study year
              <input name="studyYear" value={form.studyYear} onChange={updateField} maxLength={40} placeholder="e.g. 3rd year" />
            </label>
            <label>
              Location
              <input name="location" value={form.location} onChange={updateField} maxLength={100} placeholder="e.g. Dhaka, Bangladesh" />
            </label>
          </div>
          <label>
            Interests
            <input
              name="interestsText"
              value={form.interestsText}
              onChange={updateField}
              maxLength={500}
              placeholder="Research, Study Group, Design"
            />
            <span className="profile-field-hint">
              Separate subjects with commas. Your home feed will show recent matching posts.
            </span>
          </label>
          {saveError && <p className="inline-error" role="alert">{saveError}</p>}
          <div className="profile-form-actions">
            <button className="button button--primary button--sm" type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>
      ) : (
        <section className="profile-section profile-details">
          <div className="profile-section-head">
            <h2>Details</h2>
          </div>
          {user.about && <p className="profile-about">{user.about}</p>}
          <div className="profile-detail-list">
            <span>
              <GraduationCap size={15} />
              {user.department || 'University of Dhaka'}
              {user.studyYear ? ` · ${user.studyYear}` : ''}
            </span>
            {user.location && (
              <span><MapPin size={15} />{user.location}</span>
            )}
            <span>
              <BriefcaseBusiness size={15} />
              {user.role === 'student' ? 'Student' : 'Alumni / Faculty'}
            </span>
          </div>
          <div className="profile-interests">
            <h3>Interests</h3>
            {user.interests?.length ? (
              <div className="interest-chips">
                {user.interests.map((interest) => (
                  <span className="interest-chip" key={interest}>{interest}</span>
                ))}
              </div>
            ) : (
              <p>Add subjects you follow to personalize your home feed.</p>
            )}
          </div>
        </section>
      )}

      <div className="profile-stats">
        <div>
          <strong>{mine.length}</strong>
          <span>Posts</span>
        </div>
        <div>
          <strong>{upvotes}</strong>
          <span>Upvotes received</span>
        </div>
        <div>
          <strong>{replies}</strong>
          <span>Replies</span>
        </div>
        <div>
          <strong>{bookmarkedIds.length}</strong>
          <span>Bookmarks</span>
        </div>
      </div>

      <div className="feed-toolbar">
        <span className="feed-count">
          Posts
          <strong>{mine.length}</strong>
        </span>
      </div>

      {mine.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title={term.trim() ? 'No matching posts' : 'No posts yet'}
          message={
            term.trim()
              ? `None of your posts match “${term.trim()}”.`
              : 'Posts you share will show up here.'
          }
        />
      ) : (
        <div className="post-list">
          {mine.map((post) => (
            <PostCard
              key={`${post.id}-${openThreadId === post.id ? 'open' : 'closed'}`}
              post={post}
              user={user}
              bookmarked={bookmarkedIds.includes(post.id)}
              autoOpen={openThreadId === post.id}
              onLike={onLike}
              onComment={onComment}
              onBookmark={onBookmark}
              onShare={onShare}
              onOpenTag={onOpenTag}
              onOpenThreadChange={onOpenThreadChange}
            />
          ))}
        </div>
      )}

      <p className="profile-note">
        <ThumbsUp size={13} />
        Your posts appear here and in the campus feed.
      </p>
    </div>
  )
}
