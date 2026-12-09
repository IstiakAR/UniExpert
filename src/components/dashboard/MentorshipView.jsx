import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  Inbox,
  Loader2,
  SearchX,
  Send,
  UserRoundCheck,
  X,
} from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import EmptyState from './EmptyState'
import PeopleView from './PeopleView'
import { formatMentorshipTimeRange } from './shared'

const TABS = [
  { id: 'mentors', label: 'Find a mentor' },
  { id: 'incoming', label: 'Incoming' },
  { id: 'outgoing', label: 'My requests' },
]

const MENTOR_SKILL_FIELDS = [
  'technicalSkills',
  'programmingLanguages',
  'toolsTechnologies',
  'softSkills',
  'researchSkills',
  'researchAreas',
]

const STATUS_TONE = {
  pending: 'is-pending',
  accepted: 'is-accepted',
  declined: 'is-declined',
}

function statusLabel(status) {
  if (status === 'accepted') return 'Accepted'
  if (status === 'declined') return 'Declined'
  return 'Waiting'
}

function getMentorPosition(mentor) {
  const profileData = mentor.profileData || {}
  const position = profileData.currentDesignation || profileData.designation || mentor.headline
  const organization = profileData.currentOrganization || profileData.currentUniversity
  const details = [position, organization].filter(Boolean)
  return [...new Set(details)].join(' · ')
}

function getMentorDepartment(mentor) {
  const department = mentor.department || mentor.profileData?.facultyDepartment
  const role = {
    faculty: 'Faculty',
    alumni: 'Alumni',
    expert: 'Expert',
  }[mentor.role] || mentor.role
  const departmentLabel = department
    ? department.toLowerCase().startsWith('department of ')
      ? department
      : `Department of ${department}`
    : 'Department not added'
  return `${role}, ${departmentLabel}`
}

function getMentorSkills(mentor) {
  const profileData = mentor.profileData || {}
  const values = [
    mentor.expertise,
    ...MENTOR_SKILL_FIELDS.map((field) => profileData[field]),
  ]
  const skills = values.flatMap((value) =>
    Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [],
  )
    .map((skill) => typeof skill === 'string' ? skill.trim() : '')
    .filter(Boolean)
  return [...new Map(skills.map((skill) => [skill.toLowerCase(), skill])).values()]
}

function PersonRow({ name, campus, headline }) {
  return (
    <div className="mentor-person">
      <Avatar name={name} size="md" />
      <div className="mentor-person-copy">
        <strong>{name}</strong>
        <span>{headline || campus || 'University of Dhaka'}</span>
      </div>
    </div>
  )
}

export default function MentorshipView({ user, term, onMessage, postActions }) {
  const [tab, setTab] = useState('mentors')
  const [mentors, setMentors] = useState([])
  const [requests, setRequests] = useState({ incoming: [], outgoing: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [profileId, setProfileId] = useState(null)

  // Compose panel state
  const [target, setTarget] = useState(null)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [formError, setFormError] = useState('')
  const [busyRequest, setBusyRequest] = useState(null)

  const isMentor =
    user.role === 'expert' || user.profileData?.mentorship?.enabled === true
  const canManageIncoming = isMentor || requests.incoming.length > 0
  const tabs = canManageIncoming ? TABS : TABS.filter((item) => item.id !== 'incoming')
  // A role can change while the page is open (profile save); fall back safely.
  const activeTab = tabs.some((item) => item.id === tab) ? tab : 'mentors'

  useEffect(() => {
    if (profileId === null) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function closeOnEscape(event) {
      if (event.key === 'Escape') setProfileId(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [profileId])

  useEffect(() => {
    let alive = true
    Promise.all([api.experts(), api.requests()])
      .then(([mentorData, requestData]) => {
        if (!alive) return
        setMentors(mentorData.experts || [])
        setRequests({
          incoming: requestData.incoming || [],
          outgoing: requestData.outgoing || [],
        })
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  // The expert directory only reports pending requests, so merge in the
  // requests we loaded to reflect an accepted or declined one without a reload.
  const statusByExpert = useMemo(() => {
    const map = new Map()
    for (const request of requests.outgoing) {
      map.set(request.expert.id, request.status)
    }
    return map
  }, [requests.outgoing])

  const visibleMentors = useMemo(() => {
    const needle = term.trim().toLowerCase()
    return mentors
      .filter((mentor) => mentor.id !== user.id)
      .filter((mentor) => {
        if (!needle) return true
        const profileData = mentor.profileData || {}
        return [
          mentor.name,
          getMentorPosition(mentor),
          mentor.expertise,
          mentor.campus,
          mentor.department,
          profileData.currentDesignation,
          profileData.designation,
          profileData.currentOrganization,
          profileData.currentUniversity,
          profileData.facultyDepartment,
          ...getMentorSkills(mentor),
        ]
          .filter(Boolean)
          .some((field) => field.toLowerCase().includes(needle))
      })
  }, [mentors, term, user.id])

  function openCompose(mentor) {
    setTarget(mentor)
    setMessage('')
    setFormError('')
  }

  async function sendRequest(event) {
    event.preventDefault()
    if (!target || sending) return
    setFormError('')
    if (message.trim().length < 10) {
      setFormError('Add a sentence about what you need help with.')
      return
    }
    setSending(true)
    try {
      const data = await api.createRequest(target.id, message.trim())
      setRequests((current) => ({
        ...current,
        outgoing: [data.request, ...current.outgoing],
      }))
      setTarget(null)
      setMessage('')
      setTab('outgoing')
    } catch (err) {
      setFormError(err.message)
    } finally {
      setSending(false)
    }
  }

  async function respond(request, status) {
    if (busyRequest) return
    setBusyRequest(request.id)
    try {
      const data = await api.respondToRequest(request.id, status)
      setRequests((current) => ({
        ...current,
        incoming: current.incoming.map((item) =>
          item.id === request.id ? data.request : item,
        ),
      }))
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyRequest(null)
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
          <h1>Mentorship</h1>
          <p className="page-subtitle">
            {isMentor
              ? 'Answer requests from students and guide the next batch.'
              : 'Reach out to verified DU alumni, faculty and experts for guidance.'}
          </p>
        </div>
      </section>

      <div className="mentor-tabs" role="tablist" aria-label="Mentorship sections">
        {tabs.map((item) => {
          const count =
            item.id === 'incoming'
              ? requests.incoming.filter((request) => request.status === 'pending').length
              : item.id === 'outgoing'
                ? requests.outgoing.length
                : 0
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              className={activeTab === item.id ? 'is-active' : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
              {count > 0 && <span className="mentor-tab-count">{count}</span>}
            </button>
          )
        })}
      </div>

      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}

      {target && (
        <div className="mentor-compose" role="dialog" aria-label={`Request mentorship from ${target.name}`}>
          <form onSubmit={sendRequest}>
            <div className="mentor-compose-head">
              <span className="mentor-compose-icon">
                <UserRoundCheck size={16} />
              </span>
              <div>
                <strong>Request mentorship</strong>
                <span>{target.name}</span>
              </div>
              <button
                type="button"
                className="mentor-compose-close"
                aria-label="Cancel request"
                onClick={() => setTarget(null)}
              >
                <X size={16} />
              </button>
            </div>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={500}
              rows={4}
              placeholder="What would you like help with? A specific course, a career question, a project review…"
              aria-label="Message"
            />
            <div className="mentor-compose-foot">
              <span className="mentor-compose-count">{message.length}/500</span>
              {formError && (
                <span className="inline-error" role="alert">
                  {formError}
                </span>
              )}
              <button
                type="submit"
                className="button button--primary button--sm"
                disabled={sending}
              >
                {sending ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
                Send request
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <div className="loading-state">
          <span className="spinner" />
          Loading mentorship…
        </div>
      ) : activeTab === 'mentors' ? (
        visibleMentors.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No mentors found"
            message={
              term.trim()
                ? `Nothing matches “${term.trim()}”.`
                : 'Verified experts and available alumni or faculty mentors will appear here.'
            }
          />
        ) : (
          <div className="mentor-grid">
            {visibleMentors.map((mentor) => {
              const status =
                statusByExpert.get(mentor.id) ?? mentor.openRequest?.status
              const canRequest = !status || status === 'declined'
              const availability = mentor.profileData?.mentorship
              const availabilityTime = formatMentorshipTimeRange(availability)
              const skills = getMentorSkills(mentor)
              return (
                <article className="mentor-card" key={mentor.id}>
                  <div className="mentor-card-top">
                    <Avatar name={mentor.name} size="lg" />
                    <div>
                      <h2>{mentor.name}</h2>
                      <p>{getMentorDepartment(mentor)}</p>
                    </div>
                  </div>
                  {getMentorPosition(mentor) && (
                    <p className="mentor-card-position">{getMentorPosition(mentor)}</p>
                  )}
                  {skills.length > 0 && (
                    <div className="mentor-skill-tags" aria-label="Skills">
                      {skills.slice(0, 4).map((skill) => (
                        <span className="mentor-skill-tag" key={skill}>{skill}</span>
                      ))}
                      {skills.length > 4 && (
                        <span className="mentor-skill-tag mentor-skill-tag--more">
                          +{skills.length - 4}
                        </span>
                      )}
                    </div>
                  )}
                  {availability?.enabled && (
                    <div className="mentor-availability">
                      {Array.isArray(availability.days) && availability.days.length > 0 && (
                        <span><CalendarDays size={14} /> {availability.days.join(', ')}</span>
                      )}
                      {availabilityTime && (
                        <span><Clock size={14} /> {availabilityTime}</span>
                      )}
                    </div>
                  )}
                  <div className="mentor-card-foot">
                    <span className="mentor-campus">
                      {mentor.campus || 'University of Dhaka'}
                    </span>
                    <div className="mentor-card-actions">
                      <button
                        type="button"
                        className="button button--ghost button--sm"
                        onClick={() => setProfileId(mentor.id)}
                      >
                        View profile
                      </button>
                      {canRequest ? (
                        <button
                          type="button"
                          className="button button--primary button--sm"
                          onClick={() => openCompose(mentor)}
                        >
                          Request <ArrowRight size={14} />
                        </button>
                      ) : (
                        <span className={`mentor-status ${STATUS_TONE[status]}`}>
                          {status === 'pending' ? (
                            <>
                              <Clock size={13} /> Request sent
                            </>
                          ) : (
                            <>
                              <Check size={13} /> Accepted
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )
      ) : (
        <div className="mentor-request-list">
          {(activeTab === 'incoming' ? requests.incoming : requests.outgoing).length === 0 ? (
            <EmptyState
              icon={activeTab === 'incoming' ? Inbox : Send}
              title={activeTab === 'incoming' ? 'No incoming requests' : 'No requests yet'}
              message={
                activeTab === 'incoming'
                  ? 'Students who ask for your guidance will show up here.'
                  : 'Find a mentor and send your first request.'
              }
            />
          ) : (
            (activeTab === 'incoming' ? requests.incoming : requests.outgoing).map((request) => {
              const other = activeTab === 'incoming' ? request.student : request.expert
              return (
                <article className="mentor-request" key={request.id}>
                  <PersonRow
                    name={other?.name || 'Member'}
                    campus={other?.campus}
                  />
                  <p className="mentor-request-message">{request.message}</p>
                  <div className="mentor-request-foot">
                    <span className={`mentor-status ${STATUS_TONE[request.status]}`}>
                      {statusLabel(request.status)}
                    </span>
                    {activeTab === 'incoming' && request.status === 'pending' ? (
                      <span className="mentor-request-actions">
                        <button
                          type="button"
                          className="button button--ghost button--sm"
                          disabled={busyRequest === request.id}
                          onClick={() => respond(request, 'declined')}
                        >
                          <X size={14} /> Decline
                        </button>
                        <button
                          type="button"
                          className="button button--primary button--sm"
                          disabled={busyRequest === request.id}
                          onClick={() => respond(request, 'accepted')}
                        >
                          {busyRequest === request.id ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <Check size={14} />
                          )}
                          Accept
                        </button>
                      </span>
                    ) : (
                      <span className="mentor-request-with">
                        {activeTab === 'incoming' ? 'From' : 'To'} {other?.name || 'Member'}
                      </span>
                    )}
                  </div>
                </article>
              )
            })
          )}
        </div>
      )}

      {profileId !== null && (
        <div
          className="mentor-profile-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setProfileId(null)
          }}
        >
          <section className="mentor-profile-dialog" role="dialog" aria-modal="true" aria-label="Mentor profile">
            <header className="mentor-profile-dialog-head">
              <strong>Mentor profile</strong>
              <button
                type="button"
                className="mentor-profile-close"
                aria-label="Close mentor profile"
                onClick={() => setProfileId(null)}
              >
                <X size={18} />
              </button>
            </header>
            <PeopleView
              {...postActions}
              key={profileId}
              user={user}
              query={term}
              onMessage={onMessage}
              initialPersonId={profileId}
              profileOnly
              onClose={() => setProfileId(null)}
            />
          </section>
        </div>
      )}
    </div>
  )
}
