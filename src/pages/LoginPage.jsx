import { useRef, useState } from 'react'
import {
  ArrowRight,
  Backpack,
  Check,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Mail,
  User,
} from 'lucide-react'
import CampusIllustration from '../components/CampusIllustration'
import { api } from '../lib/api'
import './LoginPage.css'

function isDuEmail(value) {
  if (!value.includes('@')) return false
  return value.split('@')[1]?.toLowerCase().trim() === 'du.ac.bd'
}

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

export default function LoginPage({ onAuthenticated }) {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [signedIn, setSignedIn] = useState(false)
  const [error, setError] = useState('')
  const panelRef = useRef(null)

  const isDu = isDuEmail(email)
  const isJoin = mode === 'register'

  function switchMode(next) {
    setMode(next)
    setError('')
    setSignedIn(false)
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy || signedIn) return

    setError('')
    setBusy(true)

    try {
      const data = isJoin
        ? await api.register({
            name: name.trim(),
            email: email.trim(),
            password,
            role: 'student',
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

  // Demo shortcut: fills the seeded University of Dhaka account.
  function handleSso() {
    if (isJoin) switchMode('login')
    setEmail('alex@du.ac.bd')
    setPassword('campus1234')
    setError('')
  }

  // Soft glow that tracks the cursor across the glass card.
  function handlePointerMove(event) {
    const panel = panelRef.current
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    panel.style.setProperty('--mx', `${event.clientX - rect.left}px`)
    panel.style.setProperty('--my', `${event.clientY - rect.top}px`)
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
        >
          <div className="panel-head reveal" style={{ '--i': 4 }}>
            <h1 className="panel-title">
              {isJoin ? 'Join your campus' : 'Welcome back to campus'}
            </h1>
            <p className="panel-sub">
              {isJoin
                ? 'A University of Dhaka email is all you need to join.'
                : 'Sign in with your University of Dhaka email.'}
            </p>
          </div>

          <button
            type="button"
            className="sso reveal"
            style={{ '--i': 5 }}
            onClick={handleSso}
          >
            <span className="gmail-tile">
              <GmailIcon />
            </span>
            <span>Sign in with DU email</span>
            <ArrowRight size={18} className="sso-arrow" />
          </button>

          <div className="divider reveal" style={{ '--i': 6 }}>
            <span>{isJoin ? 'or create with email' : 'or with email'}</span>
          </div>

          <form onSubmit={handleSubmit}>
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
                  Campus Email
                </label>
                {isDu && (
                  <span className="campus-pill">
                    <Backpack size={14} />
                    University of Dhaka
                  </span>
                )}
              </div>
              <div className="input-shell">
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@du.ac.bd"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
                <span className="edu-tag">du.ac.bd</span>
              </div>
            </div>

            <div className="field reveal" style={{ '--i': 8 }}>
              <div className="label-row">
                <label htmlFor="login-password">
                  <KeyRound size={18} />
                  Password
                </label>
                {!isJoin && (
                  <a
                    className="soft-link"
                    href="#forgot"
                    onClick={(event) => event.preventDefault()}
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

            {isJoin && (
              <p className="field-hint join-hint">
                Only University of Dhaka email addresses can join.
              </p>
            )}

            {!isJoin && (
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
                    ? isJoin
                      ? 'Creating Account…'
                      : 'Signing You In…'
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
              {isJoin ? 'Already on campus?' : 'Need an account?'}{' '}
              <button
                type="button"
                className="signup-link"
                onClick={() => switchMode(isJoin ? 'login' : 'register')}
              >
                {isJoin ? 'Sign in instead' : 'Join your campus'}
              </button>
            </p>
            {!isJoin && (
              <p className="demo-hint">
                Demo login:{' '}
                <button type="button" onClick={handleSso}>
                  alex@du.ac.bd
                </button>{' '}
                · campus1234
              </p>
            )}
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
