import { useEffect, useState } from 'react'
import { GraduationCap } from 'lucide-react'
import LoginPage from './pages/LoginPage'
import DashboardPage from './pages/DashboardPage'
import { api } from './lib/api'

function BootScreen() {
  return (
    <div className="boot">
      <span className="boot-mark">
        <GraduationCap size={30} strokeWidth={2.2} />
      </span>
      <span className="boot-spinner" aria-label="Checking your session" />
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(null)
  const [booting, setBooting] = useState(true)

  // Reuses the httpOnly session cookie so a refresh keeps you signed in.
  useEffect(() => {
    let alive = true
    api
      .me()
      .then(({ user: me }) => {
        if (alive) setUser(me)
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setBooting(false)
      })
    return () => {
      alive = false
    }
  }, [])

  // After Google sign-in, other members may want to link their college account
  // too. That button lives on the profile, so give the dashboard a chance to
  // open straight to the profile tab.
  const [flash, setFlash] = useState(() => {
    const params = new URLSearchParams(window.location.search)
    const message = params.get('googleLinked')
      ? 'Google linked. You can sign in with institutional Gmail from now on.'
      : params.get('signedIn')
        ? 'Signed in with Google.'
        : ''
    if (message) {
      params.delete('googleLinked')
      params.delete('signedIn')
      const query = params.toString()
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}`,
      )
    }
    return message
  })

  async function handleSignOut() {
    try {
      await api.logout()
    } finally {
      setUser(null)
    }
  }

  if (booting) return <BootScreen />
  if (!user) return <LoginPage onAuthenticated={setUser} />

  return (
    <DashboardPage
      key={user.id}
      user={user}
      onSignOut={handleSignOut}
      flash={flash}
      onFlashHandled={() => setFlash('')}
    />
  )
}
