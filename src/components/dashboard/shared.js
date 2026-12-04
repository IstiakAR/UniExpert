import {
  Bookmark,
  BookOpen,
  BriefcaseBusiness,
  CalendarDays,
  GraduationCap,
  Home,
  LayoutGrid,
  Lightbulb,
  MessageSquare,
  Newspaper,
  UserRound,
  UserRoundCheck,
  Users,
} from 'lucide-react'

export const TAGS = [
  'General',
  'Study Group',
  'Academics',
  'Buy & Sell',
  'Design',
  'Research',
  'Careers',
  'Events',
  'Internships',
  'Jobs',
]

export const CATEGORIES = [
  {
    id: 'all',
    label: 'All Posts',
    description: 'Conversations from across the University of Dhaka community.',
    icon: Newspaper,
    tags: null,
  },
  {
    id: 'campus-life',
    label: 'Campus Life',
    icon: BookOpen,
    description:
      'Student experiences, campus discussions, academics and recommendations.',
    tags: ['General', 'Study Group', 'Academics', 'Buy & Sell', 'Design'],
  },
  {
    id: 'internships',
    label: 'Internships',
    icon: GraduationCap,
    description:
      'Internship openings, experiences, applications and interview stories.',
    tags: ['Internships'],
  },
  {
    id: 'jobs',
    label: 'Jobs',
    icon: BriefcaseBusiness,
    description:
      'Full-time and part-time roles, hiring updates and career discussions.',
    tags: ['Jobs', 'Careers'],
  },
  {
    id: 'events',
    label: 'Events',
    icon: CalendarDays,
    description:
      'University events, workshops, seminars, competitions and hackathons.',
    tags: ['Events'],
  },
  {
    id: 'opportunities',
    label: 'Opportunities',
    icon: Lightbulb,
    description:
      'Research, scholarships, team recruitment, volunteering and projects.',
    tags: ['Research'],
  },
]

// Categories are public: they group every campus post by topic. Groups are
// private communities with their own membership, so they are intentionally not
// modelled here — the DB tables exist and a real API will replace this.
export const MAIN_NAV = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'my-feed', label: 'My Feed', icon: LayoutGrid },
  { id: 'groups', label: 'Groups', icon: Users },
  { id: 'mentorship', label: 'Mentorship', icon: UserRoundCheck, short: 'Mentors' },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { id: 'profile', label: 'My Profile', icon: UserRound, short: 'Profile' },
]

// The bottom tab bar only has room for five; the sidebar keeps the full list.
export const MOBILE_NAV = MAIN_NAV.filter((item) =>
  ['home', 'mentorship', 'messages', 'bookmarks', 'profile'].includes(item.id),
)

const AVATAR_PAIRS = [
  ['#6d28d9', '#4f46e5'],
  ['#a16207', '#b45309'],
  ['#0f766e', '#0369a1'],
  ['#be185d', '#7c3aed'],
  ['#15803d', '#0d9488'],
]

export function initials(name = '') {
  return name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

export function avatarStyle(name = '') {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 997
  const [from, to] = AVATAR_PAIRS[hash % AVATAR_PAIRS.length]
  return { background: `linear-gradient(135deg, ${from}, ${to})` }
}

export function dateValue(value) {
  if (!value) return Date.now()
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`
  return new Date(iso).getTime()
}

export function timeAgo(value) {
  if (!value) return ''
  const minutes = Math.round((Date.now() - dateValue(value)) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

// Headline-first cards: the first sentence becomes the title when it is long
// enough to read like one.
export function postParts(body = '') {
  const match = body.match(/^(.{12,120}?[.!?])\s+(\S[\s\S]*)$/)
  if (match) return { title: match[1], body: match[2] }
  return { title: null, body }
}

export function hotScore(post) {
  const ageHours = Math.max(0, (Date.now() - dateValue(post.createdAt)) / 3600000)
  return (
    (post.likes || 0) * 4 +
    (post.commentCount || 0) * 3 +
    Math.max(0, 72 - ageHours) / 6
  )
}

export function trendingScore(post) {
  return (post.likes || 0) + (post.commentCount || 0) * 2
}

export function sortPosts(posts, mode = 'hot') {
  const list = [...posts]
  if (mode === 'new') {
    return list.sort((a, b) => dateValue(b.createdAt) - dateValue(a.createdAt))
  }
  if (mode === 'top') {
    return list.sort(
      (a, b) =>
        (b.likes || 0) - (a.likes || 0) ||
        dateValue(b.createdAt) - dateValue(a.createdAt),
    )
  }
  return list.sort((a, b) => hotScore(b) - hotScore(a))
}

export function categoryForTag(tag) {
  return (
    CATEGORIES.find((item) => item.tags?.includes(tag))?.id || 'all'
  )
}

export function countLabel(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

export function bookmarkKey(userId) {
  return `uniexpert.bookmarks.${userId}`
}

export function loadBookmarks(userId) {
  try {
    const raw = window.localStorage.getItem(bookmarkKey(userId))
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((id) => Number.isFinite(id)) : []
  } catch {
    return []
  }
}

export function saveBookmarks(userId, ids) {
  try {
    window.localStorage.setItem(bookmarkKey(userId), JSON.stringify(ids))
  } catch {
    // Private browsing can block storage; the in-memory list still works.
  }
}
