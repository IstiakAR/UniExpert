import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  GraduationCap,
  Hash,
  KeyRound,
  Mail,
  User,
} from 'lucide-react'
import CampusIllustration from '../components/CampusIllustration'
import { api } from '../lib/api'
import './LoginPage.css'

// Gmail mark used for the University of Dhaka Google Workspace sign-in.
function GmailIcon({ size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="52 42 88 66"
      aria-hidden="true"
      focusable="false"
    >
      <path fill="#4285f4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6" />
      <path fill="#34a853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15" />
      <path fill="#fbbc04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2" />
      <path fill="#ea4335" d="M72 74V48l24 18 24-18v26L96 92" />
      <path
        fill="#c5221f"
        d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2"
      />
    </svg>
  )
}

const PROOF_AVATARS = [
  { initials: 'AK', background: 'linear-gradient(135deg, #a855f7, #6366f1)' },
  { initials: 'MJ', background: 'linear-gradient(135deg, #f59e0b, #f43f5e)' },
  { initials: 'SR', background: 'linear-gradient(135deg, #14b8a6, #0ea5e9)' },
  { initials: 'TW', background: 'linear-gradient(135deg, #ec4899, #8b5cf6)' },
]

const DEPARTMENTS = ['CSE', 'Pharmacy', 'Law', 'Finance', 'Math']
const SIGNUP_INTERESTS = ['Web Dev', 'AI & ML', 'Research', 'Higher Studies', 'BCS & Banking', 'Design', 'Startups', 'Campus Clubs']
const ALUMNI_EXPERTISE_TAGS = ['job', 'internship', 'ielts', 'gre', 'scholarship', 'webdev', 'research', 'cvreview']
const REGISTRATION_ROLES = [
  { value: 'student', label: 'Student' },
  { value: 'faculty', label: 'Faculty' },
  { value: 'alumni', label: 'Alumni' },
]
const CURRENT_SESSION_YEAR = new Date().getFullYear()
// Newest session first: most people signing up are recent students.
const ACADEMIC_SESSIONS = Array.from(
  { length: CURRENT_SESSION_YEAR - 1921 + 1 },
  (_, index) => {
    const year = CURRENT_SESSION_YEAR - index
    return `${year}-${String((year + 1) % 100).padStart(2, '0')}`
  },
)
function SearchableDropdown({
  id,
  label,
  value,
  options,
  onChange,
  placeholder,
  required = false,
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const containerRef = useRef(null)
  const searchRef = useRef(null)
  const normalizedOptions = options.map((option) =>
    typeof option === 'string'
      ? { value: option, label: option }
      : option,
  )
  const selected = normalizedOptions.find((option) => option.value === value)
  const filteredOptions = normalizedOptions.filter((option) =>
    option.label.toLowerCase().includes(search.trim().toLowerCase()),
  )

  useEffect(() => {
    if (!open) return undefined
    const focusTimer = window.setTimeout(() => searchRef.current?.focus(), 0)
    function closeOutside(event) {
      if (!containerRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('pointerdown', closeOutside)
    }
  }, [open])

  function openMenu() {
    setOpen(true)
    setSearch('')
  }

  function toggle() {
    if (open) setOpen(false)
    else openMenu()
  }

  function choose(option) {
    onChange(option.value)
    setOpen(false)
    setSearch('')
  }

  return (
    <div ref={containerRef}>
      <div style={{ position: 'relative' }}>
        {open ? (
          <div style={{ position: 'relative' }}>
            <input
              id={id}
              ref={searchRef}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setOpen(false)
                if (event.key === 'Enter' && filteredOptions[0]) {
                  event.preventDefault()
                  choose(filteredOptions[0])
                }
              }}
              placeholder={`Search or select ${label.toLowerCase()}…`}
              aria-label={`${label}; type to search options`}
              aria-haspopup="listbox"
              aria-controls={`${id}-options`}
              aria-expanded="true"
              aria-required={required}
              className="join-search"
            />
            <ChevronDown
              size={16}
              aria-hidden="true"
              style={{
                position: 'absolute',
                right: '0.8rem',
                top: '50%',
                color: 'rgba(255, 255, 255, 0.75)',
                pointerEvents: 'none',
                transform: 'translateY(-50%) rotate(180deg)',
              }}
            />
          </div>
        ) : (
          <button
            id={id}
            type="button"
            className="input-shell"
            aria-label={label}
            aria-haspopup="listbox"
            aria-controls={`${id}-options`}
            aria-expanded="false"
            aria-required={required}
            onClick={toggle}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                openMenu()
              }
            }}
            style={{
              width: '100%',
              minHeight: '2.9rem',
              justifyContent: 'space-between',
              padding: '0.7rem 0.95rem',
              font: 'inherit',
              fontSize: '0.9rem',
              fontWeight: 500,
              textAlign: 'left',
              color: selected ? '#fff' : 'rgba(255, 255, 255, 0.68)',
              cursor: 'pointer',
            }}
          >
            <span>{selected?.label || placeholder}</span>
            <ChevronDown size={16} style={{ flex: 'none', color: 'rgba(255, 255, 255, 0.75)' }} />
          </button>
        )}
        {open && (
          <div className="join-menu">
            <div
              id={`${id}-options`}
              role="listbox"
              aria-label={label}
              style={{ maxHeight: '14rem', overflowY: 'auto' }}
            >
              {filteredOptions.length ? filteredOptions.map((option) => {
                const active = option.value === value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    className="join-option"
                    aria-selected={active}
                    onClick={() => choose(option)}
                  >
                    {option.label}
                    {active && <Check size={14} color="#c4b5fd" />}
                  </button>
                )
              }) : (
                <p className="join-empty">
                  No matching options
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default function LoginPage({ onAuthenticated }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState('student')
  const [department, setDepartment] = useState('')
  const [registrationNumber, setRegistrationNumber] = useState('')
  const [studyYear, setStudyYear] = useState('')
  const [selectedInterests, setSelectedInterests] = useState([])
  const [graduationYear, setGraduationYear] = useState('')
  const [currentJob, setCurrentJob] = useState('')
  const [expertiseTags, setExpertiseTags] = useState([])
  const [openToHelp, setOpenToHelp] = useState(true)
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  const [initialAuthError] = useState(() => {
    // Read a message the OAuth callback redirected back with, then drop it
    // from the URL so a refresh does not repeat it.
    const params = new URLSearchParams(window.location.search)
    const message = params.get('authError') || ''
    if (message) {
      params.delete('authError')
      const query = params.toString()
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}`,
      )
    }
    return message
  })
  const [error, setError] = useState(initialAuthError)
  const [googleEnabled, setGoogleEnabled] = useState(false)
  const [otpCode, setOtpCode] = useState('')
  const [otpSent, setOtpSent] = useState(false)
  const [otpVerified, setOtpVerified] = useState(false)
  const [otpBusy, setOtpBusy] = useState(false)
  const [otpCooldown, setOtpCooldown] = useState(0)
  const [infoMessage, setInfoMessage] = useState('')
  const panelRef = useRef(null)

  const isJoin = mode === 'register'
  const isForgot = mode === 'forgot'
  const googleMessage = 'Google sign-in is not available right now. Use your email and password below.'

  // Ask the server whether Google sign-in is configured, and show any error the
  // OAuth callback sent back in the URL.
  useEffect(() => {
    let alive = true
    api.googleConfig()
      .then((data) => {
        if (!alive) return
        setGoogleEnabled(Boolean(data.enabled))
      })
      .catch(() => {})

    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (otpCooldown <= 0) return undefined
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [otpCooldown])

  function switchMode(next) {
    setMode(next)
    setError('')
    setInfoMessage('')
    setSignedIn(false)
    setOtpCode('')
    setOtpSent(false)
    setOtpVerified(false)
    setOtpCooldown(0)
  }

  async function handleSendOtp() {
    const trimmedEmail = email.trim()
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Enter a valid email address first.')
      return
    }
    if (otpBusy || otpCooldown > 0) return
    setError('')
    setInfoMessage('')
    setOtpBusy(true)
    try {
      if (isForgot) {
        await api.forgotPassword(trimmedEmail)
        setInfoMessage('If an account exists, a 6-digit reset code was sent (valid 10 min).')
      } else {
        await api.sendOtp(trimmedEmail)
        setInfoMessage('A 6-digit verification code was sent to your email (valid 10 min).')
      }
      setOtpSent(true)
      setOtpVerified(false)
      setOtpCooldown(60)
    } catch (err) {
      setError(err.message)
    } finally {
      setOtpBusy(false)
    }
  }

  async function handleVerifyOtp() {
    const trimmedEmail = email.trim()
    if (!trimmedEmail || otpCode.trim().length !== 6) {
      setError('Enter the 6-digit verification code sent to your email.')
      return
    }
    if (otpBusy) return
    setError('')
    setInfoMessage('')
    setOtpBusy(true)
    try {
      await api.verifyOtp(trimmedEmail, otpCode.trim())
      setOtpVerified(true)
      setInfoMessage('Email verified! You can now create your account.')
    } catch (err) {
      setError(err.message)
    } finally {
      setOtpBusy(false)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy || signedIn) return

    setError('')
    setInfoMessage('')

    if (isForgot) {
      if (!otpSent) {
        await handleSendOtp()
        return
      }
      if (otpCode.trim().length !== 6) {
        setError('Enter the 6-digit reset code from your email.')
        return
      }
      if (password.length < 8) {
        setError('New password must be at least 8 characters.')
        return
      }
      if (password !== confirmPassword) {
        setError('Your passwords do not match.')
        return
      }
      setBusy(true)
      try {
        await api.resetPassword(email.trim(), otpCode.trim(), password)
        setBusy(false)
        setPassword('')
        setConfirmPassword('')
        switchMode('login')
        setInfoMessage('Password updated! Sign in with your new password.')
      } catch (err) {
        setBusy(false)
        setError(err.message)
      }
      return
    }

    if (isJoin && (!DEPARTMENTS.includes(department) || !ACADEMIC_SESSIONS.includes(studyYear))) {
      setError('Choose a department and session from the lists.')
      return
    }
    if (isJoin && password !== confirmPassword) {
      setError('Your passwords do not match.')
      return
    }
    if (isJoin && !otpVerified && (!otpSent || otpCode.trim().length !== 6)) {
      setError('Please verify your email with the 6-digit OTP code first.')
      return
    }
    setBusy(true)

    try {
      if (isJoin && !otpVerified) {
        await api.verifyOtp(email.trim(), otpCode.trim())
        setOtpVerified(true)
      }
      const data = isJoin
        ? await api.register({
            name: name.trim(),
            email: email.trim(),
            password,
            role,
            department,
            registrationNumber: registrationNumber.trim(),
            studyYear,
            interests: role === 'student' ? selectedInterests : [],
            graduationYear: role === 'alumni' ? graduationYear.trim() : '',
            currentJob: role === 'alumni' ? currentJob.trim() : '',
            expertiseTags: role === 'alumni' ? expertiseTags : [],
            openToHelp: role === 'alumni' ? openToHelp : false,
          })
        : await api.login(email.trim(), password, remember)

      setBusy(false)
      setSignedIn(true)
      window.setTimeout(() => onAuthenticated(data.user), 750)
    } catch (err) {
      setBusy(false)
      setError(err.message)
    }
  }

  // Real Google sign-in: a full-page navigation to the server's OAuth start
  // route, which redirects to Google. Nothing is filled in locally.
  function handleSso() {
    if (busy || signedIn) return
    if (!googleEnabled) {
      setError(googleMessage)
      return
    }
    window.location.assign('/api/auth/google/start')
  }

  // Soft glow that tracks the cursor across the glass card.
  function handlePointerMove(event) {
    const panel = panelRef.current
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    panel.style.setProperty('--mx', `${event.clientX - rect.left}px`)
    panel.style.setProperty('--my', `${event.clientY - rect.top}px`)
    const px = (event.clientX - rect.left) / rect.width - 0.5
    const py = (event.clientY - rect.top) / rect.height - 0.5
    panel.style.setProperty('--ry', `${(px * 6).toFixed(2)}deg`)
    panel.style.setProperty('--rx', `${(-py * 6).toFixed(2)}deg`)
  }

  function handlePointerLeave() {
    const panel = panelRef.current
    if (!panel) return
    panel.style.setProperty('--rx', '0deg')
    panel.style.setProperty('--ry', '0deg')
  }

  return (
    <div className="login-page">
      <span className="glow glow-purple" aria-hidden="true" />
      <span className="glow glow-amber" aria-hidden="true" />
      <span className="glow glow-sky" aria-hidden="true" />

      <header className="topbar">
        <div className="brand reveal" style={{ '--i': 0 }}>
          <span className="brand-mark">
            <GraduationCap size={26} strokeWidth={2.2} />
          </span>
          <span className="brand-name">
            Uni<span className="brand-name-accent">Expert</span>
          </span>
          <span className="brand-badge">Campus</span>
        </div>
      </header>

      <main className="layout">
        <section className="showcase">
          <div className="showcase-art-wrap reveal" style={{ '--i': 1 }}>
            <CampusIllustration />
          </div>

          <p className="showcase-copy reveal" style={{ '--i': 2 }}>
            Campus life, events, internships and jobs — built for University of
            Dhaka students and alumni.
          </p>

          <div className="showcase-proof reveal" style={{ '--i': 3 }}>
            <div className="avatar-stack" aria-hidden="true">
              {PROOF_AVATARS.map((avatar, index) => (
                <span
                  key={avatar.initials}
                  className="avatar"
                  style={{ background: avatar.background, '--i': index }}
                >
                  {avatar.initials}
                </span>
              ))}
              <span className="avatar avatar-more" style={{ '--i': PROOF_AVATARS.length }}>
                DU
              </span>
            </div>
            <p className="proof-text">
              One campus. <strong>Your people.</strong> A feed made for Dhaka
              University.
            </p>
          </div>
        </section>

        <section
          className="panel reveal"
          style={{ '--i': 3 }}
          ref={panelRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
        >
          <div className="panel-head reveal" style={{ '--i': 4 }}>
            <h1 className="panel-title">
              {isForgot ? 'Reset your password' : isJoin ? 'Join your campus' : 'Welcome back to campus'}
            </h1>
            <p className="panel-sub">
              {isForgot
                ? 'Enter your email to receive a 6-digit reset code valid for 10 minutes.'
                : isJoin
                  ? 'Use your university Gmail, or join with an email and password.'
                  : 'Use your institutional Gmail, or sign in with email and password.'}
            </p>
          </div>

          {!isForgot && (
            <>
          <button
            type="button"
            className="sso reveal"
            style={{ '--i': 5 }}
            onClick={handleSso}
            disabled={!googleEnabled || busy || signedIn}
            title={
              googleEnabled
                ? 'Sign in with your university Google account'
                : googleMessage
            }
          >
            <span className="gmail-tile">
              <GmailIcon />
            </span>
            <span>Sign in with institutional Gmail</span>
            <ArrowRight size={18} className="sso-arrow" />
          </button>
          <div className="divider reveal" style={{ '--i': 6 }}>
            <span>{isJoin ? 'or create with email' : 'or with email'}</span>
          </div>
            </>
          )}

          <form onSubmit={handleSubmit}>
            {isJoin && (
              <div className="field reveal" style={{ '--i': 7 }}>
                <div className="label-row">
                  <label htmlFor="join-role">
                    <GraduationCap size={18} />
                    Role
                  </label>
                </div>
                <SearchableDropdown
                  id="join-role"
                  label="Role"
                  value={role}
                  options={REGISTRATION_ROLES}
                  onChange={setRole}
                  placeholder="Choose role"
                  required
                />
              </div>
            )}

            {isJoin && (
              <div className="field reveal" style={{ '--i': 7 }}>
                <div className="label-row">
                  <label htmlFor="join-name">
                    <User size={18} />
                    Full Name
                  </label>
                </div>
                <div className="input-shell">
                  <input
                    id="join-name"
                    type="text"
                    autoComplete="name"
                    placeholder="Alex Rivera"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    required
                  />
                </div>
              </div>
            )}

            <div className="field reveal" style={{ '--i': 7 }}>
              <div className="label-row">
                <label htmlFor="login-email">
                  <Mail size={18} />
                  Email
                </label>
              </div>
              <div className="input-shell">
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value)
                    if (otpVerified || otpSent) {
                      setOtpVerified(false)
                      setOtpSent(false)
                      setOtpCode('')
                    }
                  }}
                  style={{ paddingRight: '0.95rem' }}
                  required
                />
              </div>
            </div>

            {(isJoin || (isForgot && otpSent)) && (
              <div className="field reveal" style={{ '--i': 7 }}>
                <div className="label-row">
                  <label htmlFor="otp-code">
                    <KeyRound size={18} />
                    Email Verification Code (6 digits)
                  </label>
                  <button
                    type="button"
                    className="soft-link"
                    onClick={handleSendOtp}
                    disabled={otpBusy || otpCooldown > 0 || otpVerified}
                    style={{ background: 'none', border: 0, cursor: otpCooldown > 0 || otpVerified ? 'default' : 'pointer', padding: 0 }}
                  >
                    {otpVerified
                      ? '✓ Verified'
                      : otpBusy
                        ? 'Sending…'
                        : otpCooldown > 0
                          ? `Resend in ${otpCooldown}s`
                          : otpSent
                            ? 'Resend code'
                            : 'Send code'}
                  </button>
                </div>
                {otpSent && !otpVerified && (
                  <div className="input-shell" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <input
                      id="otp-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="Enter 6-digit code"
                      value={otpCode}
                      onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                    />
                    {isJoin && (
                      <button
                        type="button"
                        className="soft-link"
                        onClick={handleVerifyOtp}
                        disabled={otpBusy || otpCode.length !== 6}
                        style={{ background: 'none', border: 0, padding: '0 0.75rem', cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        Verify
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {isJoin && (
              <>
                <div className="field reveal" style={{ '--i': 7 }}>
                  <div className="label-row">
                    <label htmlFor="join-department">
                      <GraduationCap size={18} />
                      Department
                    </label>
                  </div>
                  <SearchableDropdown
                    id="join-department"
                    label="Department"
                    value={department}
                    options={DEPARTMENTS}
                    onChange={setDepartment}
                    placeholder="Select department"
                    required
                  />
                </div>
                <div className="field reveal" style={{ '--i': 7 }}>
                  <div className="label-row">
                    <label htmlFor="join-registration-number">
                      <Hash size={18} />
                      Registration Number
                    </label>
                  </div>
                  <div className="input-shell">
                    <input
                      id="join-registration-number"
                      type="text"
                      autoComplete="off"
                      placeholder="Enter your registration number"
                      value={registrationNumber}
                      onChange={(event) => setRegistrationNumber(event.target.value)}
                      maxLength={80}
                      required
                      style={{ paddingRight: '0.95rem' }}
                    />
                  </div>
                </div>
                <div className="field reveal" style={{ '--i': 7 }}>
                  <div className="label-row">
                    <label htmlFor="join-session">
                      <GraduationCap size={18} />
                      Session
                    </label>
                  </div>
                  <SearchableDropdown
                    id="join-session"
                    label="Session"
                    value={studyYear}
                    options={ACADEMIC_SESSIONS}
                    onChange={setStudyYear}
                    placeholder="Select session"
                    required
                  />
                </div>
                {role === 'student' && (
                  <div className="field reveal" style={{ '--i': 7 }}>
                    <div className="label-row">
                      <label>Interests (pick 3+)</label>
                      <span style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.72)' }}>{selectedInterests.length} selected</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                      {SIGNUP_INTERESTS.map((item) => {
                        const active = selectedInterests.includes(item)
                        return (
                          <button
                            key={item}
                            type="button"
                            onClick={() => setSelectedInterests((prev) => active ? prev.filter((x) => x !== item) : [...prev, item])}
                            style={{
                              padding: '0.28rem 0.62rem',
                              borderRadius: '999px',
                              border: active ? '1px solid #c084fc' : '1px solid rgba(255,255,255,0.2)',
                              background: active ? 'rgba(139,92,246,0.45)' : 'rgba(255,255,255,0.06)',
                              color: '#fff',
                              fontSize: '0.74rem',
                              cursor: 'pointer',
                            }}
                          >
                            {item}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
                {role === 'alumni' && (
                  <>
                    <div className="field reveal" style={{ '--i': 7 }}>
                      <div className="label-row"><label htmlFor="join-grad-year">Graduation Year</label></div>
                      <div className="input-shell">
                        <input
                          id="join-grad-year"
                          type="text"
                          placeholder="e.g. 2021"
                          value={graduationYear}
                          onChange={(e) => setGraduationYear(e.target.value)}
                          maxLength={12}
                        />
                      </div>
                    </div>
                    <div className="field reveal" style={{ '--i': 7 }}>
                      <div className="label-row"><label htmlFor="join-job">Current Job / Organization</label></div>
                      <div className="input-shell">
                        <input
                          id="join-job"
                          type="text"
                          placeholder="e.g. Software Engineer at Google"
                          value={currentJob}
                          onChange={(e) => setCurrentJob(e.target.value)}
                          maxLength={120}
                        />
                      </div>
                    </div>
                    <div className="field reveal" style={{ '--i': 7 }}>
                      <div className="label-row"><label>Expertise Tags (verified by admin)</label></div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                        {ALUMNI_EXPERTISE_TAGS.map((slug) => {
                          const active = expertiseTags.includes(slug)
                          return (
                            <button
                              key={slug}
                              type="button"
                              onClick={() => setExpertiseTags((prev) => active ? prev.filter((x) => x !== slug) : [...prev, slug])}
                              style={{
                                padding: '0.26rem 0.58rem',
                                borderRadius: '999px',
                                border: active ? '1px solid #fde047' : '1px solid rgba(255,255,255,0.2)',
                                background: active ? 'rgba(250,204,21,0.25)' : 'rgba(255,255,255,0.06)',
                                color: '#fff',
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                              }}
                            >
                              #{slug}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                    <label className="remember reveal" style={{ '--i': 7 }}>
                      <input type="checkbox" checked={openToHelp} onChange={(e) => setOpenToHelp(e.target.checked)} />
                      <span className="remember-box" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
                      Open to help students
                    </label>
                  </>
                )}
              </>
            )}

            {(!isForgot || otpSent) && (
            <div className="field reveal" style={{ '--i': 8 }}>
              <div className="label-row">
                <label htmlFor="login-password">
                  <KeyRound size={18} />
                  {isForgot ? 'New Password' : 'Password'}
                </label>
                {!isJoin && !isForgot && (
                  <a
                    className="soft-link"
                    href="#forgot"
                    onClick={(event) => {
                      event.preventDefault()
                      switchMode('forgot')
                    }}
                  >
                    Forgot password?
                  </a>
                )}
              </div>
              <div className="input-shell">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isJoin ? 'new-password' : 'current-password'}
                  placeholder={isJoin ? 'At least 8 characters' : 'Enter your password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  minLength={isJoin ? 8 : undefined}
                  required
                />
                <button
                  type="button"
                  className="pw-toggle"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  <span
                    key={showPassword ? 'shown' : 'hidden'}
                    className="pw-icon"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </span>
                </button>
              </div>
            </div>
            )}

            {(isJoin || (isForgot && otpSent)) && (
              <div className="field reveal" style={{ '--i': 8 }}>
                <div className="label-row">
                  <label htmlFor="confirm-password">
                    <KeyRound size={18} />
                    Confirm Password
                  </label>
                </div>
                <div className="input-shell">
                  <input
                    id="confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Re-enter your password"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    minLength={8}
                    required
                  />
                  <button
                    type="button"
                    className="pw-toggle"
                    onClick={() => setShowConfirmPassword((visible) => !visible)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    <span className="pw-icon">
                      {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {isJoin && (
              <p className="field-hint join-hint">
                Any valid email address is accepted.
              </p>
            )}

            {!isJoin && !isForgot && (
              <label className="remember reveal" style={{ '--i': 9 }}>
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                />
                <span className="remember-box" aria-hidden="true">
                  <Check size={14} strokeWidth={3} />
                </span>
                Remember me on this device
              </label>
            )}

            {infoMessage && (
              <p className="notice" role="status">
                {infoMessage}
              </p>
            )}

            {error && (
              <p className="form-error" role="alert" key={error}>
                {error}
              </p>
            )}

            <button
              className={`submit reveal${signedIn ? ' is-done' : ''}`}
              style={{ '--i': 10 }}
              type="submit"
              disabled={busy || signedIn}
              aria-busy={busy}
            >
              <span>
                {signedIn
                  ? isJoin
                    ? 'Welcome Aboard'
                    : 'Signed In'
                  : busy
                    ? isForgot
                      ? 'Updating Password…'
                      : isJoin
                        ? 'Creating Account…'
                        : 'Signing You In…'
                    : isForgot
                      ? otpSent
                        ? 'Reset Password'
                        : 'Send Reset Code'
                      : isJoin
                        ? 'Create Account'
                        : 'Sign In'}
              </span>
              {busy ? (
                <span className="spinner" aria-hidden="true" />
              ) : signedIn ? (
                <Check size={18} className="submit-check" />
              ) : (
                <ArrowRight size={18} className="submit-arrow" />
              )}
            </button>

            {signedIn && (
              <p className="notice" role="status">
                Taking you to your University of Dhaka feed…
              </p>
            )}
          </form>

          <div className="panel-foot reveal" style={{ '--i': 11 }}>
            <p className="signup">
              {isForgot ? 'Remembered your password?' : isJoin ? 'Already on campus?' : 'Need an account?'}{' '}
              <button
                type="button"
                className="signup-link"
                onClick={() => switchMode(isJoin || isForgot ? 'login' : 'register')}
              >
                {isJoin || isForgot ? 'Sign in instead' : 'Join your campus'}
              </button>
            </p>
          </div>
        </section>
      </main>

      <footer className="footer reveal" style={{ '--i': 12 }}>
        <div className="footer-links">
          <span>© 2025 UniExpert</span>
          <span className="footer-sep">•</span>
          <a href="#privacy" onClick={(event) => event.preventDefault()}>
            Privacy
          </a>
          <span className="footer-sep">•</span>
          <a href="#terms" onClick={(event) => event.preventDefault()}>
            Terms
          </a>
        </div>
      </footer>
    </div>
  )
}
