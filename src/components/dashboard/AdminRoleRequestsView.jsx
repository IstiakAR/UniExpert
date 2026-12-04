import { useCallback, useEffect, useState } from 'react'
import { Check, FileText, RefreshCw, ShieldCheck, X } from 'lucide-react'
import { api } from '../../lib/api'

const roleName = (role) => role ? role[0].toUpperCase() + role.slice(1) : 'Unknown'

export default function AdminRoleRequestsView({ onNotice }) {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [error, setError] = useState('')

  const loadRequests = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.adminRoleChangeRequests()
      setRequests(data.requests)
    } catch (err) {
      setError(err.message || 'Could not load role requests.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    api.adminRoleChangeRequests()
      .then((data) => { if (alive) setRequests(data.requests) })
      .catch((err) => { if (alive) setError(err.message || 'Could not load role requests.') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  async function review(request, decision) {
    setBusyId(request.id)
    setError('')
    try {
      await api.reviewRoleChangeRequest(request.id, decision)
      setRequests((current) => current.filter((item) => item.id !== request.id))
      onNotice?.(decision === 'approved' ? `${request.user_name}'s role was updated.` : 'Role change request rejected.')
    } catch (err) {
      setError(err.message || 'Could not review that request.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow"><span className="eyebrow-dot" />Administration</p>
          <h1>Role change requests</h1>
          <p className="page-subtitle">Review the supporting appointment letter before approving a role update.</p>
        </div>
        <button type="button" className="button button--ghost button--sm" onClick={loadRequests} disabled={loading}><RefreshCw size={14} /> Refresh</button>
      </section>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {loading ? <div className="loading-state"><span className="spinner" />Loading requests…</div> : requests.length ? (
        <div className="admin-role-request-list">
          {requests.map((request) => <article className="admin-role-request" key={request.id}>
            <div className="admin-role-request-head">
              <span className="admin-role-request-icon"><ShieldCheck size={18} /></span>
              <div><strong>{request.user_name}</strong><span>{request.user_email}{request.department ? ` · ${request.department}` : ''}</span></div>
              <small>{new Date(request.created_at).toLocaleDateString()}</small>
            </div>
            <p>Requests a role change from <strong>{roleName(request.current_role)}</strong> to <strong>{roleName(request.requested_role)}</strong>.</p>
            <a className="admin-role-evidence" href={`/api/admin/role-change-requests/${request.id}/evidence`} target="_blank" rel="noreferrer"><FileText size={15} /> View {request.evidence_name}</a>
            <div className="admin-role-actions">
              <button type="button" className="button button--primary button--sm" disabled={busyId === request.id} onClick={() => review(request, 'approved')}><Check size={14} /> Approve and update role</button>
              <button type="button" className="button button--ghost button--sm" disabled={busyId === request.id} onClick={() => review(request, 'rejected')}><X size={14} /> Reject</button>
            </div>
          </article>)}
        </div>
      ) : (
        <section className="profile-section admin-role-empty"><ShieldCheck size={22} /><strong>All caught up</strong><span>No role change requests are waiting for review.</span></section>
      )}
    </div>
  )
}
