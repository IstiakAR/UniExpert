// Dashboard pages live in the URL hash so the browser's Back and Forward
// buttons move between them, and a page can be bookmarked or shared.
//
//   (none)                 home feed
//   #post-9                home feed, scrolled to post 9 with replies open
//   #person-4              someone's profile
//   #tag-ielts             a tag page
//   #group-5               a group
//   #group-5-post-9        a group, scrolled to one of its posts
//   #event-7               an event
//   #help, #groups, ...    the other main pages (see PAGES)

export const PAGES = new Set([
  'help',
  'my-feed',
  'groups',
  'events',
  'people',
  'mentorship',
  'messages',
  'bookmarks',
  'profile',
  'settings',
])

export function parseRoute(hash = '') {
  const h = String(hash).replace(/^#/, '')
  let m
  if ((m = /^post-(\d+)$/.exec(h))) return { view: 'home', postId: Number(m[1]) }
  if ((m = /^person-(\d+)$/.exec(h))) return { view: 'person', personId: Number(m[1]) }
  if ((m = /^tag-([a-z0-9_-]{1,32})$/.exec(h))) return { view: 'tag', tagSlug: m[1] }
  if ((m = /^group-(\d+)(?:-post-(\d+))?$/.exec(h))) {
    return { view: 'groups', groupId: Number(m[1]), postId: m[2] ? Number(m[2]) : null }
  }
  if ((m = /^event-(\d+)$/.exec(h))) return { view: 'events', eventId: Number(m[1]) }
  if ((m = /^mentorship-booking-(\d+)$/.exec(h))) return { view: 'mentorship', bookingId: Number(m[1]) }
  if ((m = /^mentorship-(sessions|incoming)$/.exec(h))) return { view: 'mentorship', mentorshipTab: m[1] }
  if (PAGES.has(h)) return { view: h }
  return { view: 'home' }
}

// Hash for a main page id ('home' has none).
export function pageHash(view) {
  return view === 'home' || !PAGES.has(view) ? '' : `#${view}`
}

// How many in-app pages sit behind the current one, so an in-app Back button
// knows whether history.back() stays inside the dashboard.
export function historyDepth() {
  return Number(window.history.state?.uxDepth) || 0
}
