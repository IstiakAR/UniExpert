export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request(path, { method = 'GET', body } = {}) {
  let response
  try {
    response = await fetch(path, {
      method,
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(
      'Cannot reach the campus server. Is the API running?',
      0,
    )
  }

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new ApiError(data.error || 'Something went wrong.', response.status)
  }
  return data
}

export const api = {
  me: () => request('/api/auth/me'),
  googleConfig: () => request('/api/auth/google/config'),
  // Upload ceiling and storage mode, so the composer can explain the real
  // limit instead of hardcoding one that the server will reject.
  config: () => request('/api/config'),
  updateProfile: (profile) =>
    request('/api/profile', { method: 'PUT', body: profile }),
  login: (email, password, remember = true) =>
    request('/api/auth/login', {
      method: 'POST',
      body: { email, password, remember },
    }),
  register: (payload) =>
    request('/api/auth/register', { method: 'POST', body: payload }),
  sendOtp: (email) =>
    request('/api/auth/otp/send', { method: 'POST', body: { email } }),
  verifyOtp: (email, code) =>
    request('/api/auth/otp/verify', { method: 'POST', body: { email, code } }),
  forgotPassword: (email) =>
    request('/api/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (email, code, newPassword) =>
    request('/api/auth/reset-password', {
      method: 'POST',
      body: { email, code, newPassword },
    }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  logoutAll: () => request('/api/auth/logout-all', { method: 'POST' }),
  startEmailChange: (newEmail, currentPassword) =>
    request('/api/account/email/start', { method: 'POST', body: { newEmail, currentPassword } }),
  confirmEmailChange: (newEmail, code) =>
    request('/api/account/email/confirm', { method: 'POST', body: { newEmail, code } }),
  deleteAccount: (password, confirmation) =>
    request('/api/account/delete', { method: 'POST', body: { password, confirmation } }),
  changePassword: (currentPassword, newPassword) =>
    request('/api/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),

  stats: () => request('/api/stats'),
  domains: () => request('/api/domains'),
  searchTags: (domain = '', q = '') => {
    const params = new URLSearchParams()
    if (domain && domain !== 'all') params.set('domain', domain)
    if (q) params.set('q', q)
    const qs = params.toString()
    return request(`/api/tags${qs ? `?${qs}` : ''}`)
  },
  createTag: (label, domain) =>
    request('/api/tags', { method: 'POST', body: { label, domain } }),
  followedTags: () => request('/api/tags/followed'),
  tagPage: (slug) => request(`/api/tags/${encodeURIComponent(slug)}`),
  toggleTagFollow: (slug) =>
    request(`/api/tags/${encodeURIComponent(slug)}/follow`, { method: 'POST' }),
  posts: (limit = 25, offset = 0) => request(`/api/posts?limit=${limit}&offset=${offset}`),
  post: (id) => request(`/api/posts/${id}`),
  events: ({ scope = 'upcoming', groupId = null, mine = false, offset = 0, limit = 20 } = {}) => {
    const params = new URLSearchParams({ scope, limit: String(limit), offset: String(offset) })
    if (groupId) params.set('groupId', String(groupId))
    if (mine) params.set('mine', '1')
    return request(`/api/events?${params}`)
  },
  event: (id) => request(`/api/events/${id}`),
  createEvent: (fields) => request('/api/events', { method: 'POST', body: fields }),
  updateEvent: (id, fields) => request(`/api/events/${id}`, { method: 'PUT', body: fields }),
  deleteEvent: (id) => request(`/api/events/${id}`, { method: 'DELETE' }),
  rsvpEvent: (id, status) => request(`/api/events/${id}/rsvp`, { method: 'POST', body: { status } }),
  globalSearch: (q) => request(`/api/search?q=${encodeURIComponent(q)}`),
  createPost: (body, tag, media = [], domain = null, tags = []) =>
    request('/api/posts', {
      method: 'POST',
      body: { body, tag, media, domain, tags },
    }),
  editPost: (id, body) =>
    request(`/api/posts/${id}`, { method: 'PUT', body: { body } }),
  likePost: (id) => request(`/api/posts/${id}/like`, { method: 'POST' }),
  comments: (id) => request(`/api/posts/${id}/comments`),
  createComment: (id, body) =>
    request(`/api/posts/${id}/comments`, { method: 'POST', body: { body } }),
  deletePost: (id) => request(`/api/posts/${id}`, { method: 'DELETE' }),
  bookmarks: () => request('/api/bookmarks'),
  toggleBookmark: (postId) => request(`/api/bookmarks/${postId}`, { method: 'POST' }),

  myRoleChangeRequest: () => request('/api/role-change-requests/mine'),
  createRoleChangeRequest: (requestedRole, evidence) =>
    request('/api/role-change-requests', { method: 'POST', body: { requestedRole, evidence } }),
  people: (q = '', role = 'all') => {
    const params = new URLSearchParams({ role })
    if (q.trim()) params.set('q', q.trim())
    return request(`/api/people?${params.toString()}`)
  },
  person: (id) => request(`/api/people/${encodeURIComponent(id)}`),
  conversations: () => request('/api/messages'),
  openConversation: (personId) =>
    request('/api/messages/conversations', {
      method: 'POST',
      body: { personId },
    }),
  conversation: (id) => request(`/api/messages/conversations/${encodeURIComponent(id)}`),
  markConversationRead: (id) =>
    request(`/api/messages/conversations/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    }),
  sendMessage: (id, body) =>
    request(`/api/messages/conversations/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      body: { body },
    }),
  experts: (query = '') =>
    request(`/api/experts${query ? `?q=${encodeURIComponent(query)}` : ''}`),
  requests: () => request('/api/requests'),
  createRequest: (expertId, message) =>
    request('/api/requests', { method: 'POST', body: { expertId, message } }),
  respondToRequest: (id, status) =>
    request(`/api/requests/${id}`, { method: 'PATCH', body: { status } }),

  similarHelp: (domain = '', q = '') => {
    const params = new URLSearchParams()
    if (domain) params.set('domain', domain)
    if (q) params.set('q', q)
    return request(`/api/help/similar?${params.toString()}`)
  },
  askHelp: (payload) =>
    request('/api/help/questions', { method: 'POST', body: payload }),
  myHelpQuestions: () => request('/api/help/questions/mine'),
  helpInbox: () => request('/api/help/inbox'),
  answerHelp: (id, body, offerMentorship = false) =>
    request(`/api/help/questions/${id}/answers`, {
      method: 'POST',
      body: { body, offerMentorship },
    }),
  skipHelp: (id) =>
    request(`/api/help/questions/${id}/skip`, { method: 'POST' }),
  acceptHelpAnswer: (id, answerId) =>
    request(`/api/help/questions/${id}/accept`, {
      method: 'POST',
      body: { answerId },
    }),

  searchUsers: (q) => request(`/api/users/search?q=${encodeURIComponent(q)}`),
  groups: () => request('/api/groups'),
  group: (id) => request(`/api/groups/${id}`),
  createGroup: (payload) => request('/api/groups', { method: 'POST', body: payload }),
  addGroupMembers: (id, userIds) =>
    request(`/api/groups/${id}/members`, { method: 'POST', body: { userIds } }),
  respondToGroupInvite: (id, accept) =>
    request(`/api/groups/${id}/respond`, { method: 'POST', body: { accept } }),
  removeGroupMember: (id, userId) =>
    request(`/api/groups/${id}/members/${userId}`, { method: 'DELETE' }),
  deleteGroup: (id) => request(`/api/groups/${id}`, { method: 'DELETE' }),
  groupPosts: (id) => request(`/api/groups/${id}/posts`),
  createGroupPost: (id, body, media = []) =>
    request(`/api/groups/${id}/posts`, { method: 'POST', body: { body, media } }),

  notifications: ({ before = null, limit = 20 } = {}) =>
    request(`/api/notifications?limit=${limit}${before ? `&before=${before}` : ''}`),
  markNotificationsRead: (id = null) =>
    request('/api/notifications/read', { method: 'POST', body: id ? { id } : {} }),
  reportContent: (targetType, targetId, reason) =>
    request('/api/reports', { method: 'POST', body: { targetType, targetId, reason } }),
}
