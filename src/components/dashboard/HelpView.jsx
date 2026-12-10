import { useEffect, useState } from 'react'
import {
  BadgeCheck,
  CheckCircle2,
  HelpCircle,
  Inbox,
  MessageSquarePlus,
  Send,
  SkipForward,
  Sparkles,
  UserCheck,
} from 'lucide-react'
import { api } from '../../lib/api'
import EmptyState from './EmptyState'
import { DOMAIN_OPTIONS, timeAgo } from './shared'

function StatusPill({ status }) {
  const label =
    status === 'solved'
      ? 'Solved'
      : status === 'answered'
        ? 'Answered'
        : 'Open'
  return <span className={`help-status help-status--${status}`}>{label}</span>
}

export default function HelpView({ term = '' }) {
  const [tab, setTab] = useState('ask')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [domain, setDomain] = useState('academics')
  const [selectedTags, setSelectedTags] = useState(['cse2101'])
  const [availableTags, setAvailableTags] = useState([])
  const [experts, setExperts] = useState([])
  const [targetExpertId, setTargetExpertId] = useState('')
  const [similar, setSimilar] = useState([])
  const [myQuestions, setMyQuestions] = useState([])
  const [inbox, setInbox] = useState({ eligible: false, questions: [] })
  const [answerDrafts, setAnswerDrafts] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let alive = true
    api.searchTags(domain, '')
      .then((res) => {
        if (!alive) return
        const tags = res.tags || []
        setAvailableTags(tags)
        if (tags[0] && selectedTags.length === 0) {
          setSelectedTags([tags[0].slug])
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [domain, selectedTags.length])

  useEffect(() => {
    let alive = true
    api.experts('')
      .then((res) => {
        if (alive) setExperts(res.experts || [])
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (title.trim().length < 3) return undefined
    let alive = true
    const timer = window.setTimeout(() => {
      api.similarHelp(domain, title.trim())
        .then((res) => {
          if (alive) setSimilar(res.questions || [])
        })
        .catch(() => {})
    }, 250)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [domain, title])

  function loadQuestions() {
    api.myHelpQuestions()
      .then((res) => setMyQuestions(res.questions || []))
      .catch(() => {})
    api.helpInbox()
      .then((res) => setInbox({ eligible: Boolean(res.eligible), questions: res.questions || [] }))
      .catch(() => {})
  }

  useEffect(() => {
    loadQuestions()
  }, [])

  function toggleTag(slug) {
    setSelectedTags((prev) => {
      if (prev.includes(slug)) return prev.filter((item) => item !== slug)
      if (prev.length >= 5) return prev
      return [...prev, slug]
    })
  }

  async function handleAsk(event) {
    event.preventDefault()
    if (busy) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await api.askHelp({
        title: title.trim(),
        description: description.trim(),
        domain,
        tags: selectedTags,
        targetExpertId: targetExpertId || null,
      })
      setTitle('')
      setDescription('')
      setTargetExpertId('')
      setNotice('Your question was sent to matching experts!')
      loadQuestions()
      setTab('mine')
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleAnswer(questionId, offerMentorship = false) {
    const body = (answerDrafts[questionId] || '').trim()
    if (body.length < 5) {
      setError('Write at least 5 characters for your answer.')
      return
    }
    setError('')
    try {
      await api.answerHelp(questionId, body, offerMentorship)
      setAnswerDrafts((prev) => ({ ...prev, [questionId]: '' }))
      setNotice(offerMentorship ? 'Answer + mentorship offer sent!' : 'Answer posted!')
      loadQuestions()
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleSkip(questionId) {
    await api.skipHelp(questionId)
    setInbox((prev) => ({
      ...prev,
      questions: prev.questions.filter((q) => q.id !== questionId),
    }))
  }

  async function handleAccept(questionId, answerId) {
    await api.acceptHelpAnswer(questionId, answerId)
    setNotice('Marked as Solved!')
    loadQuestions()
  }

  const needle = term.trim().toLowerCase()
  const visibleMine = myQuestions.filter((q) =>
    !needle || [q.title, q.description, ...(q.tags || [])].some((f) => String(f).toLowerCase().includes(needle))
  )
  const visibleInbox = inbox.questions.filter((q) =>
    !needle || [q.title, q.description, q.author?.name, ...(q.tags || [])].some((f) => String(f).toLowerCase().includes(needle))
  )

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            Help System
          </p>
          <h1>Ask &amp; Help Inbox</h1>
          <p className="page-subtitle">
            Ask a question by domain and tags — verified alumni whose expertise matches receive it directly.
          </p>
        </div>
      </section>

      <div className="mentor-tabs" role="tablist" aria-label="Help sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'ask'}
          className={tab === 'ask' ? 'is-active' : undefined}
          onClick={() => setTab('ask')}
        >
          <MessageSquarePlus size={14} /> Ask
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'mine'}
          className={tab === 'mine' ? 'is-active' : undefined}
          onClick={() => setTab('mine')}
        >
          <HelpCircle size={14} /> My Questions
          <span className="mentor-tab-count">{myQuestions.length}</span>
        </button>
        {/* Only verified alumni, experts and faculty answer questions. */}
        {inbox.eligible && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'inbox'}
            className={tab === 'inbox' ? 'is-active' : undefined}
            onClick={() => setTab('inbox')}
          >
            <Inbox size={14} /> Help Inbox
            <span className="mentor-tab-count">{inbox.questions.length}</span>
          </button>
        )}
      </div>

      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      {tab === 'ask' && (
        <div className="help-ask-layout">
          <form className="rail-card help-ask-form" onSubmit={handleAsk}>
            <div className="rail-card-head">
              <h2>Ask a question</h2>
            </div>

            <label className="help-field">
              <span>Domain</span>
              <select
                className="select"
                value={domain}
                onChange={(e) => {
                  setDomain(e.target.value)
                  setSelectedTags([])
                }}
              >
                {DOMAIN_OPTIONS.map((d) => (
                  <option key={d.id} value={d.id}>{d.label}</option>
                ))}
              </select>
            </label>

            <label className="help-field">
              <span>Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. How to prepare a strong SOP for EU scholarships?"
                maxLength={160}
                required
              />
            </label>

            <label className="help-field">
              <span>Description</span>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Share your background and what specific guidance you need…"
                maxLength={2000}
                required
              />
            </label>

            <div className="help-field">
              <span>Tags (1–5)</span>
              <div className="domain-tag-bar">
                {availableTags.slice(0, 10).map((t) => (
                  <button
                    key={t.slug}
                    type="button"
                    className={`domain-tag-chip${selectedTags.includes(t.slug) ? ' is-active' : ''}`}
                    onClick={() => toggleTag(t.slug)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="help-field">
              <span>Send to</span>
              <select
                className="select"
                value={targetExpertId}
                onChange={(e) => setTargetExpertId(e.target.value)}
              >
                <option value="">All matching verified experts</option>
                {experts.map((exp) => (
                  <option key={exp.id} value={exp.id}>
                    {exp.name} — {exp.headline || exp.campus}
                  </option>
                ))}
              </select>
            </label>

            <button type="submit" className="button button--primary" disabled={busy}>
              <Send size={14} /> {busy ? 'Sending…' : 'Send Question'}
            </button>
          </form>

          {similar.length > 0 && (
            <section className="rail-card help-similar-box">
              <div className="rail-card-head">
                <h2><Sparkles size={15} /> Similar Answered Questions</h2>
              </div>
              <div className="help-similar-list">
                {similar.map((q) => (
                  <div className="help-similar-item" key={q.id}>
                    <div className="help-q-top">
                      <strong>{q.title}</strong>
                      <StatusPill status={q.status} />
                    </div>
                    <p>{q.answers[0]?.body || q.description}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {tab === 'mine' && (
        visibleMine.length === 0 ? (
          <EmptyState
            icon={HelpCircle}
            title="No questions asked yet"
            message="Ask a question in the Ask tab and matching alumni experts will help."
          />
        ) : (
          <div className="help-question-list">
            {visibleMine.map((q) => (
              <article className="rail-card help-question-card" key={q.id}>
                <div className="help-q-top">
                  <div>
                    <h3>{q.title}</h3>
                    <small>{timeAgo(q.createdAt)}</small>
                  </div>
                  <StatusPill status={q.status} />
                </div>
                <p className="help-q-desc">{q.description}</p>
                <div className="post-hashtags">
                  {q.tags.map((slug) => (
                    <span className="post-hashtag-chip" key={slug}>#{slug}</span>
                  ))}
                </div>

                {q.answers.length > 0 && (
                  <div className="help-answers">
                    {q.answers.map((ans) => {
                      const accepted = q.acceptedAnswerId === ans.id
                      return (
                        <div className={`help-answer${accepted ? ' is-accepted' : ''}`} key={ans.id}>
                          <div className="help-answer-head">
                            <strong>
                              {ans.author.name}
                              {ans.author.verified && <BadgeCheck size={13} color="#6d28d9" />}
                            </strong>
                            {ans.isMentorshipOffer && (
                              <span className="help-mentor-tag">
                                <UserCheck size={12} /> Mentorship offered
                              </span>
                            )}
                            {accepted && (
                              <span className="help-accepted-tag">
                                <CheckCircle2 size={12} /> Accepted Answer
                              </span>
                            )}
                          </div>
                          <p>{ans.body}</p>
                          {q.status !== 'solved' && (
                            <button
                              type="button"
                              className="button button--ghost button--sm"
                              onClick={() => handleAccept(q.id, ans.id)}
                            >
                              <CheckCircle2 size={13} /> Accept Answer
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </article>
            ))}
          </div>
        )
      )}

      {tab === 'inbox' && inbox.eligible && (
        visibleInbox.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="Your Help Inbox is clear"
            message="Open questions matching your verified expertise tags will appear here."
          />
        ) : (
          <div className="help-question-list">
            {visibleInbox.map((q) => (
              <article className="rail-card help-question-card" key={q.id}>
                <div className="help-q-top">
                  <div>
                    <h3>{q.title}</h3>
                    <small>Asked by {q.author.name} · {timeAgo(q.createdAt)}</small>
                  </div>
                  <StatusPill status={q.status} />
                </div>
                <p className="help-q-desc">{q.description}</p>
                <div className="post-hashtags">
                  {q.tags.map((slug) => (
                    <span className="post-hashtag-chip" key={slug}>#{slug}</span>
                  ))}
                </div>
                <div className="help-inbox-reply">
                  <textarea
                    rows={2}
                    placeholder="Write a helpful answer…"
                    value={answerDrafts[q.id] || ''}
                    onChange={(e) => setAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  />
                  <div className="help-inbox-actions">
                    <button
                      type="button"
                      className="button button--primary button--sm"
                      onClick={() => handleAnswer(q.id, false)}
                    >
                      <Send size={13} /> Answer
                    </button>
                    <button
                      type="button"
                      className="button button--ghost button--sm"
                      onClick={() => handleAnswer(q.id, true)}
                    >
                      <UserCheck size={13} /> Offer Mentorship
                    </button>
                    <button
                      type="button"
                      className="button button--ghost button--sm"
                      onClick={() => handleSkip(q.id)}
                    >
                      <SkipForward size={13} /> Skip
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      )}
    </div>
  )
}
