import { useEffect, useEffectEvent, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { api } from '../lib/api'
import { promptReport } from '../lib/report'
import { historyDepth, pageHash, parseRoute } from '../lib/route'
import AccountSettings from '../components/dashboard/AccountSettings'
import ActivityView from '../components/dashboard/ActivityView'
import BookmarksView from '../components/dashboard/BookmarksView'
import FeedView from '../components/dashboard/FeedView'
import GroupsPage from '../components/groups/GroupsPage'
import EventsPage from '../components/events/EventsPage'
import HelpView from '../components/dashboard/HelpView'
import Header from '../components/dashboard/Header'
import LeftSidebar from '../components/dashboard/LeftSidebar'
import PeopleView from '../components/dashboard/PeopleView'
import MentorshipView from '../components/dashboard/MentorshipView'
import MessengerView from '../components/dashboard/MessengerView'
import MobileNav from '../components/dashboard/MobileNav'
import FloatingDock from '../components/dashboard/FloatingDock'
import ProfileView from '../components/dashboard/ProfileView'
import RightSidebar from '../components/rightbar/RightSidebar'
import TagView from '../components/dashboard/TagView'
import {
  CATEGORIES,
  categoryForTag,
  loadBookmarks,
  saveBookmarks,
} from '../components/dashboard/shared'
import './DashboardPage.css'

export default function DashboardPage({
  user,
  onSignOut,
  flash = '',
  onFlashHandled,
}) {
  const [profile, setProfile] = useState(user)
  // The page comes from the URL hash (see lib/route.js), so a reload or a
  // shared link opens the same page.
  const [initialRoute] = useState(() => parseRoute(window.location.hash))
  const [view, setView] = useState(() =>
    initialRoute.view === 'person' && initialRoute.personId === user.id ? 'profile' : initialRoute.view,
  )
  const [viewedPersonId, setViewedPersonId] = useState(initialRoute.personId ?? null)
  const [followedTags, setFollowedTags] = useState([])
  const [stats, setStats] = useState(null)
  const [posts, setPosts] = useState([])
  const [hasMorePosts, setHasMorePosts] = useState(false)
  const [loadingMorePosts, setLoadingMorePosts] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [activeTagSlug, setActiveTagSlug] = useState(initialRoute.tagSlug || '')
  const [domainFilterTag, setDomainFilterTag] = useState('')
  const [feedMode, setFeedMode] = useState('for-you')
  const [sort, setSort] = useState('new')
  const [openThreadId, setOpenThreadId] = useState(null)
  const [groupToOpen, setGroupToOpen] = useState(initialRoute.groupId ?? null)
  const [eventToOpen, setEventToOpen] = useState(initialRoute.eventId ?? null)
  const [mentorshipBooking, setMentorshipBooking] = useState(initialRoute.bookingId ?? null)
  const [mentorshipTab, setMentorshipTab] = useState(initialRoute.mentorshipTab)
  const [messageTarget, setMessageTarget] = useState(null)
  const [bookmarks, setBookmarks] = useState(() => loadBookmarks(user.id))
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(flash)
  const [reloadKey, setReloadKey] = useState(0)
  const [roleChangeRequest, setRoleChangeRequest] = useState(null)

  // The dashboard reads one step larger than the landing/login screens.
  useEffect(() => {
    document.documentElement.classList.add('dash-root')
    return () => document.documentElement.classList.remove('dash-root')
  }, [])

  // The flash message is only needed once; clear it upstream after mount so a
  // later navigation does not show it again.
  useEffect(() => {
    if (flash) onFlashHandled?.()
  }, [flash, onFlashHandled])

  function focusPost(id) {
    setView('home')
    setCategory('all')
    setOpenThreadId(id)
    window.setTimeout(() => {
      document.getElementById(`post-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
  }

  // Open a #post-<id> link. Posts beyond the loaded page are fetched and
  // added to the feed; a group post opens its group instead. `loaded`
  // defaults to the current feed; the first load passes its fresh page.
  async function openSharedPost(id, loaded = posts) {
    if (loaded.some((p) => p.id === id)) {
      focusPost(id)
      return
    }
    try {
      const { post } = await api.post(id)
      if (post.groupId) {
        go(`#group-${post.groupId}-post-${post.id}`, { replace: true })
        return
      }
      setPosts((prev) => (prev.some((p) => p.id === post.id) ? prev : [post, ...prev]))
      focusPost(post.id)
    } catch {
      setNotice('That post is no longer available.')
    }
  }

  // Show the page a route describes. Called for in-app navigation and when
  // the browser's Back/Forward buttons change the URL.
  function applyRoute(route) {
    const next = route.view === 'person' && route.personId === profile.id ? 'profile' : route.view
    setView(next)
    if (next === 'person') setViewedPersonId(route.personId)
    if (next === 'tag') setActiveTagSlug(route.tagSlug)
    setGroupToOpen(next === 'groups' ? route.groupId ?? null : null)
    setEventToOpen(next === 'events' ? route.eventId ?? null : null)
    setMentorshipBooking(next === 'mentorship' ? route.bookingId ?? null : null)
    setMentorshipTab(route.mentorshipTab)
    if (next !== 'messages') setMessageTarget(null)
    setOpenThreadId(null)
    if (next === 'home' && route.postId) openSharedPost(route.postId)
  }

  // Go to a page: add a browser history entry (or replace the current one)
  // and show it. `hash` is '' for the home feed.
  function go(hash, { replace = false } = {}) {
    const current = window.location.hash
    if (current !== hash) {
      const url = `${window.location.pathname}${window.location.search}${hash}`
      if (replace) {
        window.history.replaceState({ uxDepth: historyDepth() }, '', url)
      } else {
        window.history.pushState({ uxDepth: historyDepth() + 1 }, '', url)
      }
    }
    const route = parseRoute(hash)
    applyRoute(route)
    if (!route.postId) window.scrollTo({ top: 0 })
  }

  // In-app Back buttons: step back through history while it stays inside
  // the dashboard; otherwise (opened from a link) go to `fallback` instead
  // of leaving the site.
  function goBack(fallback = '') {
    if (historyDepth() > 0) window.history.back()
    else go(fallback, { replace: true })
  }

  const onRouteFromEffect = useEffectEvent((route, loaded) => {
    if (loaded && route.view === 'home' && route.postId) openSharedPost(route.postId, loaded)
    else applyRoute(route)
  })

  // Browser Back/Forward, and links pasted into the address bar.
  useEffect(() => {
    if (window.history.state?.uxDepth === undefined) {
      window.history.replaceState({ ...window.history.state, uxDepth: 0 }, '')
    }
    function onPopState() {
      onRouteFromEffect(parseRoute(window.location.hash))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([
      api.stats(),
      api.posts(),
      api.followedTags().catch(() => ({ slugs: [] })),
      api.bookmarks().catch(() => null),
    ])
      .then(([statsData, postsData, followedData, bookmarksData]) => {
        if (!alive) return
        setStats(statsData)
        setPosts(postsData.posts)
        setHasMorePosts(Boolean(postsData.hasMore))
        setFollowedTags(followedData?.slugs || [])
        if (bookmarksData?.postIds) setBookmarks(bookmarksData.postIds)
        const route = parseRoute(window.location.hash)
        if (route.view === 'home' && route.postId) onRouteFromEffect(route, postsData.posts || [])
      })
      .catch((err) => {
        if (alive) setError(err.message)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [reloadKey])

  useEffect(() => {
    if (view !== 'profile') return undefined
    let alive = true
    api.myRoleChangeRequest()
      .then((data) => { if (alive) setRoleChangeRequest(data.request) })
      .catch(() => { if (alive) setRoleChangeRequest(null) })
    return () => { alive = false }
  }, [view, profile.id])

  async function loadMorePosts() {
    if (loadingMorePosts || !hasMorePosts) return
    setLoadingMorePosts(true)
    try {
      const data = await api.posts(25, posts.length)
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id))
        const next = (data.posts || []).filter((p) => !seen.has(p.id))
        return [...prev, ...next]
      })
      setHasMorePosts(Boolean(data.hasMore))
    } catch (err) {
      setNotice(err.message)
    } finally {
      setLoadingMorePosts(false)
    }
  }

  function reload() {
    setLoading(true)
    setError('')
    setReloadKey((key) => key + 1)
  }

  useEffect(() => {
    saveBookmarks(user.id, bookmarks)
  }, [bookmarks, user.id])

  useEffect(() => {
    if (!notice) return undefined
    const timer = window.setTimeout(() => setNotice(''), 4200)
    return () => window.clearTimeout(timer)
  }, [notice])

  // `next` is a main page id ('home', 'groups', …) or a ready-made hash such
  // as '#post-9' (used by notifications).
  function openView(next) {
    setCategory('all')
    go(String(next).startsWith('#') ? next : pageHash(next))
  }

  function openGroup(id) {
    go(`#group-${id}`)
  }

  function openEvent(id) {
    go(`#event-${id}`)
  }

  function messagePerson(person) {
    setMessageTarget(person)
    go('#messages')
  }

  function openPerson(personId) {
    if (!personId) return
    go(personId === profile.id ? '#profile' : `#person-${personId}`)
  }

  function openCategory(next) {
    setCategory(next)
    setDomainFilterTag('')
    go('')
  }

  function openTag(tag) {
    const clean = String(tag || '').trim().replace(/^#+/, '').toLowerCase()
    const slug = clean.replace(/[^a-z0-9_-]/g, '').slice(0, 32)
    if (slug && !String(tag).includes(' ')) {
      go(`#tag-${slug}`)
      return
    }
    openCategory(categoryForTag(tag))
  }

  function openPost(post) {
    go(`#post-${post.id}`)
  }

  async function handleCreatePost(body, tag, media = [], domain = null, tags = []) {
    const data = await api.createPost(body, tag, media, domain, tags)
    setPosts(data.posts)
    setNotice('Your post is live in the University of Dhaka feed.')
  }

  async function handleSaveProfile(values) {
    try {
      const data = await api.updateProfile(values)
      setProfile(data.user)
      setNotice('Your profile has been updated.')
    } catch (err) {
      setNotice(err.message)
      throw err
    }
  }

  async function handleRoleChangeRequest(requestedRole, evidence) {
    const data = await api.createRoleChangeRequest(requestedRole, evidence)
    setRoleChangeRequest(data.request)
    setNotice('Your role change request was sent to the admin for review.')
  }

  async function handleEditPost(id, body) {
    const data = await api.editPost(id, body)
    setPosts(data.posts)
    setNotice('Your post has been updated.')
  }

  async function handleDeletePost(id) {
    if (!window.confirm('Delete this post?')) return
    try {
      const data = await api.deletePost(id)
      setPosts(data.posts)
      setNotice('Your post has been deleted.')
    } catch (err) {
      setNotice(err.message)
    }
  }

  async function handleShareProfile() {
    const link = `${window.location.origin}${window.location.pathname}#person-${profile.id}`
    try {
      await navigator.clipboard.writeText(link)
      setNotice('Profile link copied.')
    } catch {
      setNotice('Could not copy the profile link on this browser.')
    }
  }

  async function handleLike(id) {
    try {
      const data = await api.likePost(id)
      setPosts(data.posts)
      return data.posts
    } catch (err) {
      setNotice(err.message)
      return null
    }
  }

  async function handleComment(id, body) {
    const data = await api.createComment(id, body)
    setPosts((prev) =>
      prev.map((post) =>
        post.id === id ? { ...post, commentCount: data.comments.length } : post,
      ),
    )
    return data.comments
  }

  // targetType: 'post' | 'comment' | 'user' | 'group'
  async function handleReport(targetType, targetId) {
    const message = await promptReport(targetType, targetId)
    if (message) setNotice(message)
  }

  async function handleBookmark(id) {
    const wasSaved = bookmarks.includes(id)
    setBookmarks((prev) => (wasSaved ? prev.filter((item) => item !== id) : [id, ...prev]))
    setNotice(wasSaved ? 'Removed from bookmarks.' : 'Saved to bookmarks.')
    try {
      const data = await api.toggleBookmark(id)
      if (Array.isArray(data?.postIds)) setBookmarks(data.postIds)
    } catch (err) {
      setBookmarks((prev) => (wasSaved ? [id, ...prev] : prev.filter((item) => item !== id)))
      setNotice(err.message)
    }
  }

  async function handleShare(post) {
    const link = `${window.location.origin}${window.location.pathname}#post-${post.id}`
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link)
      } else {
        const field = document.createElement('textarea')
        field.value = link
        field.style.position = 'fixed'
        field.style.opacity = '0'
        document.body.appendChild(field)
        field.select()
        document.execCommand('copy')
        field.remove()
      }
      setNotice('Link to post copied.')
    } catch {
      setNotice('Could not copy the link on this browser.')
    }
  }

  const needle = query.trim().toLowerCase()
  const basePosts = posts
  const activeCategory = CATEGORIES.find((item) => item.id === category)
  const allowedTags = activeCategory?.tags ?? null
  const allowedHashtags = activeCategory?.hashtags ?? []
  const feedPosts = basePosts.filter(
    (post) =>
      (category === 'all' ||
        post.domain === category ||
        (post.tags || []).some((t) => allowedHashtags.includes(t)) ||
        (!post.domain && (!allowedTags || allowedTags.includes(post.tag || 'General')))) &&
      (!needle ||
        [post.body, post.author?.name, post.tag, ...(post.tags || [])]
          .filter(Boolean)
          .some((field) => field.toLowerCase().includes(needle))),
  )

  const interests = profile.interests || []
  const interestFeedActive =
    view === 'home' && category === 'all' && feedMode === 'for-you' && (interests.length > 0 || followedTags.length > 0)
  const interestFeedPosts = feedPosts

  const searchPlaceholder =
    view === 'groups'
      ? 'Search categories'
      : view === 'events'
        ? 'Search events by title, place, or organiser'
      : view === 'bookmarks'
        ? 'Search saved posts'
        : view === 'people'
          ? 'Search by name, department, university, or workplace'
        : view === 'mentorship'
          ? 'Search mentors by name, skill, campus…'
          : view === 'messages'
            ? 'Search messages'
            : view === 'my-feed' || view === 'profile'
              ? 'Search your posts'
              : 'Search posts, categories, mentors…'

  const postActions = {
    user,
    bookmarkedIds: bookmarks,
    openThreadId,
    onLike: handleLike,
    onComment: handleComment,
    onBookmark: handleBookmark,
    onShare: handleShare,
    onOpenTag: openTag,
    onOpenPerson: openPerson,
    onReport: handleReport,
    onOpenThreadChange: setOpenThreadId,
  }

  return (
    <div className="dash">
      <Header
        user={user}
        query={query}
        onQuery={setQuery}
        placeholder={searchPlaceholder}
        activeCategory={
          view === 'home' ? category : null
        }
        onCategory={openCategory}
        onOpenHome={() => {
          setQuery('')
          openView('home')
        }}
        onNavigate={openView}
        onOpenPost={openPost}
        onOpenTag={openTag}
        onOpenPerson={openPerson}
        onOpenProfile={() => openView('profile')}
        onOpenSettings={() => openView('settings')}
        onOpenMessages={() => openView('messages')}
        onSignOut={onSignOut}
        activeView={view}
      />

      <div
        className={
          view === 'messages'
            ? 'dash-shell dash-shell--messenger'
            : view === 'mentorship'
              ? 'dash-shell dash-shell--wide'
              : 'dash-shell'
        }
      >
        {view !== 'messages' && (
          <LeftSidebar
            activeView={view}
            onView={openView}
          />
        )}

        <main className="dash-main">
          {error && (
            <div className="alert" role="alert">
              <span>{error}</span>
              <button
                type="button"
                onClick={reload}
              >
                <RefreshCw size={14} />
                Try again
              </button>
            </div>
          )}

          {view === 'mentorship' ? (
            <MentorshipView
              key={mentorshipBooking ?? mentorshipTab ?? 'mentorship'}
              bookingId={mentorshipBooking}
              initialTab={mentorshipTab}
              postActions={postActions}
              user={profile}
              term={query}
              onMessage={messagePerson}
            />
          ) : view === 'settings' ? (
            <div className="content-column">
              <section className="page-head"><h1>Settings</h1></section>
              <section className="profile-section account-security-panel" aria-labelledby="account-security-title">
                <div className="profile-section-head">
                  <h2 id="account-security-title">Account Security</h2>
                </div>
                <AccountSettings user={profile} onEmailChanged={(next) => next && setProfile(next)} />
              </section>
            </div>
          ) : view === 'messages' ? (
            <MessengerView
              user={profile}
              term={query}
              initialPerson={messageTarget}
              onOpenPerson={openPerson}
            />
          ) : loading ? (
            <div className="loading-state">
              <span className="spinner" />
              Loading your campus feed…
            </div>
          ) : view === 'help' ? (
            <HelpView term={query} />
          ) : view === 'person' && viewedPersonId ? (
            <PeopleView
              key={`person-${viewedPersonId}`}
              {...postActions}
              query={query}
              initialPersonId={viewedPersonId}
              profileOnly
              onClose={() => goBack('#people')}
              onMessage={messagePerson}
            />
          ) : view === 'people' ? (
            <PeopleView
              {...postActions}
              query={query}
              onMessage={messagePerson}
            />
          ) : view === 'groups' ? (
            <GroupsPage
              user={profile}
              term={query}
              openGroupId={groupToOpen}
              onOpenGroup={openGroup}
              onOpenEvent={openEvent}
              onBack={() => goBack('#groups')}
            />
          ) : view === 'events' ? (
            <EventsPage
              user={profile}
              term={query}
              openEventId={eventToOpen}
              onOpenEvent={openEvent}
              onOpenPerson={openPerson}
              onOpenGroup={openGroup}
              onBack={() => goBack('#events')}
            />
          ) : view === 'tag' && activeTagSlug ? (
            <TagView
              key={activeTagSlug}
              {...postActions}
              slug={activeTagSlug}
              user={profile}
              term={query}
              onBack={() => goBack('')}
            />
          ) : view === 'my-feed' ? (
            <ActivityView
              {...postActions}
              user={profile}
              term={query}
              onCreate={handleCreatePost}
            />
          ) : view === 'bookmarks' ? (
            <BookmarksView
              {...postActions}
              posts={posts}
              term={query}
              onBrowse={() => openView('home')}
            />
          ) : view === 'profile' ? (
            <ProfileView
              {...postActions}
              user={profile}
              posts={posts}
              term={query}
              onSaveProfile={handleSaveProfile}
              onRequestRoleChange={handleRoleChangeRequest}
              roleChangeRequest={roleChangeRequest}
              onShareProfile={handleShareProfile}
              onOpenSettings={() => openView('settings')}
              onOpenMentorship={() => openView('#mentorship-sessions')}
              onLinkGoogle={() => window.location.assign('/api/auth/google/start')}
              googleLinked={Boolean(profile.googleLinked)}
              onCreate={handleCreatePost}
              onEditPost={handleEditPost}
              onDeletePost={handleDeletePost}
            />
          ) : (
            <FeedView
              {...postActions}
              posts={interestFeedPosts}
              user={profile}
              term={query}
              view={view}
              category={category}
              selectedTag={domainFilterTag}
              onSelectTag={setDomainFilterTag}
              feedMode={feedMode}
              onFeedMode={setFeedMode}
              interests={interestFeedActive ? interests : []}
              followedTags={interestFeedActive ? followedTags : []}
              sort={sort}
              hasMore={hasMorePosts}
              loadingMore={loadingMorePosts}
              onLoadMore={loadMorePosts}
              onSort={setSort}
              onCreate={handleCreatePost}
            />
          )}
        </main>

        {view !== 'mentorship' && view !== 'messages' && (
          <RightSidebar
            user={profile}
            posts={posts}
            stats={stats}
            category={view === 'home' ? category : null}
            onOpenPost={openPost}
            onOpenGroups={() => openView('groups')}
            onOpenGroup={openGroup}
            onOpenMentorship={() => openView('mentorship')}
          />
        )}
      </div>

      <MobileNav activeView={view} onView={openView} user={profile} />
      {view !== 'messages' && (
        <FloatingDock activeView={view} onView={openView} bookmarkCount={bookmarks.length} />
      )}

      {notice && (
        <div className="toast" role="status">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice('')}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  )
}
