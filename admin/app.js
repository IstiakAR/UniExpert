// UniExpert admin console. Framework-free on purpose: this bundle is tiny and
// never ships to members. All dynamic values go through esc() before they
// touch innerHTML — user-supplied names and emails are shown on several pages.

const API = '/admin/api'

const state = {
  user: null,
  csrfToken: null,
  view: 'overview',
  loading: false,
  toast: null,
}

/* ---------- Helpers ---------- */

const $ = (selector) => document.querySelector(selector)

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function readCookie(name) {
  for (const part of document.cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return decodeURIComponent(rest.join('='))
  }
  return null
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  // Double-submit: echo the readable CSRF cookie in a header. The server
  // compares it to the cookie before allowing any state change.
  const csrf = state.csrfToken || readCookie('uniexpert_admin_csrf')
  if (method !== 'GET' && csrf) headers['X-Admin-CSRF'] = csrf

  const response = await fetch(`${API}${path}`, {
    method,
    credentials: 'same-origin',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (response.status === 401 && path !== '/login' && path !== '/session') {
    state.user = null
    render()
    throw new Error('Your session ended. Sign in again.')
  }

  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`)
  return data
}

function toast(message, { error = false } = {}) {
  state.toast = { message, error }
  renderToast()
  const current = state.toast
  setTimeout(() => {
    if (state.toast === current) {
      state.toast = null
      renderToast()
    }
  }, 3800)
}

function renderToast() {
  $('#toast')?.remove()
  if (!state.toast) return
  const node = document.createElement('div')
  node.id = 'toast'
  node.className = `toast${state.toast.error ? ' error' : ''}`
  node.setAttribute('role', 'status')
  node.textContent = state.toast.message
  document.body.append(node)
}

function fmtDate(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  })
}

function fmtDay(value) {
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function num(value) {
  return Number(value || 0).toLocaleString()
}

const badge = (value) => {
  const tone = {
    verified: 'ok', approved: 'ok', admin: 'warn', rejected: 'bad',
    pending: 'warn', expert: 'neutral', faculty: 'neutral', alumni: 'neutral',
    student: 'neutral',
  }[value] || 'neutral'
  return `<span class="badge ${tone}">${esc(value)}</span>`
}

function theme() {
  return document.documentElement.dataset.theme || 'system'
}

function setTheme(next) {
  document.documentElement.dataset.theme = next
  try {
    localStorage.setItem('uniexpert-admin-theme', next)
  } catch {
    // Private mode or storage disabled: the theme just will not persist.
  }
  render()
}

/* ---------- Login ---------- */

function renderLogin() {
  $('#app').innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <form class="card" id="login-form" autocomplete="on">
          <div class="card-body">
            <div class="brand" style="padding:0 0 4px">
              <span class="brand-mark">U</span>
              <span class="brand-text">UniExpert<small>Admin console</small></span>
            </div>
            <h1>Sign in</h1>
            <p>Administrator accounts only. Member accounts are not accepted here.</p>
            <div class="field">
              <label for="email">Email</label>
              <input class="input" id="email" name="email" type="email" required autocomplete="username" />
            </div>
            <div class="field">
              <label for="password">Password</label>
              <input class="input" id="password" name="password" type="password" required autocomplete="current-password" />
            </div>
            <div id="login-error"></div>
            <button class="btn primary" type="submit" id="login-submit">Sign in</button>
            <div class="login-foot">
              <span>Session ends after 8 hours</span>
              <button class="btn ghost small" type="button" id="theme-toggle">Theme: ${esc(theme())}</button>
            </div>
          </div>
        </form>
      </div>
    </div>`

  $('#theme-toggle').addEventListener('click', () => {
    // Update in place: a full re-render would clear the typed credentials.
    const next = theme() === 'light' ? 'dark' : theme() === 'dark' ? 'system' : 'light'
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('uniexpert-admin-theme', next)
    } catch {
      // Not fatal: the choice just will not persist.
    }
    $('#theme-toggle').textContent = `Theme: ${next}`
  })
  $('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const button = $('#login-submit')
    const errorBox = $('#login-error')
    button.disabled = true
    button.textContent = 'Signing in…'
    errorBox.innerHTML = ''
    try {
      const data = await api('/login', {
        method: 'POST',
        body: {
          email: $('#email').value,
          password: $('#password').value,
        },
      })
      state.user = data.user
      state.csrfToken = data.csrfToken
      state.view = 'overview'
      render()
    } catch (error) {
      errorBox.innerHTML = `<div class="login-error">${esc(error.message)}</div>`
      button.disabled = false
      button.textContent = 'Sign in'
    }
  })
}

function cycleTheme() {
  setTheme(theme() === 'light' ? 'dark' : theme() === 'dark' ? 'system' : 'light')
}

/* ---------- Shell ---------- */

const NAV = [
  { id: 'overview', label: 'Overview' },
  { id: 'users', label: 'Users' },
  { id: 'role-requests', label: 'Role requests' },
  { id: 'expertise', label: 'Expertise tags' },
  { id: 'tags', label: 'Tags' },
  { id: 'reports', label: 'Reports' },
  { id: 'logs', label: 'Audit log' },
]

function renderShell() {
  $('#app').innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <span class="brand-mark">U</span>
          <span class="brand-text">UniExpert<small>Admin</small></span>
        </div>
        <nav class="nav" aria-label="Console sections">
          ${NAV.map((item) => `
            <button type="button" data-view="${item.id}" ${state.view === item.id ? 'aria-current="page"' : ''}>
              ${esc(item.label)}
              ${item.id === 'role-requests' ? '<span class="count" id="role-count" hidden></span>' : ''}
            </button>`).join('')}
        </nav>
        <div class="sidebar-foot">
          <div class="who">
            <strong>${esc(state.user.name)}</strong>
            <span>${esc(state.user.email)}</span>
          </div>
          <div style="display:flex;gap:6px">
            <button class="btn ghost small" type="button" id="theme-toggle">Theme: ${esc(theme())}</button>
            <button class="btn ghost small" type="button" id="sign-out">Sign out</button>
          </div>
        </div>
      </aside>
      <main class="main" id="view"></main>
    </div>`

  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => {
      state.view = button.dataset.view
      render()
    })
  })
  $('#theme-toggle').addEventListener('click', () => cycleTheme())
  $('#sign-out').addEventListener('click', async () => {
    try {
      await api('/logout', { method: 'POST' })
    } catch {
      // Clear the local view even if the request fails; the cookie may be
      // expired already, which is harmless.
    }
    state.user = null
    state.csrfToken = null
    render()
  })
}

/* ---------- Overview ---------- */

async function renderOverview() {
  const view = $('#view')
  view.innerHTML = `<div class="rows-loading"><span class="spinner"></span> Loading overview…</div>`
  const data = await api('/overview')
  const { counts, roles, daily } = data

  const peak = Math.max(...daily.map((day) => day.signups + day.posts), 1)

  view.innerHTML = `
    <div class="page-head">
      <div><h1>Overview</h1><p>Platform activity and the current verification queue.</p></div>
    </div>
    <div class="grid cols-4">
      <div class="card stat"><div class="label">Users</div><div class="value">${num(counts.users)}</div><div class="sub">${num(counts.new_users_7d)} joined in 7 days</div></div>
      <div class="card stat"><div class="label">Posts</div><div class="value">${num(counts.posts)}</div><div class="sub">${num(counts.posts_24h)} in the last 24h</div></div>
      <div class="card stat"><div class="label">Active sessions</div><div class="value">${num(counts.admin_sessions)}</div><div class="sub">Admin console sessions</div></div>
      <div class="card stat"><div class="label">Audit events</div><div class="value">${num(counts.audit_events)}</div><div class="sub">Recorded privileged actions</div></div>
    </div>

    ${Number(counts.pending_role_requests) > 0 || Number(counts.pending_users) > 0 ? `
      <div class="banner" style="margin-top:16px">
        Needs attention: ${num(counts.pending_role_requests)} role request(s) and ${num(counts.pending_users)} unverified account(s).
        <button class="btn small" type="button" data-goto="role-requests" style="margin-left:auto">Review</button>
      </div>` : ''}

    <div class="grid cols-2" style="margin-top:16px">
      <section class="card">
        <div class="card-head"><h2>Signups and posts, last 14 days</h2></div>
        <div class="card-body">
          <div class="spark" role="img" aria-label="Daily signups and posts for the last 14 days">
            ${daily.map((day) => {
              const total = day.signups + day.posts
              const height = Math.max(2, Math.round((total / peak) * 100))
              return `<span data-empty="${total === 0}" style="height:${height}%" title="${esc(fmtDay(day.day))}: ${day.signups} signups, ${day.posts} posts"></span>`
            }).join('')}
          </div>
          <div class="small muted" style="display:flex;justify-content:space-between;margin-top:8px">
            <span>${esc(fmtDay(daily[0]?.day))}</span>
            <span>${esc(fmtDay(daily.at(-1)?.day))}</span>
          </div>
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Accounts by role</h2></div>
        <div class="card-body" style="padding:0">
          <table>
            <tbody>
              ${roles.map((role) => `
                <tr><td>${badge(role.role)}</td><td class="num">${num(role.count)}</td></tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <p class="small faint" style="margin-top:18px">
      Server uptime since last restart · Times shown in your local timezone.
    </p>`

  view.querySelector('[data-goto]')?.addEventListener('click', () => {
    state.view = 'role-requests'
    render()
  })
}

/* ---------- Users ---------- */

const userState = { q: '', role: '', status: '', page: 1 }

async function renderUsers() {
  const view = $('#view')
  view.innerHTML = `
    <div class="page-head"><div><h1>Users</h1><p>Search accounts, change roles, verify or reject. Admin accounts are managed on the server.</p></div></div>
    <section class="card">
      <div class="card-body">
        <form class="toolbar" id="user-filters">
          <div class="field" style="flex:1"><label for="user-q">Search</label>
            <input class="input" id="user-q" placeholder="Name or email" value="${esc(userState.q)}" /></div>
          <div class="field"><label for="user-role">Role</label>
            <select class="select" id="user-role">
              ${['', 'student', 'alumni', 'faculty', 'expert', 'admin'].map((role) =>
                `<option value="${role}" ${userState.role === role ? 'selected' : ''}>${role || 'Any role'}</option>`).join('')}
            </select></div>
          <div class="field"><label for="user-status">Status</label>
            <select class="select" id="user-status">
              ${['', 'verified', 'pending', 'rejected'].map((status) =>
                `<option value="${status}" ${userState.status === status ? 'selected' : ''}>${status || 'Any status'}</option>`).join('')}
            </select></div>
          <button class="btn" type="submit">Apply</button>
        </form>
      </div>
      <div id="user-rows"><div class="rows-loading"><span class="spinner"></span> Loading…</div></div>
    </section>`

  $('#user-filters').addEventListener('submit', (event) => {
    event.preventDefault()
    userState.q = $('#user-q').value.trim()
    userState.role = $('#user-role').value
    userState.status = $('#user-status').value
    userState.page = 1
    loadUsers()
  })

  await loadUsers()
}

async function loadUsers() {
  const target = $('#user-rows')
  if (!target) return
  target.innerHTML = `<div class="rows-loading"><span class="spinner"></span> Loading…</div>`
  const params = new URLSearchParams({
    q: userState.q,
    role: userState.role,
    status: userState.status,
    page: String(userState.page),
    perPage: '25',
  })
  const data = await api(`/users?${params}`)
  const pages = Math.max(1, Math.ceil(data.total / data.perPage))

  target.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead><tr>
          <th>User</th><th>Role</th><th>Status</th><th>Department</th>
          <th>Joined</th><th>Last sign-in</th><th></th>
        </tr></thead>
        <tbody>
          ${data.users.length === 0
            ? `<tr><td colspan="7"><div class="empty"><strong>No users match</strong>Try a different search or filter.</div></td></tr>`
            : data.users.map((user) => `
              <tr>
                <td><div class="truncate" style="font-weight:560">${esc(user.name)}</div>
                    <div class="small muted truncate">${esc(user.email)}</div></td>
                <td>${badge(user.role)}</td>
                <td>${badge(user.status)}</td>
                <td class="small muted">${esc(user.department || '—')}</td>
                <td class="small muted nowrap">${esc(fmtDate(user.joinedAt))}</td>
                <td class="small muted nowrap">${esc(fmtDate(user.lastLoginAt))}</td>
                <td class="num">${user.role === 'admin'
                  ? '<span class="small faint">Protected</span>'
                  : `<button class="btn small" data-user="${user.id}">Manage</button>`}</td>
              </tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div class="pager">
      <span>${num(data.total)} user(s) · page ${data.page} of ${pages}</span>
      <span class="btns">
        <button class="btn small" data-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>Previous</button>
        <button class="btn small" data-page="${data.page + 1}" ${data.page >= pages ? 'disabled' : ''}>Next</button>
      </span>
    </div>`

  target.querySelectorAll('[data-page]').forEach((button) => {
    button.addEventListener('click', () => {
      userState.page = Number(button.dataset.page)
      loadUsers()
    })
  })
  target.querySelectorAll('[data-user]').forEach((button) => {
    button.addEventListener('click', () => openUser(Number(button.dataset.user), data.users))
  })
}

function openUser(id, users) {
  const user = users.find((item) => item.id === id)
  if (!user || user.role === 'admin') return

  const dialog = document.createElement('dialog')
  dialog.style.cssText = 'border:1px solid var(--line);border-radius:12px;padding:0;background:var(--panel);color:var(--ink);max-width:440px;width:calc(100% - 32px)'
  dialog.innerHTML = `
    <div class="card-head" style="border-bottom:1px solid var(--line)">
      <div><h2 style="margin:0">${esc(user.name)}</h2><div class="small muted">${esc(user.email)}</div></div>
    </div>
    <div class="card-body" style="display:grid;gap:14px">
      <dl class="kv">
        <dt>Role</dt><dd>${badge(user.role)}</dd>
        <dt>Status</dt><dd>${badge(user.status)}</dd>
        <dt>Department</dt><dd>${esc(user.department || '—')}</dd>
        <dt>Joined</dt><dd>${esc(fmtDate(user.joinedAt))}</dd>
        <dt>Last sign-in</dt><dd>${esc(fmtDate(user.lastLoginAt))}</dd>
      </dl>
      <div class="grid cols-2">
        <div class="field"><label for="dialog-role">Role</label>
          <select class="select" id="dialog-role">
            ${['student', 'alumni', 'faculty', 'expert'].map((role) =>
              `<option value="${role}" ${user.role === role ? 'selected' : ''}>${role}</option>`).join('')}
          </select></div>
        <div class="field"><label for="dialog-status">Status</label>
          <select class="select" id="dialog-status">
            ${['verified', 'pending', 'rejected'].map((status) =>
              `<option value="${status}" ${user.status === status ? 'selected' : ''}>${status}</option>`).join('')}
          </select></div>
      </div>
      <div class="field">
        <label for="dialog-reason">Reason (optional — sent to member notification)</label>
        <input class="input" id="dialog-reason" type="text" maxlength="300" placeholder="e.g. Transcript verified / Missing ID proof" />
      </div>
      <div class="small faint">Changing role or status is recorded in the audit log.</div>
    </div>
    <div class="card-head" style="border-top:1px solid var(--line);border-bottom:0;justify-content:flex-end;gap:8px">
      <button class="btn" type="button" data-close>Cancel</button>
      <button class="btn primary" type="button" data-save>Save changes</button>
    </div>`

  document.body.append(dialog)
  dialog.showModal()
  dialog.querySelector('[data-close]').addEventListener('click', () => {
    dialog.close()
    dialog.remove()
  })
  dialog.addEventListener('close', () => dialog.remove())
  dialog.querySelector('[data-save]').addEventListener('click', async () => {
    const role = dialog.querySelector('#dialog-role').value
    const status = dialog.querySelector('#dialog-status').value
    const save = dialog.querySelector('[data-save]')
    save.disabled = true
    try {
      if (role !== user.role) {
        await api(`/users/${user.id}/role`, { method: 'PATCH', body: { role } })
      }
      if (status !== user.status) {
        const reason = dialog.querySelector('#dialog-reason')?.value.trim() || ''
        await api(`/users/${user.id}/status`, { method: 'PATCH', body: { status, reason } })
      }
      toast('User updated.')
      dialog.close()
      loadUsers()
    } catch (error) {
      toast(error.message, { error: true })
      save.disabled = false
    }
  })
}

/* ---------- Role requests ---------- */

async function renderRoleRequests() {
  const view = $('#view')
  view.innerHTML = `
    <div class="page-head"><div><h1>Role requests</h1><p>Approve or reject student, alumni and faculty role changes after checking evidence.</p></div></div>
    <section class="card"><div id="request-rows"><div class="rows-loading"><span class="spinner"></span> Loading…</div></div></section>`

  const data = await api('/role-requests')
  const target = $('#request-rows')
  if (!target) return

  target.innerHTML = data.requests.length === 0
    ? `<div class="empty"><strong>No pending requests</strong>New submissions appear here automatically on reload.</div>`
    : `<div class="table-wrap"><table>
        <thead><tr><th>Member</th><th>Change</th><th>Evidence</th><th>Submitted</th><th></th></tr></thead>
        <tbody>${data.requests.map((request) => `
          <tr>
            <td><div class="truncate" style="font-weight:560">${esc(request.userName)}</div>
                <div class="small muted truncate">${esc(request.userEmail)}</div></td>
            <td class="nowrap"><span class="small muted">${esc(request.currentRole)}</span> → ${badge(request.requestedRole)}</td>
            <td><button class="btn small" data-evidence="${request.id}">Open file</button></td>
            <td class="small muted nowrap">${esc(fmtDate(request.created_at))}</td>
            <td class="num nowrap">
              <button class="btn small danger" data-reject="${request.id}">Reject</button>
              <button class="btn small primary" data-approve="${request.id}">Approve</button>
            </td>
          </tr>`).join('')}
        </tbody></table></div>`

  target.querySelectorAll('[data-evidence]').forEach((button) => {
    button.addEventListener('click', () => openEvidence(Number(button.dataset.evidence)))
  })
  target.querySelectorAll('[data-approve], [data-reject]').forEach((button) => {
    button.addEventListener('click', async () => {
      const decision = button.dataset.approve ? 'approved' : 'rejected'
      const id = Number(button.dataset.approve || button.dataset.reject)
      button.disabled = true
      try {
        await api(`/role-requests/${id}`, { method: 'PATCH', body: { decision } })
        toast(`Request ${decision}.`)
        renderRoleRequests()
      } catch (error) {
        toast(error.message, { error: true })
        button.disabled = false
      }
    })
  })
}

async function openEvidence(id) {
  // The evidence file needs the session cookie, so fetch it as a blob rather
  // than linking directly, and revoke the object URL when the tab closes.
  try {
    const response = await fetch(`${API}/role-requests/${id}/evidence`, {
      credentials: 'same-origin',
    })
    if (!response.ok) throw new Error('Could not open that file.')
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener,noreferrer')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (error) {
    toast(error.message, { error: true })
  }
}

/* ---------- Audit log ---------- */

const logState = { action: '', page: 1 }

async function renderLogs() {
  const view = $('#view')
  view.innerHTML = `
    <div class="page-head"><div><h1>Audit log</h1><p>Every console sign-in and privileged action, newest first.</p></div></div>
    <section class="card">
      <div class="card-body">
        <form class="toolbar" id="log-filters">
          <div class="field" style="flex:1"><label for="log-action">Filter by action prefix</label>
            <input class="input" id="log-action" placeholder="admin.user" value="${esc(logState.action)}" /></div>
          <button class="btn" type="submit">Filter</button>
        </form>
      </div>
      <div id="log-rows"><div class="rows-loading"><span class="spinner"></span> Loading…</div></div>
    </section>`

  $('#log-filters').addEventListener('submit', (event) => {
    event.preventDefault()
    logState.action = $('#log-action').value.trim()
    logState.page = 1
    loadLogs()
  })
  await loadLogs()
}

async function loadLogs() {
  const target = $('#log-rows')
  if (!target) return
  target.innerHTML = `<div class="rows-loading"><span class="spinner"></span> Loading…</div>`
  const params = new URLSearchParams({ action: logState.action, page: String(logState.page), perPage: '50' })
  const data = await api(`/logs?${params}`)
  const pages = Math.max(1, Math.ceil(data.total / data.perPage))

  target.innerHTML = `
    <div class="table-wrap"><table>
      <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th><th>IP</th></tr></thead>
      <tbody>
        ${data.logs.length === 0
          ? `<tr><td colspan="6"><div class="empty"><strong>No events</strong>Console activity will appear here.</div></td></tr>`
          : data.logs.map((log) => `
            <tr>
              <td class="small muted nowrap">${esc(fmtDate(log.created_at))}</td>
              <td class="small">${esc(log.actor_email || '—')}</td>
              <td><span class="mono">${esc(log.action)}</span></td>
              <td class="small muted">${esc(log.target || '—')}</td>
              <td class="small"><span class="mono truncate" title="${esc(JSON.stringify(log.detail))}">${esc(JSON.stringify(log.detail))}</span></td>
              <td class="small muted nowrap">${esc(log.ip || '—')}</td>
            </tr>`).join('')}
      </tbody>
    </table></div>
    <div class="pager">
      <span>${num(data.total)} event(s) · page ${data.page} of ${pages}</span>
      <span class="btns">
        <button class="btn small" data-lpage="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>Previous</button>
        <button class="btn small" data-lpage="${data.page + 1}" ${data.page >= pages ? 'disabled' : ''}>Next</button>
      </span>
    </div>`

  target.querySelectorAll('[data-lpage]').forEach((button) => {
    button.addEventListener('click', () => {
      logState.page = Number(button.dataset.lpage)
      loadLogs()
    })
  })
}

/* ---------- Tags Management ---------- */

async function renderTags() {
  const view = $('#view')
  view.innerHTML = '<div class="page-head"><div><h1>Tag Management</h1><p>Approve community tags, merge duplicates, or delete unused tags.</p></div></div><div class="card"><div class="empty">Loading…</div></div>'
  const data = await api('/tags')
  const tags = data.tags || []
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Tag Management</h1><p>${num(tags.length)} tags across 6 domains.</p></div>
    </div>
    <div class="card" style="margin-bottom:16px">
      <div class="card-body" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <strong>Merge duplicate tag:</strong>
        <select class="input" id="merge-source" style="width:auto">
          ${tags.map((t) => `<option value="${t.id}">${esc(t.label)} (${esc(t.domain)})</option>`).join('')}
        </select>
        <span>→ into →</span>
        <select class="input" id="merge-target" style="width:auto">
          ${tags.map((t) => `<option value="${t.id}">${esc(t.label)} (${esc(t.domain)})</option>`).join('')}
        </select>
        <button class="btn primary small" type="button" id="merge-btn">Merge</button>
      </div>
    </div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>Tag</th><th>Domain</th><th>Status</th><th>Posts</th><th>Questions</th><th>Actions</th></tr></thead>
      <tbody>
        ${tags.map((t) => `
          <tr>
            <td><strong>${esc(t.label)}</strong></td>
            <td>${esc(t.domain)}</td>
            <td>${badge(t.status)}</td>
            <td>${num(t.post_count)}</td>
            <td>${num(t.question_count)}</td>
            <td>
              <span class="btns">
                ${t.status !== 'approved' ? `<button class="btn small primary" data-approve-tag="${t.id}">Approve</button>` : ''}
                <button class="btn small danger" data-delete-tag="${t.id}">Delete</button>
              </span>
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table></div></div>
  `
  $('#merge-btn')?.addEventListener('click', async () => {
    const sourceTagId = Number($('#merge-source').value)
    const targetTagId = Number($('#merge-target').value)
    try {
      await api('/tags/merge', { method: 'POST', body: { sourceTagId, targetTagId } })
      toast('Tags merged successfully.')
      renderTags()
    } catch (err) {
      toast(err.message, { error: true })
    }
  })
  view.querySelectorAll('[data-approve-tag]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/tags/${btn.dataset.approveTag}`, { method: 'PATCH', body: { status: 'approved' } })
      toast('Tag approved.')
      renderTags()
    })
  })
  view.querySelectorAll('[data-delete-tag]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this tag?')) return
      await api(`/tags/${btn.dataset.deleteTag}`, { method: 'DELETE' })
      toast('Tag deleted.')
      renderTags()
    })
  })
}

/* ---------- Reports & Moderation ---------- */

async function renderReports() {
  const view = $('#view')
  view.innerHTML = '<div class="page-head"><div><h1>Reports & Moderation</h1><p>Review flagged posts and questions.</p></div></div><div class="card"><div class="empty">Loading…</div></div>'
  const data = await api('/reports')
  const reports = data.reports || []
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Reports & Moderation</h1><p>${num(reports.length)} report(s).</p></div>
    </div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>Target</th><th>Content</th><th>Reason</th><th>Reporter</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        ${reports.length === 0
          ? '<tr><td colspan="6"><div class="empty">No reports yet.</div></td></tr>'
          : reports.map((r) => `
            <tr>
              <td>${esc(r.target_type)} #${r.target_id}</td>
              <td>${esc((r.post_body || r.question_title || 'Removed').slice(0, 80))}</td>
              <td>${esc(r.reason)}</td>
              <td>${esc(r.reporter_name)}</td>
              <td>${badge(r.status)}</td>
              <td>
                ${r.status === 'open' ? `
                  <span class="btns">
                    <button class="btn small danger" data-resolve-remove="${r.id}">Remove & Resolve</button>
                    <button class="btn small" data-dismiss-report="${r.id}">Dismiss</button>
                  </span>
                ` : '—'}
              </td>
            </tr>
          `).join('')}
      </tbody>
    </table></div></div>
  `
  view.querySelectorAll('[data-resolve-remove]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/reports/${btn.dataset.resolveRemove}`, {
        method: 'PATCH',
        body: { decision: 'resolved', removeContent: true, note: 'Removed by moderator' },
      })
      toast('Content removed and report resolved.')
      renderReports()
    })
  })
  view.querySelectorAll('[data-dismiss-report]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/reports/${btn.dataset.dismissReport}`, {
        method: 'PATCH',
        body: { decision: 'dismissed', removeContent: false },
      })
      toast('Report dismissed.')
      renderReports()
    })
  })
}


/* ---------- Per-Tag Expertise Verification ---------- */

async function renderExpertiseTags() {
  const view = $('#view')
  view.innerHTML = '<div class="page-head"><div><h1>Expertise Tag Verification</h1><p>Verify, reject, or revoke per-tag alumni expertise with a reason.</p></div></div><div class="card"><div class="empty">Loading…</div></div>'
  const data = await api('/expertise-tags')
  const items = data.items || []
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Expertise Tag Verification</h1><p>${num(items.length)} expertise tag record(s).</p></div>
    </div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>Member</th><th>Tag</th><th>Domain</th><th>Status</th><th>Reason</th><th>Actions</th></tr></thead>
      <tbody>
        ${items.length === 0
          ? '<tr><td colspan="6"><div class="empty">No expertise tag requests yet.</div></td></tr>'
          : items.map((item) => `
            <tr>
              <td><strong>${esc(item.user_name)}</strong><div class="small muted">${esc(item.user_email)}</div></td>
              <td><strong>${esc(item.tag_label)}</strong></td>
              <td>${esc(item.tag_domain)}</td>
              <td>${badge(item.status)}</td>
              <td class="small muted">${esc(item.reason || '—')}</td>
              <td>
                <span class="btns">
                  <button class="btn small primary" data-exp-action="verified" data-uid="${item.user_id}" data-tid="${item.tag_id}">Verify</button>
                  <button class="btn small" data-exp-action="rejected" data-uid="${item.user_id}" data-tid="${item.tag_id}">Reject</button>
                  <button class="btn small danger" data-exp-action="revoked" data-uid="${item.user_id}" data-tid="${item.tag_id}">Revoke</button>
                </span>
              </td>
            </tr>
          `).join('')}
      </tbody>
    </table></div></div>
  `
  view.querySelectorAll('[data-exp-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const status = btn.dataset.expAction
      const reason = prompt(`Optional reason for marking this expertise tag as "${status}":`) ?? ''
      try {
        await api('/expertise-tags', {
          method: 'PATCH',
          body: { userId: Number(btn.dataset.uid), tagId: Number(btn.dataset.tid), status, reason },
        })
        toast(`Expertise tag marked as ${status}.`)
        renderExpertiseTags()
      } catch (err) {
        toast(err.message, { error: true })
      }
    })
  })
}

const VIEWS = {
  overview: renderOverview,
  users: renderUsers,
  'role-requests': renderRoleRequests,
  expertise: renderExpertiseTags,
  tags: renderTags,
  reports: renderReports,
  logs: renderLogs,
}

function render() {
  if (!state.user) {
    renderLogin()
    return
  }
  renderShell()
  VIEWS[state.view]?.().catch((error) => {
    const view = $('#view')
    if (view) {
      view.innerHTML = `<div class="card"><div class="empty"><strong>Could not load this page</strong>${esc(error.message)}</div></div>`
    }
  })

  // Badge for the pending queue without blocking the page render.
  api('/role-requests').then((data) => {
    const badgeNode = $('#role-count')
    if (!badgeNode) return
    const count = data.requests.length
    badgeNode.hidden = count === 0
    badgeNode.textContent = String(count)
  }).catch(() => {})
}

async function boot() {
  try {
    const data = await api('/session')
    state.user = data.user
    state.csrfToken = data.csrfToken
  } catch {
    state.user = null
  }
  render()
}

boot()
