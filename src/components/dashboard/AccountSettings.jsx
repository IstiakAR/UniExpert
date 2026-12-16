import { useState } from 'react'
import { KeyRound, LogOut, Mail, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'

export default function AccountSettings({ user, onEmailChanged }) {
  const [panel, setPanel] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')

  // Email change
  const [newEmail, setNewEmail] = useState('')
  const [emailPassword, setEmailPassword] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [code, setCode] = useState('')

  // Delete
  const [deletePassword, setDeletePassword] = useState('')
  const [confirmation, setConfirmation] = useState('')

  function openPanel(next) {
    setPanel(next)
    setError('')
    setMessage('')
  }

  function closePanel() {
    setPanel(null)
    setError('')
    setCurrentPassword('')
    setNewPassword('')
    setNewEmail('')
    setEmailPassword('')
    setCodeSent(false)
    setCode('')
    setDeletePassword('')
    setConfirmation('')
  }

  function changePassword(event) {
    event.preventDefault()
    run(async () => {
      const result = await api.changePassword(currentPassword, newPassword)
      closePanel()
      setMessage(result.message || 'Password updated.')
    })
  }

  function signOutEverywhere() {
    if (busy || !window.confirm('Sign out of all devices including this one?')) return
    run(async () => {
      await api.logoutAll()
      window.location.reload()
    })
  }

  async function run(action) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function sendCode(event) {
    event?.preventDefault()
    run(async () => {
      await api.startEmailChange(newEmail.trim(), emailPassword)
      setEmailPassword('')
      setCodeSent(true)
      setMessage(`We sent a 6-digit code to ${newEmail.trim()}.`)
    })
  }

  function confirmCode(event) {
    event.preventDefault()
    run(async () => {
      const res = await api.confirmEmailChange(newEmail.trim(), code.trim())
      onEmailChanged?.(res.user)
      closePanel()
      setMessage(`Your email is now ${res.user?.email || newEmail.trim()}. Other devices were signed out.`)
    })
  }

  function deleteAccount(event) {
    event.preventDefault()
    if (!window.confirm('This permanently deletes your account. Continue?')) return
    run(async () => {
      await api.deleteAccount(deletePassword, confirmation.trim())
      window.location.assign('/')
    })
  }

  return (
    <div className="account-settings">
      {message && <p className="notice" role="status">{message}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      {panel === 'password' ? (
        <form className="help-ask-form" onSubmit={changePassword}>
          <label className="help-field">
            <span>Current password</span>
            <input type="password" autoComplete="current-password" value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)} required />
          </label>
          <label className="help-field">
            <span>New password (8+ characters)</span>
            <input type="password" autoComplete="new-password" minLength={8} value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)} required />
          </label>
          <div className="account-settings-actions">
            <button type="submit" className="button button--primary button--sm" disabled={busy}>
              {busy ? 'Saving…' : 'Update password'}
            </button>
            <button type="button" className="button button--ghost button--sm" onClick={closePanel} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      ) : panel === 'email' ? (
        codeSent ? (
          <form className="help-ask-form" onSubmit={confirmCode}>
            <label className="help-field">
              <span>Code sent to {newEmail.trim()}</span>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                required
              />
            </label>
            <div className="account-settings-actions">
              <button type="submit" className="button button--primary button--sm" disabled={busy || code.length !== 6}>
                {busy ? 'Checking…' : 'Confirm new email'}
              </button>
              <button type="button" className="button button--ghost button--sm" onClick={closePanel}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <form className="help-ask-form" onSubmit={sendCode}>
            <p className="account-settings-hint">Current email: <b>{user.email}</b></p>
            <label className="help-field">
              <span>New email</span>
              <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
            </label>
            <label className="help-field">
              <span>Current password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={emailPassword}
                onChange={(e) => setEmailPassword(e.target.value)}
                required
              />
            </label>
            <div className="account-settings-actions">
              <button type="submit" className="button button--primary button--sm" disabled={busy}>
                {busy ? 'Sending…' : 'Send code'}
              </button>
              <button type="button" className="button button--ghost button--sm" onClick={closePanel}>
                Cancel
              </button>
            </div>
          </form>
        )
      ) : panel === 'delete' ? (
        <form className="help-ask-form account-danger" onSubmit={deleteAccount}>
          <p className="account-settings-hint">
            Deleting your account removes your profile, posts, replies, messages, bookmarks and the groups you
            created. This cannot be undone.
          </p>
          <label className="help-field">
            <span>Password</span>
            <input
              type="password"
              autoComplete="current-password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              required
            />
          </label>
          <label className="help-field">
            <span>Type DELETE to confirm</span>
            <input value={confirmation} onChange={(e) => setConfirmation(e.target.value)} required />
          </label>
          <div className="account-settings-actions">
            <button
              type="submit"
              className="button button--sm account-danger-button"
              disabled={busy || confirmation.trim() !== 'DELETE'}
            >
              <Trash2 size={14} /> {busy ? 'Deleting…' : 'Delete my account'}
            </button>
            <button type="button" className="button button--ghost button--sm" onClick={closePanel}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="account-settings-actions">
          <button type="button" className="button button--ghost button--sm" disabled={busy} onClick={() => openPanel('password')}>
            <KeyRound size={14} /> Change password
          </button>
          <button type="button" className="button button--ghost button--sm" disabled={busy} onClick={signOutEverywhere}>
            <LogOut size={14} /> Sign out everywhere
          </button>
          <button type="button" className="button button--ghost button--sm" disabled={busy} onClick={() => openPanel('email')}>
            <Mail size={14} /> Change email
          </button>
          {user.role !== 'admin' && (
            <button type="button" className="button button--ghost button--sm is-danger" disabled={busy} onClick={() => openPanel('delete')}>
              <Trash2 size={14} /> Delete account
            </button>
          )}
        </div>
      )}

      <p className="account-settings-hint">
        Signed up with Google and never set a password? Use “Forgot password” on the sign-in page to set one first.
      </p>
    </div>
  )
}
