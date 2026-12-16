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
  X,
} from 'lucide-react'
import { api } from '../../lib/api'
import Avatar from './Avatar'
import EmptyState from './EmptyState'
import PeopleView from './PeopleView'
import { formatMentorshipTimeRange } from './shared'
import BookingForm from '../mentorship/BookingForm'
import SessionsDashboard from '../mentorship/SessionsDashboard'
import { fixedDateLabel, modeLabels, sessionDate, sessionTime, useMentorshipPolling } from '../mentorship/sessionDisplay'
import '../mentorship/mentorship.css'

const TABS = [
  { id: 'mentors', label: 'Find a mentor' },
  { id: 'sessions', label: 'My sessions' },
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
}

const EMPTY_REQUESTS = { incoming: [], outgoing: [] }

function statusLabel(status) {
  return status === 'pending' ? 'Waiting for approval' : 'Accepted'
}

function isOpenRequest(request) {
  return request && ['pending', 'accepted'].includes(request.status) &&
    (!request.session || Date.parse(request.session.startsAt) > Date.now())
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

export default function MentorshipView({ user, term, onMessage, postActions, bookingId, initialTab }) {
  const [tab, setTab] = useState(bookingId ? 'sessions' : initialTab || 'mentors')
  const [mentors, setMentors] = useState([])
  const [requestRefresh, setRequestRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [profileId, setProfileId] = useState(null)
  const [booking, setBooking] = useState(null)
  const [notice, setNotice] = useState('')

  const [busyRequest, setBusyRequest] = useState(null)
  const { data: requestData, error: requestsError } = useMentorshipPolling(api.requests, requestRefresh)
  const requests = requestData ?? EMPTY_REQUESTS

  const isMentor =
    user.role === 'expert' || user.profileData?.mentorship?.enabled === true
  const pendingIncoming = requests.incoming.filter((request) => request.status === 'pending')
  const pendingOutgoing = requests.outgoing.filter((request) => request.status === 'pending')
  const canManageIncoming = isMentor || pendingIncoming.length > 0
  const tabs = canManageIncoming ? TABS : TABS.filter((item) => item.id !== 'incoming')
  // A role can change while the page is open (profile save); fall back safely.
  const activeTab = tabs.some((item) => item.id === tab) ? tab : 'mentors'
  const displayedRequests = activeTab === 'incoming' ? pendingIncoming : pendingOutgoing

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
    api.experts()
      .then((mentorData) => {
        if (alive) setMentors(mentorData.experts || [])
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

  const activeRequestsByMentor = useMemo(() => {
    const map = new Map()
    for (const request of requests.outgoing) {
      if (isOpenRequest(request) && !map.has(request.expert.id)) map.set(request.expert.id, request)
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

  function refreshRequests() {
    setRequestRefresh((current) => current + 1)
  }

  async function respond(request, status) {
    if (busyRequest) return
    setError('')
    setBusyRequest(request.id)
    try {
      const data = await api.respondToRequest(request.id, status, request.session?.bookingId ?? null)
      refreshRequests()
      if (data.request.status === 'accepted') setTab('sessions')
    } catch (err) {
      setError(err.message)
      if (err.status === 409) refreshRequests()
    } finally {
      setBusyRequest(null)
    }
  }

  function openBooking(mentor, request = null, mode = 'request') {
    setBooking({ mentor, request, mode })
    setError('')
    setNotice('')
    window.scrollTo({ top: 0 })
  }

  async function withdraw(request) {
    if (busyRequest || !window.confirm('Withdraw this mentorship request and release its slot?')) return
    setBusyRequest(request.id)
    setError('')
    setNotice('')
    try {
      await api.withdrawRequest(request.id)
      refreshRequests()
      setNotice('Request withdrawn.')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyRequest(null)
    }
  }

  function requestActions(request) {
    if (request?.status !== 'accepted' || !isOpenRequest(request)) return null
    return (
      <>
        <button type="button" className="button button--ghost button--sm" disabled={busyRequest !== null}
          onClick={() => openBooking(request.expert, request, 'change')}>
          {request.session ? 'Change slot' : 'Choose a slot'}
        </button>
        <button type="button" className="button button--ghost button--sm" disabled={busyRequest !== null}
          onClick={() => withdraw(request)}>
          Withdraw request
        </button>
      </>
    )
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
              ? pendingIncoming.length
              : item.id === 'outgoing'
                ? pendingOutgoing.length
                : 0
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activeTab === item.id}
              className={activeTab === item.id ? 'is-active' : undefined}
              onClick={() => {
                setBooking(null)
                setTab(item.id)
                if (!busyRequest) refreshRequests()
              }}
            >
              {item.label}
              {count > 0 && <span className="mentor-tab-count">{count}</span>}
            </button>
          )
        })}
      </div>

      {(error || requestsError) && (
        <p className="inline-error" role="alert">
          {error || requestsError}
        </p>
      )}
      {notice && <p className="session-notice" role="status">{notice}</p>}

      {booking ? (
        <BookingForm
          key={booking.request?.id ?? booking.mentor.id}
          mentor={booking.mentor}
          mentorshipRequest={booking.request}
          mode={booking.mode}
          onClose={() => setBooking(null)}
          onComplete={() => {
            refreshRequests()
            setNotice(booking.mode === 'change' ? 'New slot sent for approval.' : 'Request sent.')
            setBooking(null)
            setTab('outgoing')
          }}
        />
      ) : activeTab === 'sessions' ? (
        <SessionsDashboard user={user} bookingId={bookingId} requestRefresh={requestRefresh} isMentor={isMentor && user.status === 'verified'}
          requestActions={(id) => requestActions(requests.outgoing.find((request) => request.id === id))} />
      ) : (activeTab === 'mentors' && loading) || (!requestData && !requestsError) ? (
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
              const request = activeRequestsByMentor.get(mentor.id)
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
                      {availability.fixedDate && (
                        <span><CalendarDays size={14} /> {fixedDateLabel(availability.fixedDate, availability.days)}</span>
                      )}
                      {availabilityTime && (availability.days?.length > 0 || availability.fixedDate) && (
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
                      {!request ? (
                        <button
                          type="button"
                          className="button button--primary button--sm"
                          onClick={() => openBooking(mentor)}
                        >
                          Request <ArrowRight size={14} />
                        </button>
                      ) : (
                        <span className={`mentor-status ${STATUS_TONE[request.status]}`}>
                          {request.status === 'pending' ? <Clock size={13} /> : <Check size={13} />}
                          {statusLabel(request.status)}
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
          {displayedRequests.length === 0 ? (
            <EmptyState
              icon={activeTab === 'incoming' ? Inbox : Send}
              title="No pending requests"
              message={
                activeTab === 'incoming'
                  ? 'Students who ask for your guidance will show up here.'
                  : 'Approved requests appear in My sessions.'
              }
            />
          ) : (
            displayedRequests.map((request) => {
              const other = activeTab === 'incoming' ? request.student : request.expert
              return (
                <article className="mentor-request" key={request.id}>
                  <PersonRow
                    name={other?.name || 'Member'}
                    campus={other?.campus}
                  />
                  {request.session && (
                    <div className="session-request-slot">
                      <strong>{request.session.title}</strong>
                      <span>{sessionDate(request.session.date)} · {sessionTime(request.session.startsAt, request.session.endsAt)} Dhaka</span>
                      <span>{request.session.modes.map((mode) => modeLabels[mode]).join(' · ')}</span>
                    </div>
                  )}
                  {request.message !== request.session?.title && <p className="mentor-request-message">{request.message}</p>}
                  <div className="mentor-request-foot">
                    <span className={`mentor-status ${STATUS_TONE[request.status]}`}>
                      {statusLabel(request.status)}
                    </span>
                    {activeTab === 'incoming' && (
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
