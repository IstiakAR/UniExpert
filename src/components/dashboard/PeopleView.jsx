import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  BriefcaseBusiness,
  CalendarDays,
  Clock,
  Flag,
  GraduationCap,
  MapPin,
  MessageSquare,
  Search,
} from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import EmptyState from './EmptyState'
import './PeopleView.css'
import PostCard from './PostCard'
import { formatMentorshipTimeRange } from './shared'
import { sessionDate } from '../mentorship/sessionDisplay'

const ROLES = [
  { value: 'student', label: 'Student' },
  { value: 'faculty', label: 'Faculty' },
  { value: 'alumni', label: 'Alumni' },
]

const ROLE_LABELS = {
  student: 'Student',
  faculty: 'Faculty',
  alumni: 'Alumni',
  expert: 'Expert',
}

function profileDetails(person) {
  const data = person.profileData || {}
  return [
    ['Department', person.department || data.facultyDepartment],
    ['University', data.currentUniversity || person.campus],
    ['Degree / program', data.degreeProgram],
    ['Current position', data.currentDesignation || data.designation],
    ['Current workplace', data.currentOrganization],
    ['Industry', data.industry],
    ['Work location', data.workLocation],
    ['Study year / semester', data.currentYearSemester || person.studyYear],
    ['Graduation year', data.graduationYear || data.expectedGraduationYear],
    ['Previous university', data.previousUniversity],
    ['Research areas', data.researchAreas],
  ].filter(([, value]) => typeof value === 'string' && value.trim())
}

function historySections(person) {
  const data = person.profileData || {}
  return [
    {
      title: 'Previous work and experience',
      records: [...(data.previousWork || []), ...(data.experienceHistory || [])],
      fields: ['position', 'organization', 'duration', 'workLocation', 'details'],
    },
    {
      title: 'Previous academic positions',
      records: data.previousPositions || [],
      fields: ['designation', 'institution', 'duration'],
    },
    {
      title: 'Education and degrees',
      records: [...(data.degrees || []), ...(data.educationHistory || [])],
      fields: ['degree', 'institution', 'department', 'graduationYear', 'passingYear', 'thesis', 'result'],
    },
  ].filter((section) => section.records.length)
}

export default function PeopleView({
  user,
  query,
  onMessage,
  bookmarkedIds,
  openThreadId,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenPerson,
  onReport,
  onOpenThreadChange,
  initialPersonId = null,
  profileOnly = false,
  onClose,
}) {
  const [role, setRole] = useState('student')
  const [people, setPeople] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState(initialPersonId)
  const [person, setPerson] = useState(null)
  const [personPosts, setPersonPosts] = useState([])
  const [profileLoading, setProfileLoading] = useState(Boolean(initialPersonId))
  const [profileError, setProfileError] = useState('')

  useEffect(() => {
    if (profileOnly) return undefined
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      setError('')
      api.people(query, role)
        .then((data) => {
          if (active) setPeople(data.people || [])
        })
        .catch((err) => {
          if (active) setError(err.message)
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, 180)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [profileOnly, query, role])

  useEffect(() => {
    if (!selectedId) {
      return undefined
    }

    let active = true
    api.person(selectedId)
      .then((data) => {
        if (active) {
          setPerson(data.person)
          setPersonPosts(data.posts || [])
        }
      })
      .catch((err) => {
        if (active) setProfileError(err.message)
      })
      .finally(() => {
        if (active) setProfileLoading(false)
      })

    return () => {
      active = false
    }
  }, [selectedId])

  const details = person ? profileDetails(person) : []
  const histories = person ? historySections(person) : []

  async function handlePersonLike(postId) {
    const updated = await onLike(postId)
    if (!updated) return
    const changedPost = updated.find((post) => post.id === postId)
    if (changedPost) {
      setPersonPosts((current) =>
        current.map((post) => post.id === postId ? changedPost : post),
      )
      return
    }
    setPersonPosts((current) =>
      current.map((post) => {
        if (post.id !== postId) return post
        const liked = !post.liked
        return { ...post, liked, likes: Math.max(0, (post.likes || 0) + (liked ? 1 : -1)) }
      }),
    )
  }

  async function handlePersonComment(postId, body) {
    const comments = await onComment(postId, body)
    setPersonPosts((current) =>
      current.map((post) =>
        post.id === postId ? { ...post, commentCount: comments.length } : post,
      ),
    )
    return comments
  }

  function openProfile(id) {
    setPerson(null)
    setPersonPosts([])
    setProfileLoading(true)
    setProfileError('')
    setSelectedId(id)
  }

  function closeProfile() {
    setPerson(null)
    setPersonPosts([])
    setProfileLoading(false)
    setProfileError('')
    setSelectedId(null)
  }

  return (
    <div className="content-column people-view">
      {!profileOnly && (
        <section className="page-head">
          <div>
            <p className="page-eyebrow">
              <span className="eyebrow-dot" />
              University of Dhaka
            </p>
            <h1>People</h1>
            <p className="page-subtitle">
              Find students, faculty, and alumni by name, department, university, or work experience.
            </p>
          </div>
        </section>
      )}

      {!profileOnly && (
        <div className="mentor-tabs people-role-tabs" role="tablist" aria-label="People by role">
          {ROLES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={role === option.value}
              className={role === option.value ? 'is-active' : undefined}
              onClick={() => {
                closeProfile()
                setRole(option.value)
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}

      {selectedId ? (
        <section className="people-profile">
          <button
            type="button"
            className="button button--ghost button--sm people-back"
            onClick={profileOnly ? onClose : closeProfile}
          >
            <ArrowLeft size={15} /> {profileOnly ? 'Back' : 'Back to people'}
          </button>

          {profileLoading ? (
            <div className="loading-state"><span className="spinner" /> Loading profile…</div>
          ) : profileError ? (
            <p className="inline-error" role="alert">{profileError}</p>
          ) : person ? (
            <>
              <header className="people-profile-head">
                <Avatar name={person.name} size="lg" />
                <div className="people-profile-identity">
                  <span className="people-role-badge">{ROLE_LABELS[person.role] || person.role}</span>
                  <h2>{person.name}</h2>
                  <p>{person.headline || person.department || person.campus || 'University of Dhaka'}</p>
                </div>
                <button
                  type="button"
                  className="button button--primary people-message"
                  onClick={() => onMessage(person)}
                >
                  <MessageSquare size={15} /> Message
                </button>
                {onReport && person.id !== user?.id && (
                  <button
                    type="button"
                    className="button button--ghost button--sm"
                    onClick={() => onReport('user', person.id)}
                    aria-label={`Report ${person.name}`}
                  >
                    <Flag size={14} /> Report
                  </button>
                )}
              </header>

              {person.about && (
                <section className="people-profile-section">
                  <h3>About</h3>
                  <p>{person.about}</p>
                </section>
              )}

              {details.length > 0 && (
                <section className="people-profile-section">
                  <h3>Profile details</h3>
                  <dl className="people-details">
                    {details.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                    {person.location && (
                      <div>
                        <dt><MapPin size={13} /> Location</dt>
                        <dd>{person.location}</dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}

              {person.profileData?.mentorship?.enabled && (
                <section className="people-profile-section people-mentorship">
                  <h3>Mentorship</h3>
                  <p>{person.name} is available as a mentor.</p>
                  <dl className="people-details">
                    {person.profileData.mentorship.days.length > 0 && (
                      <div>
                        <dt><CalendarDays size={13} /> Weekly availability</dt>
                        <dd>{person.profileData.mentorship.days.join(', ')}</dd>
                      </div>
                    )}
                    {person.profileData.mentorship.fixedDate && (
                      <div>
                        <dt><CalendarDays size={13} /> Fixed date</dt>
                        <dd>{sessionDate(person.profileData.mentorship.fixedDate)}</dd>
                      </div>
                    )}
                    {(person.profileData.mentorship.days.length > 0 || person.profileData.mentorship.fixedDate) && (
                      <div>
                        <dt><Clock size={13} /> Free time</dt>
                        <dd>{formatMentorshipTimeRange(person.profileData.mentorship)}</dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}

              {histories.map((section) => (
                <section className="people-profile-section" key={section.title}>
                  <h3>{section.title}</h3>
                  <div className="people-history-list">
                    {section.records.map((record, index) => {
                      const values = section.fields
                        .map((field) => record[field])
                        .filter((value) => typeof value === 'string' && value.trim())
                      if (!values.length) return null
                      return <p key={`${section.title}-${index}`}>{values.join(' · ')}</p>
                    })}
                  </div>
                </section>
              ))}

              <section className="people-profile-section people-posts">
                <h3>Posts <span>{personPosts.length}</span></h3>
                {personPosts.length === 0 ? (
                  <EmptyState
                    icon={MessageSquare}
                    title="No posts yet"
                    message={`${person.name} has not shared any campus posts yet.`}
                  />
                ) : (
                  <div className="post-list">
                    {personPosts.map((post) => (
                      <PostCard
                        key={`${post.id}-${openThreadId === post.id ? 'open' : 'closed'}`}
                        post={post}
                        user={user}
                        bookmarked={bookmarkedIds.includes(post.id)}
                        autoOpen={openThreadId === post.id}
                        onLike={handlePersonLike}
                        onComment={handlePersonComment}
                        onBookmark={onBookmark}
                        onShare={onShare}
                        onOpenTag={onOpenTag}
                        onReport={onReport}
                        onOpenThreadChange={onOpenThreadChange}
                      />
                    ))}
                  </div>
                )}
              </section>

              {(person.email || person.profileData?.phone) && (
                <section className="people-profile-section">
                  <h3>Contact</h3>
                  <dl className="people-details">
                    {person.email && <div><dt>Email</dt><dd>{person.email}</dd></div>}
                    {person.profileData?.phone && (
                      <div><dt>Phone</dt><dd>{person.profileData.phone}</dd></div>
                    )}
                  </dl>
                </section>
              )}
            </>
          ) : null}
        </section>
      ) : (
        <>
          {error && <p className="inline-error" role="alert">{error}</p>}
          {loading ? (
            <div className="loading-state"><span className="spinner" /> Searching people…</div>
          ) : people.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No people found"
              message={query.trim() ? 'Try another name, department, university, or workplace.' : 'No verified profiles match this role yet.'}
            />
          ) : (
            <>
              <p className="people-result-count" aria-live="polite">
                Showing {people.length} {people.length === 1 ? 'person' : 'people'}
              </p>
              <div className="people-grid">
                {people.map((result) => {
                  const data = result.profileData || {}
                  const workplace = data.currentOrganization || data.currentUniversity
                  return (
                    <button
                      className="people-card"
                      key={result.id}
                      type="button"
                      onClick={() => (onOpenPerson ? onOpenPerson(result.id) : openProfile(result.id))}
                      aria-label={`View ${result.name}'s profile`}
                    >
                      <span className="people-card-head">
                        <Avatar name={result.name} size="md" />
                        <span className="people-card-identity">
                          <strong>{result.name}</strong>
                          <small>{ROLE_LABELS[result.role] || result.role}</small>
                        </span>
                      </span>
                      {result.headline && <span className="people-card-headline">{result.headline}</span>}
                      <span className="people-card-meta">
                        <span><GraduationCap size={14} />{result.department || data.facultyDepartment || 'Department not added'}</span>
                        <span><MapPin size={14} />{data.currentUniversity || result.campus || 'University not added'}</span>
                        {workplace && <span><BriefcaseBusiness size={14} />{workplace}</span>}
                      </span>
                      <span className="people-card-action">View profile <span aria-hidden="true">→</span></span>
                    </button>
                  )
                })}
              </div>
              {people.length === 50 && (
                <p className="people-result-note">
                  Showing the first 50 matches. Add a more specific search term to narrow the results.
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
