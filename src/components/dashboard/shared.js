import {
  Bookmark,
  BookOpen,
  BriefcaseBusiness,
  CalendarDays,
  Code2,
  GraduationCap,
  HeartHandshake,
  Home,
  LayoutGrid,
  MessageSquare,
  MessagesSquare,
  Newspaper,
  Sparkles,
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

// 6 Domains from the UniExpert Feature Plan
export const CATEGORIES = [
  {
    id: 'all',
    label: 'Home',
    description: 'Conversations across all University of Dhaka domains.',
    icon: Newspaper,
    tags: null,
    hashtags: [],
  },
  {
    id: 'academics',
    label: 'Academics',
    icon: BookOpen,
    description: 'Courses, notes, thesis supervision, and department study resources.',
    tags: ['Academics', 'Study Group', 'General'],
    hashtags: ['physics', 'accounting', 'cse2101', 'thesis', 'notes'],
  },
  {
    id: 'career',
    label: 'Career',
    icon: BriefcaseBusiness,
    description: 'Jobs, internships, BCS prep, banking, and CV reviews.',
    tags: ['Jobs', 'Internships', 'Careers'],
    hashtags: ['job', 'internship', 'bcs', 'banking', 'cvreview'],
  },
  {
    id: 'higher-studies',
    label: 'Higher Studies',
    icon: GraduationCap,
    description: 'IELTS, GRE, scholarships, SOP reviews, and research pathways.',
    tags: ['Research'],
    hashtags: ['ielts', 'gre', 'scholarship', 'sop', 'research'],
  },
  {
    id: 'skills-projects',
    label: 'Skills & Projects',
    icon: Code2,
    description: 'Web dev, English, design, hackathons, and project team-ups.',
    tags: ['Design'],
    hashtags: ['webdev', 'english', 'design', 'hackathon', 'teamup'],
  },
  {
    id: 'community',
    label: 'Community',
    icon: HeartHandshake,
    description: 'Volunteering, student startups, NGOs, and social initiatives.',
    tags: ['General'],
    hashtags: ['volunteer', 'startup', 'ngo'],
  },
  {
    id: 'campus-life',
    label: 'Campus Life',
    icon: Sparkles,
    description: 'Halls, campus clubs, events, and student buy/sell.',
    tags: ['Events', 'Buy & Sell'],
    hashtags: ['hall', 'clubs', 'event', 'buysell'],
  },
]

export const DOMAIN_OPTIONS = CATEGORIES.filter((c) => c.id !== 'all')

const TIME_VALUE_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/

function to24Hour(hour, minute, meridiem) {
  let hours = Number(hour) % 12
  if (meridiem.toUpperCase() === 'PM') hours += 12
  return `${String(hours).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

export function parseMentorshipTimeRange(mentorship = {}) {
  const { startTime, endTime } = mentorship
  const savedStart = TIME_VALUE_RE.test(startTime || '') ? startTime : ''
  const savedEnd = TIME_VALUE_RE.test(endTime || '') ? endTime : ''
  if (savedStart || savedEnd) {
    return { startTime: savedStart, endTime: savedEnd }
  }

  const value = typeof mentorship.freeTime === 'string' ? mentorship.freeTime.trim() : ''
  const legacy24Hour = /^([01]\d|2[0-3]):([0-5]\d)\s*[-–—]\s*([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  if (legacy24Hour) {
    const parsedStart = `${legacy24Hour[1]}:${legacy24Hour[2]}`
    const parsedEnd = `${legacy24Hour[3]}:${legacy24Hour[4]}`
    if (parsedStart < parsedEnd) return { startTime: parsedStart, endTime: parsedEnd }
  }

  const legacy12Hour = /^(\d{1,2})(?::([0-5]\d))?\s*(AM|PM)\s*[-–—]\s*(\d{1,2})(?::([0-5]\d))?\s*(AM|PM)$/i.exec(value)
  if (legacy12Hour) {
    const startHour = Number(legacy12Hour[1])
    const endHour = Number(legacy12Hour[4])
    if (startHour < 1 || startHour > 12 || endHour < 1 || endHour > 12) {
      return { startTime: '', endTime: '' }
    }
    const parsedStart = to24Hour(startHour, legacy12Hour[2] || '00', legacy12Hour[3])
    const parsedEnd = to24Hour(endHour, legacy12Hour[5] || '00', legacy12Hour[6])
    if (parsedStart < parsedEnd) return { startTime: parsedStart, endTime: parsedEnd }
  }

  return { startTime: '', endTime: '' }
}

function formatClockTime(value) {
  const [hours, minutes] = value.split(':').map(Number)
  const period = hours >= 12 ? 'PM' : 'AM'
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${period}`
}

export function formatMentorshipTimeRange(mentorship = {}) {
  const range = parseMentorshipTimeRange(mentorship)
  if (range.startTime && range.endTime && range.startTime < range.endTime) {
    return `${formatClockTime(range.startTime)} – ${formatClockTime(range.endTime)}`
  }
  return typeof mentorship.freeTime === 'string' ? mentorship.freeTime : ''
}

export const MAIN_NAV = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'help', label: 'Q&A', icon: MessagesSquare },
  { id: 'my-feed', label: 'My Feed', icon: LayoutGrid },
  { id: 'groups', label: 'Groups', icon: Users },
  { id: 'events', label: 'Events', icon: CalendarDays },
  { id: 'people', label: 'People', icon: UserRound },
  { id: 'mentorship', label: 'Mentorship', icon: UserRoundCheck, short: 'Mentors' },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'bookmarks', label: 'Bookmarks', icon: Bookmark },
  { id: 'profile', label: 'My Profile', icon: UserRound, short: 'Profile' },
]

// The left sidebar lists only destinations the top bar does not already
// expose: Home is the brand and the Home tab, Messages sits in the header
// actions, while bookmarks, profile and sign out live in the avatar menu.
export const SIDEBAR_NAV = MAIN_NAV.filter(
  (item) => !['home', 'messages', 'bookmarks', 'profile'].includes(item.id),
)

// Fired when unread counts change so the header messages badge refreshes.
export const MESSAGES_CHANGED = 'uniexpert:messages-changed'

export const MOBILE_NAV = MAIN_NAV.filter((item) =>
  ['home', 'help', 'groups', 'events', 'people', 'mentorship', 'messages', 'profile'].includes(item.id),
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
  const clean = String(tag || '').replace(/^#/, '').toLowerCase()
  return (
    CATEGORIES.find((item) => item.hashtags?.includes(clean))?.id ||
    CATEGORIES.find((item) => item.tags?.includes(tag))?.id ||
    'all'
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
