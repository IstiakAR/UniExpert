import { useEffect, useRef, useState } from 'react'
import {
  BadgeCheck,
  BriefcaseBusiness,
  CalendarDays,
  Camera,
  Clock,
  Copy,
  Eye,
  EyeOff,
  GraduationCap,
  ImagePlus,
  MoreHorizontal,
  MapPin,
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Share2,
  Trash2,
  ThumbsUp,
  UserRoundCheck,
} from 'lucide-react'
import { uploadFiles } from '../../lib/upload'
import ModePicker from '../mentorship/ModePicker'
import { campusDate, modeLabels, sessionDate } from '../mentorship/sessionDisplay'
import Avatar from './Avatar'
import Composer from './Composer'
import EmptyState from './EmptyState'
import PostCard from './PostCard'
import {
  formatMentorshipTimeRange,
  parseMentorshipTimeRange,
  sortPosts,
} from './shared'

const ROLE_LABELS = { student: 'Student', alumni: 'Alumni', faculty: 'Faculty' }

const ROLE_FIELDS = {
  student: [
    ['degreeProgram', 'Degree / program'],
    ['currentYearSemester', 'Current year / semester'],
    ['expectedGraduationYear', 'Expected graduation year'],
    ['studyStatus', 'Study status'],
  ],
  alumni: [
    ['currentDesignation', 'Current designation'],
    ['currentOrganization', 'Current organization'],
    ['industry', 'Industry'],
    ['employmentType', 'Employment type'],
    ['workLocation', 'Work location'],
    ['joiningDate', 'Joining date'],
    ['workingStatus', 'Current working status'],
    ['highestDegree', 'Highest degree'],
    ['previousUniversity', 'Previous university'],
    ['graduationYear', 'Graduation year'],
    ['cgpa', 'CGPA (optional)'],
    ['researchThesis', 'Research / thesis'],
  ],
  faculty: [
    ['currentUniversity', 'Current university'],
    ['facultyDepartment', 'Department'],
    ['designation', 'Designation'],
    ['joiningDate', 'Joining date'],
    ['researchAreas', 'Research areas'],
    ['officeLocation', 'Office location'],
    ['employmentStatus', 'Current employment status'],
    ['highestDegree', 'Highest degree'],
    ['researchExperience', 'Research experience'],
    ['publications', 'Publications'],
    ['projects', 'Projects'],
    ['awards', 'Awards'],
    ['professionalMemberships', 'Professional memberships'],
    ['certifications', 'Certifications'],
  ],
}

const HISTORY_SECTIONS = {
  student: [
    { key: 'educationHistory', title: 'Previous Education', fields: [['institution', 'Institution'], ['degree', 'Degree'], ['group', 'Group'], ['passingYear', 'Passing year'], ['result', 'Result']] },
    { key: 'experienceHistory', title: 'Experience', fields: [['organization', 'Organization'], ['position', 'Position'], ['duration', 'Duration'], ['details', 'Details']] },
  ],
  alumni: [
    { key: 'previousWork', title: 'Previous Work Experience', fields: [['organization', 'Organization'], ['position', 'Position'], ['duration', 'Duration'], ['workLocation', 'Location']] },
    { key: 'degrees', title: 'Academic Background', fields: [['degree', 'Degree'], ['institution', 'Institution'], ['department', 'Department'], ['graduationYear', 'Graduation year'], ['cgpa', 'CGPA'], ['thesis', 'Thesis / research']] },
  ],
  faculty: [
    { key: 'previousPositions', title: 'Previous Teaching Positions', fields: [['institution', 'Institution'], ['designation', 'Designation'], ['duration', 'Duration']] },
    { key: 'degrees', title: 'Previous Degrees', fields: [['degree', 'Degree'], ['institution', 'Institution'], ['department', 'Department'], ['graduationYear', 'Graduation year'], ['cgpa', 'CGPA'], ['thesis', 'Thesis / dissertation']] },
  ],
}

const INTEREST_GROUPS = {
  'Technology & Computer Science': ['Artificial Intelligence', 'Machine Learning', 'Deep Learning', 'Computer Vision', 'NLP', 'Generative AI', 'RAG & LLM', 'Computer Science', 'Networking & Systems'],
  'Engineering & Robotics': ['Engineering', 'Robotics', 'UAVs', 'Edge Computing', 'Electronics'],
  'Pharmacy & Medical': ['Pharmacy', 'Medicine', 'Public Health', 'Biotechnology'],
  'Business & Other Domains': ['Finance', 'Economics', 'Law', 'Entrepreneurship', 'Design', 'Research'],
}

const SKILL_FIELDS = [
  ['technicalSkills', 'Technical skills'],
  ['programmingLanguages', 'Programming languages'],
  ['toolsTechnologies', 'Tools & technologies'],
  ['softSkills', 'Soft skills'],
  ['researchSkills', 'Research skills'],
]

const MENTOR_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
]

function RecordEditor({ title, records = [], fields, onChange }) {
  function updateRecord(index, key, value) {
    onChange(records.map((record, itemIndex) =>
      itemIndex === index ? { ...record, [key]: value } : record,
    ))
  }

  return (
    <section className="profile-history-editor">
      <div className="profile-section-head">
        <h3>{title}</h3>
        <button
          type="button"
          className="button button--ghost button--sm"
          onClick={() => onChange([...records, {}])}
        >
          <Plus size={13} /> Add record
        </button>
      </div>
      {records.map((record, index) => (
        <div className="profile-record-form" key={`${title}-${index}`}>
          <div className="profile-record-grid">
            {fields.map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  value={record[key] || ''}
                  onChange={(event) => updateRecord(index, key, event.target.value)}
                  maxLength={250}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            className="profile-remove-record"
            onClick={() => onChange(records.filter((_, itemIndex) => itemIndex !== index))}
          >
            <Trash2 size={13} /> Remove
          </button>
        </div>
      ))}
      {!records.length && <p className="profile-field-hint">No records added yet.</p>}
    </section>
  )
}

function HistoryList({ section, records = [], expanded, onToggle }) {
  if (!records.length) return null
  const chronological = [...records].sort((a, b) => {
    const yearA = Number(String(a.duration || a.passingYear || a.graduationYear || '').match(/\d{4}/)?.[0] || 0)
    const yearB = Number(String(b.duration || b.passingYear || b.graduationYear || '').match(/\d{4}/)?.[0] || 0)
    return yearA - yearB
  })
  const visible = expanded ? chronological : chronological.slice(0, 2)
  return (
    <section className="profile-history-section">
      <div className="profile-section-head">
        <h3>{section.title}</h3>
        {records.length > 2 && (
          <button type="button" className="profile-link-button" onClick={onToggle}>
            {expanded ? 'Show less' : 'View All →'}
          </button>
        )}
      </div>
      <ol className="profile-timeline">
        {visible.map((record, index) => {
          const title = record.position || record.degree || record.designation || record.institution || record.organization
          const organization = record.institution || record.organization
          const metadata = [record.duration, record.passingYear || record.graduationYear].filter(Boolean).join(' · ')
          const detail = [record.group, record.result, record.cgpa, record.workLocation, record.details, record.thesis].filter(Boolean).join(' · ')
          return (
            <li key={`${section.key}-${index}`}>
              <span className="profile-timeline-dot" />
              <div>
                <strong>{title || organization || 'Education / experience'}</strong>
                {organization && organization !== title && <span>{organization}</span>}
                {metadata && <small>{metadata}</small>}
                {detail && <p>{detail}</p>}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

const PROFILE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

// Crops the chosen picture to the slot's aspect ratio and encodes a compact
// JPEG. The result is uploaded straight to object storage, so the profile
// only ever stores a media reference instead of a base64 data URL.
async function prepareProfileImage(file, kind) {
  const bitmap = await createImageBitmap(file)
  try {
    const cover = kind === 'cover'
    const width = cover ? 1000 : 360
    const height = cover ? 320 : 360
    const targetRatio = width / height
    const sourceRatio = bitmap.width / bitmap.height
    let sourceX = 0
    let sourceY = 0
    let sourceWidth = bitmap.width
    let sourceHeight = bitmap.height
    if (sourceRatio > targetRatio) {
      sourceWidth = bitmap.height * targetRatio
      sourceX = (bitmap.width - sourceWidth) / 2
    } else {
      sourceHeight = bitmap.width / targetRatio
      sourceY = (bitmap.height - sourceHeight) / 2
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not process that image.')
    context.drawImage(bitmap, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, width, height)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
    if (!blob) throw new Error('Could not process that image.')
    if (blob.size > 2_000_000) throw new Error('Choose a smaller image file.')
    return new File([blob], `${cover ? 'cover' : 'profile'}.jpg`, { type: 'image/jpeg' })
  } finally {
    bitmap.close()
  }
}

function joined(value) {
  if (!value) return '—'
  const date = new Date(value.includes('T') ? value : `${value}Z`)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
      })
}

export default function ProfileView({
  user,
  posts,
  term,
  bookmarkedIds,
  openThreadId,
  onLike,
  onComment,
  onBookmark,
  onShare,
  onOpenTag,
  onOpenThreadChange,
  onSaveProfile,
  onRequestRoleChange,
  roleChangeRequest,
  onShareProfile,
  onOpenSettings,
  onLinkGoogle,
  googleLinked = false,
  onOpenMentorship,
  onCreate,
  onEditPost,
  onDeletePost,
}) {
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [photoError, setPhotoError] = useState('')
  const [moreOpen, setMoreOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState({})
  const [activityTab, setActivityTab] = useState('all')
  const [editingPostId, setEditingPostId] = useState(null)
  const [editingPostBody, setEditingPostBody] = useState('')
  const [interestSearch, setInterestSearch] = useState('')
  const [requestedRole, setRequestedRole] = useState(user.role === 'student' ? 'alumni' : 'student')
  const [evidenceFile, setEvidenceFile] = useState(null)
  const [roleRequestBusy, setRoleRequestBusy] = useState(false)
  const [roleRequestError, setRoleRequestError] = useState('')
  const [mentorshipActionBusy, setMentorshipActionBusy] = useState(false)
  const [mentorshipActionError, setMentorshipActionError] = useState('')
  const profilePhotoRef = useRef(null)
  const coverPhotoRef = useRef(null)
  const photoAbortRef = useRef(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const mentorEditorRef = useRef(null)
  const scrollToMentorEditor = useRef(false)
  const [form, setForm] = useState(() => ({
    role: user.role,
    name: user.name || '',
    headline: user.headline || '',
    about: user.about || '',
    department: user.department || '',
    studyYear: user.studyYear || '',
    location: user.location || '',
    interests: user.interests || [],
    profileData: user.profileData || {},
  }))
  const matchingPosts = posts.filter(
    (post) =>
      !term.trim() ||
      [post.body, post.tag]
        .filter(Boolean)
        .some((field) => field.toLowerCase().includes(term.trim().toLowerCase())),
  )
  const mine = sortPosts(
    matchingPosts.filter((post) => post.author?.id === user.id),
    'new',
  )
  const upvotes = mine.reduce((total, post) => total + (post.likes || 0), 0)
  const replies = mine.reduce(
    (total, post) => total + (post.commentCount || 0),
    0,
  )
  const activityPosts = activityTab === 'liked'
    ? sortPosts(matchingPosts.filter((post) => post.liked), 'new')
    : activityTab === 'saved'
      ? sortPosts(matchingPosts.filter((post) => bookmarkedIds.includes(post.id)), 'new')
      : mine
  const profileData = user.profileData || {}
  const canJoinAsMentor =
    ['alumni', 'faculty', 'expert'].includes(user.role) && user.status === 'verified'
  const savedMentorship = form.profileData.mentorship || {}
  const parsedMentorshipTime = parseMentorshipTimeRange(savedMentorship)
  const mentorshipSettings = {
    enabled: savedMentorship.enabled === true,
    days: Array.isArray(savedMentorship.days) ? savedMentorship.days : [],
    fixedDate: savedMentorship.fixedDate || '',
    durationMinutes: savedMentorship.durationMinutes ?? 30,
    modes: savedMentorship.modes ?? ['text'],
    ...parsedMentorshipTime,
    legacyFreeTime: savedMentorship.freeTime &&
      !(parsedMentorshipTime.startTime && parsedMentorshipTime.endTime)
      ? savedMentorship.freeTime
      : '',
  }
  const savedFixedDate = profileData.mentorship?.fixedDate
  const today = campusDate()
  const earliestFixedDate = savedFixedDate && savedFixedDate < today && mentorshipSettings.fixedDate === savedFixedDate
    ? savedFixedDate
    : today
  const profileMentorshipDates = [
    ...(profileData.mentorship?.days || []),
    ...(savedFixedDate ? [sessionDate(savedFixedDate)] : []),
  ]
  const roleLabel = ROLE_LABELS[user.role] || 'Community Member'
  const completionItems = [
    Boolean(user.about),
    Boolean(user.headline),
    Boolean(user.department),
    Boolean(user.location),
    Boolean(user.profileData?.profilePhoto),
    Boolean(user.interests?.length),
    Boolean(user.profileData?.technicalSkills || user.profileData?.programmingLanguages),
    Boolean(Object.values(user.profileData || {}).some((value) => typeof value === 'string' && value.trim())),
    Boolean(Object.values(user.profileData || {}).some((value) => Array.isArray(value) && value.length)),
  ]
  const completion = Math.round(completionItems.filter(Boolean).length / completionItems.length * 100)

  useEffect(() => {
    if (!editing || !scrollToMentorEditor.current) return
    scrollToMentorEditor.current = false
    mentorEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [editing])

  useEffect(() => () => photoAbortRef.current?.abort(), [])

  function updateField(event) {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }))
  }

  function resetForm() {
    setForm({
      role: user.role,
      name: user.name || '',
      headline: user.headline || '',
      about: user.about || '',
      department: user.department || '',
      studyYear: user.studyYear || '',
      location: user.location || '',
      interests: user.interests || [],
      profileData: user.profileData || {},
    })
    setSaveError('')
    setEditing(false)
  }

  async function saveProfile(event) {
    event.preventDefault()
    if (
      canJoinAsMentor &&
      mentorshipSettings.enabled &&
      (
        (!mentorshipSettings.days.length && !mentorshipSettings.fixedDate) ||
        !mentorshipSettings.startTime ||
        !mentorshipSettings.endTime ||
        mentorshipSettings.startTime >= mentorshipSettings.endTime
      )
    ) {
      setSaveError('Choose at least one weekly day or a fixed date, and a valid start and end time.')
      return
    }
    if (canJoinAsMentor && mentorshipSettings.enabled && !mentorshipSettings.modes.length) {
      setSaveError('Select at least one mentorship communication mode.')
      return
    }
    setSaving(true)
    setSaveError('')
    try {
      const profileData = { ...form.profileData }
      if (canJoinAsMentor && mentorshipSettings.enabled) {
        profileData.mentorship = {
          ...profileData.mentorship,
          enabled: true,
          days: mentorshipSettings.days,
          startTime: mentorshipSettings.startTime,
          endTime: mentorshipSettings.endTime,
          durationMinutes: Number(mentorshipSettings.durationMinutes),
          modes: mentorshipSettings.modes,
        }
        if (mentorshipSettings.fixedDate) profileData.mentorship.fixedDate = mentorshipSettings.fixedDate
        else delete profileData.mentorship.fixedDate
        delete profileData.mentorship.freeTime
      }
      await onSaveProfile({
        name: form.name,
        headline: form.headline,
        about: form.about,
        department: form.department,
        studyYear: form.studyYear,
        location: form.location,
        interests: form.interests,
        profileData,
      })
      setEditing(false)
    } catch (error) {
      setSaveError(error.message || 'Could not save your profile.')
    } finally {
      setSaving(false)
    }
  }

  async function submitRoleChangeRequest() {
    if (!evidenceFile || roleRequestBusy || roleChangeRequest?.status === 'pending') return
    setRoleRequestBusy(true)
    setRoleRequestError('')
    try {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(new Error('Could not read that document.'))
        reader.readAsDataURL(evidenceFile)
      })
      await onRequestRoleChange(requestedRole, { name: evidenceFile.name, data })
      setEvidenceFile(null)
    } catch (error) {
      setRoleRequestError(error.message || 'Could not send your role change request.')
    } finally {
      setRoleRequestBusy(false)
    }
  }

  function updateProfileData(key, value) {
    setForm((current) => ({
      ...current,
      profileData: { ...current.profileData, [key]: value },
    }))
  }

  function updateMentorship(key, value) {
    setForm((current) => ({
      ...current,
      profileData: {
        ...current.profileData,
        mentorship: {
          ...(current.profileData.mentorship || {
            enabled: false,
            days: [],
            startTime: '',
            endTime: '',
          }),
          [key]: value,
        },
      },
    }))
  }

  function toggleMentorDay(day) {
    setForm((current) => {
      const mentorship = current.profileData.mentorship || {
        enabled: false,
        days: [],
        startTime: '',
        endTime: '',
      }
      const currentDays = Array.isArray(mentorship.days) ? mentorship.days : []
      const days = currentDays.includes(day)
        ? currentDays.filter((item) => item !== day)
        : [...currentDays, day]
      return {
        ...current,
        profileData: {
          ...current.profileData,
          mentorship: { ...mentorship, days },
        },
      }
    })
  }

  function openMentorEditor(join = false) {
    setMentorshipActionError('')
    if (join) updateMentorship('enabled', true)
    scrollToMentorEditor.current = true
    setEditing(true)
  }

  async function leaveMentorship() {
    if (mentorshipActionBusy) return
    setMentorshipActionBusy(true)
    setMentorshipActionError('')
    try {
      await onSaveProfile({
        name: user.name,
        headline: user.headline || '',
        about: user.about || '',
        department: user.department || '',
        studyYear: user.studyYear || '',
        location: user.location || '',
        interests: user.interests || [],
        profileData: {
          ...profileData,
          mentorship: { enabled: false, days: [], startTime: '', endTime: '' },
        },
      })
      setForm((current) => ({
        ...current,
        profileData: {
          ...current.profileData,
          mentorship: { enabled: false, days: [], startTime: '', endTime: '' },
        },
      }))
    } catch (error) {
      setMentorshipActionError(error.message || 'Could not leave the mentor directory.')
    } finally {
      setMentorshipActionBusy(false)
    }
  }

  function toggleInterest(interest) {
    setForm((current) => {
      const selected = current.interests.includes(interest)
      return {
        ...current,
        interests: selected
          ? current.interests.filter((item) => item !== interest)
          : [...current.interests, interest].slice(0, 60),
      }
    })
  }

  async function selectProfileImage(event, kind) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!PROFILE_IMAGE_TYPES.includes(file.type)) {
      setPhotoError('Choose a JPG, PNG or WebP image.')
      return
    }
    const controller = new AbortController()
    photoAbortRef.current?.abort()
    photoAbortRef.current = controller
    setPhotoError('')
    setPhotoBusy(true)
    try {
      const prepared = await prepareProfileImage(file, kind)
      const [uploaded] = await uploadFiles([prepared], {
        category: kind === 'cover' ? 'cover' : 'profile',
        signal: controller.signal,
      })
      updateProfileData(kind === 'cover' ? 'coverPhoto' : 'profilePhoto', uploaded.url)
      setEditing(true)
    } catch (error) {
      if (error?.name !== 'AbortError') {
        setPhotoError(error.message || 'Could not upload that image.')
      }
    } finally {
      if (photoAbortRef.current === controller) {
        photoAbortRef.current = null
        setPhotoBusy(false)
      }
    }
  }

  async function saveEditedPost(event) {
    event.preventDefault()
    if (!editingPostId || editingPostBody.trim().length < 3) return
    try {
      await onEditPost(editingPostId, editingPostBody.trim())
      setEditingPostId(null)
      setEditingPostBody('')
    } catch (error) {
      setSaveError(error.message || 'Could not update that post.')
    }
  }

  return (
    <div className="content-column">
      <section className="page-head">
        <div>
          <p className="page-eyebrow">
            <span className="eyebrow-dot" />
            University of Dhaka
          </p>
          <h1>My Profile</h1>
          <p className="page-subtitle">
            Your activity in the University of Dhaka community.
          </p>
        </div>
      </section>

      <section className="profile-card profile-card--expanded">
        <div
          className="profile-cover"
          style={
            (form.profileData.coverPhoto || profileData.coverPhoto)
              ? { backgroundImage: `url(${form.profileData.coverPhoto || profileData.coverPhoto})` }
              : undefined
          }
        >
          <input
            ref={coverPhotoRef}
            className="profile-file-input"
            type="file"
            accept="image/*"
            aria-label="Choose cover photo"
            onChange={(event) => selectProfileImage(event, 'cover')}
          />
          <button
            type="button"
            className="profile-cover-change"
            disabled={photoBusy}
            onClick={() => coverPhotoRef.current?.click()}
          >
            <ImagePlus size={14} /> {photoBusy ? 'Uploading…' : 'Change cover'}
          </button>
        </div>
        <div className="profile-card-body">
          <div className="profile-picture-wrap">
            <input
              ref={profilePhotoRef}
              className="profile-file-input"
              type="file"
              accept="image/*"
              aria-label="Choose profile picture"
              onChange={(event) => selectProfileImage(event, 'profile')}
            />
            {(form.profileData.profilePhoto || profileData.profilePhoto) ? (
              <img
                className="profile-picture"
                src={form.profileData.profilePhoto || profileData.profilePhoto}
                alt={`${user.name} profile`}
              />
            ) : <Avatar name={user.name} size="lg" />}
            <button
              type="button"
              className="profile-picture-change"
              aria-label="Change profile picture"
              disabled={photoBusy}
              onClick={() => profilePhotoRef.current?.click()}
            >
              <Camera size={14} />
            </button>
          </div>
          <div className="profile-identity">
            <h2>
              {user.name}
              {user.status === 'verified' && <BadgeCheck className="profile-verified" size={17} aria-label="Verified" />}
            </h2>
            <p className="profile-role-line">
              {roleLabel} · {user.department || 'University of Dhaka'} · {user.campus || 'University of Dhaka'}
            </p>
            <p>{user.headline || 'Add a short headline about you.'}</p>
            <div className="profile-meta">
              {profileData.emailVisible && <span>{user.email}</span>}
              <span>Joined {joined(user.joinedAt)}</span>
            </div>
          </div>
          <div className="profile-header-actions">
            <button type="button" className="button button--primary button--sm" onClick={() => setEditing(true)}>
              <Pencil size={14} /> Edit profile
            </button>
            <button type="button" className="button button--ghost button--sm" onClick={onShareProfile}>
              <Share2 size={14} /> Share profile
            </button>
            <div className="profile-more-wrap">
              <button type="button" className="button button--ghost button--sm" aria-label="More profile options" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
                <MoreHorizontal size={16} />
              </button>
              {moreOpen && (
                <div className="profile-more-menu">
                  <button type="button" onClick={() => { onShareProfile?.(); setMoreOpen(false) }}><Copy size={14} /> Copy profile link</button>
                  <button type="button" onClick={() => { setEditing(true); setMoreOpen(false) }}><Eye size={14} /> Privacy settings</button>
                  {onLinkGoogle && !googleLinked && (
                    <button type="button" onClick={() => { setMoreOpen(false); onLinkGoogle() }}>
                      <Mail size={14} /> Link institutional Gmail
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
      {photoError && <p className="inline-error" role="alert">{photoError}</p>}

      {editing ? (
        <form className="profile-section profile-edit-form" onSubmit={saveProfile}>
          <div className="profile-section-head">
            <h2>Edit your profile</h2>
            <span>Update your personal details, role, and history.</span>
          </div>
          <div className="profile-form-grid">
            <label>
              Full name
              <input name="name" value={form.name} onChange={updateField} maxLength={80} required />
            </label>
            <label>Current role<input value={roleLabel} readOnly /></label>
            <label>
              Short headline
              <input name="headline" value={form.headline} onChange={updateField} maxLength={160} placeholder="Your headline" />
            </label>
            <label>
              Department
              <input name="department" value={form.department} onChange={updateField} maxLength={100} placeholder="e.g. Computer Science" />
            </label>
            <label>
              Study session / graduation year
              <input name="studyYear" value={form.studyYear} onChange={updateField} maxLength={40} placeholder="e.g. 2022–23" />
            </label>
            <label>
              Live in
              <input name="location" value={form.location} onChange={updateField} maxLength={100} placeholder="City, country" />
            </label>
            <label>
              Gender
              <select value={form.profileData.gender || ''} onChange={(event) => updateProfileData('gender', event.target.value)}>
                <option value="">Prefer not to say</option>
                <option>Male</option><option>Female</option><option>Other</option>
              </select>
            </label>
            <label>
              Date of birth
              <input type="date" value={form.profileData.dateOfBirth || ''} onChange={(event) => updateProfileData('dateOfBirth', event.target.value)} />
            </label>
            <label>
              Phone
              <input value={form.profileData.phone || ''} onChange={(event) => updateProfileData('phone', event.target.value)} maxLength={40} placeholder="Optional" />
            </label>
            <label>
              Current status
              <select value={form.profileData.currentStatus || ''} onChange={(event) => updateProfileData('currentStatus', event.target.value)}>
                <option value="">Choose status</option>
                <option>Studying</option><option>Working</option><option>Teaching</option><option>Researching</option><option>Other</option>
              </select>
            </label>
          </div>
          <section className="profile-edit-subsection role-change-request-box">
            <div className="profile-section-head">
              <h3>Request a role change</h3>
              <span>An admin reviews your request before your role changes.</span>
            </div>
            {roleChangeRequest?.status === 'pending' ? (
              <p className="role-request-status">Your request to become {ROLE_LABELS[roleChangeRequest.requested_role] || roleChangeRequest.requested_role} is waiting for admin review.</p>
            ) : (
              <div className="role-request-controls">
                <label>New role
                  <select value={requestedRole} onChange={(event) => setRequestedRole(event.target.value)}>
                    {['student', 'alumni', 'faculty'].filter((role) => role !== user.role).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                  </select>
                </label>
                <label>Appointment letter or supporting document (PDF or image)
                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => {
                    const file = event.target.files?.[0] || null
                    if (file && file.size > 6 * 1024 * 1024) {
                      setEvidenceFile(null)
                      setRoleRequestError('Keep the supporting document under 6 MB.')
                    } else {
                      setEvidenceFile(file)
                      setRoleRequestError('')
                    }
                  }} />
                </label>
                <button type="button" className="button button--ghost button--sm" disabled={!evidenceFile || roleRequestBusy} onClick={submitRoleChangeRequest}>
                  {roleRequestBusy ? 'Sending request…' : 'Send for admin approval'}
                </button>
              </div>
            )}
            {roleChangeRequest && roleChangeRequest.status !== 'pending' && <p className="role-request-status">Your last request was {roleChangeRequest.status}. You can send another request with updated supporting documents.</p>}
            {roleRequestError && <p className="inline-error" role="alert">{roleRequestError}</p>}
          </section>
          <label>
            About
            <textarea
              name="about"
              value={form.about}
              onChange={updateField}
              maxLength={1000}
              rows={4}
              placeholder="A little about you…"
            />
          </label>
          <section className="profile-edit-subsection">
            <div className="profile-section-head">
              <h3>{form.role === 'student' ? 'Current Education' : form.role === 'alumni' ? 'Current Work' : 'Current Academic Position'}</h3>
              <span>Only the current role summary appears on your profile.</span>
            </div>
            {form.role === 'student' && (
              <div className="profile-form-grid">
                {ROLE_FIELDS.student.map(([key, label]) => (
                  <label key={key}>{label}<input value={form.profileData[key] || ''} onChange={(event) => updateProfileData(key, event.target.value)} maxLength={250} /></label>
                ))}
              </div>
            )}
            {form.role === 'alumni' && (
              <div className="profile-form-grid">
                {ROLE_FIELDS.alumni.slice(0, 7).map(([key, label]) => (
                  <label key={key}>{label}<input value={form.profileData[key] || ''} onChange={(event) => updateProfileData(key, event.target.value)} maxLength={250} /></label>
                ))}
              </div>
            )}
            {form.role === 'faculty' && (
              <div className="profile-form-grid">
                {ROLE_FIELDS.faculty.slice(0, 7).map(([key, label]) => (
                  <label key={key}>{label}<input value={form.profileData[key] || ''} onChange={(event) => updateProfileData(key, event.target.value)} maxLength={250} /></label>
                ))}
              </div>
            )}
          </section>
          {form.role === 'alumni' && (
            <section className="profile-edit-subsection">
              <div className="profile-section-head"><h3>Academic Background</h3></div>
              <div className="profile-form-grid">
                {ROLE_FIELDS.alumni.slice(7).map(([key, label]) => (
                  <label key={key}>{label}<input value={form.profileData[key] || ''} onChange={(event) => updateProfileData(key, event.target.value)} maxLength={250} /></label>
                ))}
              </div>
            </section>
          )}
          {form.role === 'faculty' && (
            <section className="profile-edit-subsection">
              <div className="profile-section-head"><h3>Research & Professional Information</h3></div>
              <div className="profile-form-grid">
                {ROLE_FIELDS.faculty.slice(7).map(([key, label]) => (
                  <label key={key}>{label}<textarea value={form.profileData[key] || ''} onChange={(event) => updateProfileData(key, event.target.value)} maxLength={1000} rows={2} /></label>
                ))}
              </div>
            </section>
          )}
          {HISTORY_SECTIONS[form.role]?.map((section) => (
            <RecordEditor
              key={section.key}
              title={section.title}
              fields={section.fields}
              records={form.profileData[section.key] || []}
              onChange={(records) => updateProfileData(section.key, records)}
            />
          ))}
          {canJoinAsMentor && (
            <section
              className="profile-edit-subsection mentor-opt-in-editor"
              ref={mentorEditorRef}
            >
              <div className="mentor-opt-in-heading">
                <div>
                  <h3><UserRoundCheck size={16} /> Mentorship availability</h3>
                  <p>Choose whether you want to receive mentorship requests.</p>
                </div>
                <span className={mentorshipSettings.enabled ? 'is-joined' : undefined}>
                  {mentorshipSettings.enabled ? 'Joined' : 'Optional'}
                </span>
              </div>
              <label className="mentor-opt-in-toggle">
                <input
                  type="checkbox"
                  checked={Boolean(mentorshipSettings.enabled)}
                  onChange={(event) => updateMentorship('enabled', event.target.checked)}
                />
                <span className="mentor-opt-in-copy">
                  <strong>Join as a mentor</strong>
                  <small>Students can see your availability and send mentorship requests.</small>
                </span>
                <span className="mentor-switch" aria-hidden="true" />
              </label>
              {mentorshipSettings.enabled && (
                <>
                  <fieldset className="mentor-day-picker">
                    <legend>Weekly availability</legend>
                    <div className="mentor-day-options">
                      {MENTOR_DAYS.map((day) => (
                        <label key={day} className={mentorshipSettings.days.includes(day) ? 'is-selected' : undefined}>
                          <input
                            type="checkbox"
                            checked={mentorshipSettings.days.includes(day)}
                            onChange={() => toggleMentorDay(day)}
                          />
                          {day}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {mentorshipSettings.legacyFreeTime && (
                    <p className="profile-field-hint">
                      Saved availability: {mentorshipSettings.legacyFreeTime}. Choose a start and end time to update it.
                    </p>
                  )}
                  <div className="mentor-time-fields">
                    <label>
                      Fixed date
                      <input
                        type="date"
                        min={earliestFixedDate}
                        value={mentorshipSettings.fixedDate}
                        onChange={(event) => updateMentorship('fixedDate', event.target.value)}
                      />
                    </label>
                    <label>
                      From
                      <input
                        type="time"
                        step="60"
                        value={mentorshipSettings.startTime}
                        max={mentorshipSettings.endTime || undefined}
                        onChange={(event) => updateMentorship('startTime', event.target.value)}
                        required
                      />
                    </label>
                    <label>
                      Until
                      <input
                        type="time"
                        step="60"
                        value={mentorshipSettings.endTime}
                        min={mentorshipSettings.startTime || undefined}
                        onChange={(event) => updateMentorship('endTime', event.target.value)}
                        required
                      />
                    </label>
                  </div>
                  <div className="mentor-slot-settings">
                    <label>
                      Session length (min)
                      <input
                        type="number" min="5" max="60" required
                        value={mentorshipSettings.durationMinutes}
                        onChange={(event) => updateMentorship('durationMinutes', event.target.value)}
                      />
                    </label>
                    <ModePicker modes={Object.keys(modeLabels)} selected={mentorshipSettings.modes}
                      onChange={(modes) => updateMentorship('modes', modes)} />
                  </div>
                  <p className="profile-field-hint">
                    Choose weekly days, a fixed date, or both. Saving generates slots in Dhaka time.
                  </p>
                </>
              )}
            </section>
          )}
          <section className="profile-edit-subsection">
            <div className="profile-section-head"><h3>Interests</h3><span>{form.interests.length} selected</span></div>
            <label className="profile-interest-search"><Search size={15} /><input type="search" value={interestSearch} onChange={(event) => setInterestSearch(event.target.value)} placeholder="Search interests" aria-label="Search interests" /></label>
            <div className="profile-interest-groups">
              {Object.entries(INTEREST_GROUPS).map(([group, items]) => [group, items.filter((interest) => interest.toLowerCase().includes(interestSearch.trim().toLowerCase()))]).filter(([, items]) => items.length).map(([group, items]) => (
                <fieldset key={group}>
                  <legend>{group}</legend>
                  <div className="profile-interest-options">
                    {items.map((interest) => (
                      <label key={interest} className={form.interests.includes(interest) ? 'is-selected' : undefined}>
                        <input type="checkbox" checked={form.interests.includes(interest)} onChange={() => toggleInterest(interest)} />
                        {interest}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
            {interestSearch.trim() && !Object.values(INTEREST_GROUPS).flat().some((interest) => interest.toLowerCase().includes(interestSearch.trim().toLowerCase())) && <p className="profile-field-hint">No interests match that search.</p>}
          </section>
          <section className="profile-edit-subsection">
            <div className="profile-section-head"><h3>Skills</h3></div>
            <div className="profile-form-grid">
              {SKILL_FIELDS.map(([key, label]) => (
                <label key={key}>{label}<textarea value={form.profileData[key] || ''} onChange={(event) => updateProfileData(key, event.target.value)} maxLength={1000} rows={2} placeholder="Add items separated by commas" /></label>
              ))}
            </div>
          </section>
          <section className="profile-edit-subsection profile-privacy-settings">
            <div className="profile-section-head"><h3>Privacy settings</h3><span>Choose which contact details appear on your profile.</span></div>
            {[
              ['emailVisible', 'Show email'],
              ['phoneVisible', 'Show phone'],
              ['dateOfBirthVisible', 'Show date of birth'],
            ].map(([key, label]) => (
              <label className="profile-privacy-option" key={key}>
                <input type="checkbox" checked={Boolean(form.profileData[key])} onChange={(event) => updateProfileData(key, event.target.checked)} />
                {form.profileData[key] ? <Eye size={14} /> : <EyeOff size={14} />}
                {label}
              </label>
            ))}
          </section>
          {saveError && <p className="inline-error" role="alert">{saveError}</p>}
          <div className="profile-form-actions">
            <button type="button" className="button button--ghost button--sm" onClick={resetForm}>
              Cancel
            </button>
            <button className="button button--primary button--sm" type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </form>
      ) : (
        null
      )}

      {!editing && <>
      <section className="profile-section profile-detail-strip">
        <div><span className="profile-strip-icon"><BriefcaseBusiness size={14} /></span><small>Current status</small><strong>{profileData.currentStatus || roleLabel}</strong></div>
        <div><span className="profile-strip-icon"><GraduationCap size={14} /></span><small>{user.role === 'alumni' ? 'Study background' : 'Department'}</small><strong>{user.department || 'University of Dhaka'}{user.studyYear ? ` · ${user.studyYear}` : ''}</strong></div>
        {profileData.gender && <div><span className="profile-strip-icon"><BadgeCheck size={14} /></span><small>Gender</small><strong>{profileData.gender}</strong></div>}
        {user.location && <div><span className="profile-strip-icon"><MapPin size={14} /></span><small>Live in</small><strong>{user.location}</strong></div>}
        {profileData.currentOrganization && <div><span className="profile-strip-icon"><BriefcaseBusiness size={14} /></span><small>Works at</small><strong>{profileData.currentOrganization}</strong></div>}
        {profileData.experience && <div><span className="profile-strip-icon"><BadgeCheck size={14} /></span><small>Experience</small><strong>{profileData.experience}</strong></div>}
      </section>

      <section className="profile-section profile-interests-card">
        <div className="profile-section-head"><h2>Interests</h2><button type="button" className="profile-link-button" onClick={() => setEditing(true)}>Edit</button></div>
        {user.interests?.length ? (
          <div className="interest-chips">{user.interests.map((interest) => <span className="interest-chip" key={interest}>{interest}</span>)}</div>
        ) : <p className="profile-field-hint">Select interests to personalize your home feed.</p>}
      </section>

      <div className="profile-dashboard-grid">
        <aside className="profile-dashboard-left">
          <section className="profile-section">
            <div className="profile-section-head"><h2>About Me</h2><button type="button" className="profile-link-button" onClick={() => setEditing(true)}>Edit</button></div>
            <p className="profile-about">{user.about || 'Add a short introduction about your interests, work, and goals.'}</p>
            <div className="profile-about-details">
              {profileData.emailVisible && <span><MessageSquare size={13} />{user.email}</span>}
              {user.department && <span><GraduationCap size={13} />{user.department}</span>}
              {user.studyYear && <span><GraduationCap size={13} />Session {user.studyYear}</span>}
              {user.location && <span><MapPin size={13} />{user.location}</span>}
            </div>
          </section>
          <section className="profile-section profile-current-role">
            <div className="profile-section-head">
              <h2>{user.role === 'student' ? 'Current Education' : user.role === 'alumni' ? 'Current Work' : 'Current Academic Position'}</h2>
              <button type="button" className="profile-link-button" onClick={() => setEditing(true)}>Edit</button>
            </div>
            <div className="profile-role-summary">
              {user.role === 'student' && <strong>{profileData.degreeProgram || user.department || 'Add your degree / program'}</strong>}
              {user.role === 'alumni' && <strong>{profileData.currentDesignation || 'Add your current designation'}{profileData.currentOrganization ? ` · ${profileData.currentOrganization}` : ''}</strong>}
              {user.role === 'faculty' && <strong>{profileData.designation || 'Add your academic designation'}{profileData.facultyDepartment || user.department ? ` · ${profileData.facultyDepartment || user.department}` : ''}</strong>}
              <div className="profile-role-facts">
                {ROLE_FIELDS[user.role]?.map(([key, label]) => profileData[key] ? <span key={key}><small>{label}</small>{profileData[key]}</span> : null)}
              </div>
              {!ROLE_FIELDS[user.role]?.some(([key]) => profileData[key]) && <p className="profile-field-hint">Add current {user.role === 'student' ? 'study' : user.role === 'alumni' ? 'work' : 'academic'} information to complete your profile.</p>}
            </div>
          </section>
          {canJoinAsMentor && profileData.mentorship?.enabled && (
            <section className="profile-section profile-mentorship-summary">
              <div className="profile-section-head">
                <h2><UserRoundCheck size={16} /> Mentorship</h2>
                {onOpenMentorship && (
                  <button type="button" className="profile-link-button" onClick={onOpenMentorship}>
                    My sessions →
                  </button>
                )}
              </div>
              <dl className="profile-mentor-availability">
                <div>
                  <dt><CalendarDays size={14} /> Days and dates</dt>
                  <dd>{profileMentorshipDates.join(', ')}</dd>
                </div>
                <div>
                  <dt><Clock size={14} /> Free time</dt>
                  <dd>{formatMentorshipTimeRange(profileData.mentorship)}</dd>
                </div>
              </dl>
              <div className="profile-mentorship-actions">
                <button type="button" className="button button--primary button--sm" onClick={() => openMentorEditor()}>
                  <CalendarDays size={14} /> Edit availability
                </button>
              </div>
            </section>
          )}
          {HISTORY_SECTIONS[user.role]?.map((section) => (
            <HistoryList key={section.key} section={section} records={profileData[section.key] || []} expanded={Boolean(historyOpen[section.key])} onToggle={() => setHistoryOpen((current) => ({ ...current, [section.key]: !current[section.key] }))} />
          ))}
          <section className="profile-section profile-quick-stats">
            <div className="profile-section-head"><h2>Quick Stats</h2></div>
            <div className="profile-stats">
              <div><strong>{mine.length}</strong><span>Posts</span></div>
              <div><strong>{upvotes}</strong><span>Upvotes</span></div>
              <div><strong>{replies}</strong><span>Replies</span></div>
            </div>
          </section>
        </aside>

        <section className="profile-activity-section">
        <div className="feed-toolbar profile-activity-toolbar">
          <span className="feed-count">Personal Activity<strong>{activityPosts.length}</strong></span>
          <div className="profile-post-tabs" role="tablist" aria-label="Profile posts">
            {[
              ['all', 'All Posts'],
              ['liked', 'Liked'],
              ['saved', 'Saved'],
            ].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={activityTab === key} className={activityTab === key ? 'is-active' : undefined} onClick={() => setActivityTab(key)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <Composer user={user} defaultTag="General" onCreate={onCreate} />
        {activityPosts.length === 0 ? (
          <EmptyState
            icon={MessageSquare}
            title={term.trim() ? 'No matching posts' : activityTab === 'all' ? 'No posts yet' : `No ${activityTab} posts`}
            message={term.trim() ? `None of your posts match “${term.trim()}”.` : 'Share your first post or try another activity tab.'}
          />
        ) : (
          <div className="post-list">
            {activityPosts.map((post) => (
              <div className="profile-post-item" key={`${post.id}-${openThreadId === post.id ? 'open' : 'closed'}`}>
                {post.author?.id === user.id && (
                  <div className="profile-post-management">
                    {editingPostId === post.id ? (
                      <button type="button" className="profile-link-button" onClick={() => { setEditingPostId(null); setEditingPostBody('') }}>Cancel edit</button>
                    ) : (
                      <>
                        <button type="button" className="profile-link-button" onClick={() => { setEditingPostId(post.id); setEditingPostBody(post.body) }}><Pencil size={13} /> Edit post</button>
                        <button type="button" className="profile-link-button is-danger" onClick={() => onDeletePost(post.id)}><Trash2 size={13} /> Delete</button>
                      </>
                    )}
                  </div>
                )}
                {editingPostId === post.id ? (
                  <form className="profile-post-editor" onSubmit={saveEditedPost}>
                    <textarea value={editingPostBody} onChange={(event) => setEditingPostBody(event.target.value)} maxLength={600} rows={4} />
                    <div><span>{editingPostBody.length}/600</span><button className="button button--primary button--sm" type="submit" disabled={editingPostBody.trim().length < 3 && !post.media?.length}>Save post</button></div>
                  </form>
                ) : (
                  <PostCard
                    post={post}
                    user={user}
                    bookmarked={bookmarkedIds.includes(post.id)}
                    autoOpen={openThreadId === post.id}
                    onLike={onLike}
                    onComment={onComment}
                    onBookmark={onBookmark}
                    onShare={onShare}
                    onOpenTag={onOpenTag}
                    onOpenThreadChange={onOpenThreadChange}
                  />
                )}
              </div>
            ))}
          </div>
        )}
        </section>

        <aside className="profile-dashboard-right">
          <section className="profile-section profile-completion">
            <div className="profile-completion-copy">
              <div><strong>Profile completion</strong><span>{completion}%</span></div>
              <p>Almost there! Add your experience and skills to complete your profile.</p>
            </div>
            <div className="profile-progress"><span style={{ width: `${completion}%` }} /></div>
            {completion < 100 && <button type="button" className="profile-link-button" onClick={() => setEditing(true)}>Complete profile →</button>}
          </section>
          <section className="profile-section profile-skills-section">
            <div className="profile-section-head"><h2>Skills & Domains</h2><button type="button" className="profile-link-button" onClick={() => setEditing(true)}>Edit</button></div>
            <div className="profile-skill-groups">
              {SKILL_FIELDS.map(([key, label]) => {
                const skills = (profileData[key] || '').split(',').map((item) => item.trim()).filter(Boolean)
                return skills.length ? <div key={key}><h3>{label}</h3><div className="interest-chips">{skills.map((skill) => <span className="interest-chip" key={skill}>{skill}</span>)}</div></div> : null
              })}
              {!SKILL_FIELDS.some(([key]) => profileData[key]) && <p className="profile-field-hint">Add your skills and areas of expertise.</p>}
            </div>
          </section>
          {canJoinAsMentor && (
            <section className="profile-section profile-mentorship-controls">
              <div className="profile-section-head">
                <h2><UserRoundCheck size={16} /> Mentorship</h2>
                {profileData.mentorship?.enabled && (
                  <span className="profile-mentor-status">Joined</span>
                )}
              </div>
              {profileData.mentorship?.enabled ? (
                <>
                  <p>Your profile is listed in the mentorship directory.</p>
                  <dl className="profile-mentor-availability">
                    <div>
                      <dt><CalendarDays size={14} /> Days and dates</dt>
                      <dd>{profileMentorshipDates.join(', ')}</dd>
                    </div>
                    <div>
                      <dt><Clock size={14} /> Free time</dt>
                      <dd>{formatMentorshipTimeRange(profileData.mentorship)}</dd>
                    </div>
                  </dl>
                  <div className="profile-mentorship-actions">
                    <button
                      type="button"
                      className="profile-link-button"
                      onClick={() => openMentorEditor()}
                    >
                      Edit availability
                    </button>
                    <button
                      type="button"
                      className="profile-link-button is-danger"
                      disabled={mentorshipActionBusy}
                      onClick={leaveMentorship}
                    >
                      {mentorshipActionBusy ? 'Leaving…' : 'Leave as mentor'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>Share your availability and help students as a mentor.</p>
                  <button
                    type="button"
                    className="button button--primary button--sm profile-mentorship-join"
                    onClick={() => openMentorEditor(true)}
                  >
                    <UserRoundCheck size={14} /> Join as a mentor
                  </button>
                </>
              )}
              {mentorshipActionError && (
                <p className="inline-error" role="alert">{mentorshipActionError}</p>
              )}
            </section>
          )}

          {onOpenSettings && (
            <section className="profile-section">
              <button className="profile-link-button" type="button" onClick={onOpenSettings}>
                Account settings →
              </button>
            </section>
          )}
        </aside>
      </div>
      </>}

      <p className="profile-note">
        <ThumbsUp size={13} />
        Your posts appear here and in the campus feed.
      </p>
    </div>
  )
}
