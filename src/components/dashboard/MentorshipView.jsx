import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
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

const TABS = [
  { id: 'mentors', label: 'Find a mentor' },
  { id: 'incoming', label: 'Incoming' },
  { id: 'outgoing', label: 'My requests' },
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

export default function MentorshipView({ user, term }) {
  const [tab, setTab] = useState('mentors')
  const [mentors, setMentors] = useState([])
  const [requests, setRequests] = useState({ incoming: [], outgoing: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Compose panel state
  const [target, setTarget] = useState(null)
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [formError, setFormError] = useState('')
  const [busyRequest, setBusyRequest] = useState(null)

  const isMentor = user.role === 'expert'
  // Only verified mentors receive requests, so students never see that tab.
  const tabs = isMentor ? TABS : TABS.filter((item) => item.id !== 'incoming')
  // A role can change while the page is open (profile save); fall back safely.
  const activeTab = tabs.some((item) => item.id === tab) ? tab : 'mentors'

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
        return [mentor.name, mentor.headline, mentor.expertise, mentor.campus]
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
                : 'Verified mentors will appear here once an admin approves them.'
            }
          />
        ) : (
          <div className="mentor-grid">
            {visibleMentors.map((mentor) => {
              const status =
                statusByExpert.get(mentor.id) ?? mentor.openRequest?.status
              const canRequest = !status || status === 'declined'
              return (
                <article className="mentor-card" key={mentor.id}>
                  <div className="mentor-card-top">
                    <Avatar name={mentor.name} size="lg" />
                    <div>
                      <h2>{mentor.name}</h2>
                      <p>{mentor.headline || 'Mentor'}</p>
                    </div>
                  </div>
                  {mentor.expertise && (
                    <p className="mentor-expertise">{mentor.expertise}</p>
                  )}
                  <div className="mentor-card-foot">
                    <span className="mentor-campus">
                      {mentor.campus || 'University of Dhaka'}
                    </span>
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

    </div>
  )
}
