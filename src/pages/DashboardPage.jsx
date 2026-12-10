import { useEffect, useEffectEvent, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { api } from '../lib/api'
import { promptReport } from '../lib/report'
import BookmarksView from '../components/dashboard/BookmarksView'
import FeedView from '../components/dashboard/FeedView'
import GroupsPage from '../components/groups/GroupsPage'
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
  const [view, setView] = useState(() => {
    const h = window.location.hash
    if (h === '#profile') return 'profile'
    if (/^#person-\d+$/.test(h)) return 'person'
    return 'home'
  })
  const [viewedPersonId, setViewedPersonId] = useState(() => {
    const m = /^#person-(\d+)$/.exec(window.location.hash)
    return m ? Number(m[1]) : null
  })
  const [followedTags, setFollowedTags] = useState([])
  const [stats, setStats] = useState(null)
  const [posts, setPosts] = useState([])
  const [hasMorePosts, setHasMorePosts] = useState(false)
  const [loadingMorePosts, setLoadingMorePosts] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [activeTagSlug, setActiveTagSlug] = useState('')
  const [domainFilterTag, setDomainFilterTag] = useState('')
  const [feedMode, setFeedMode] = useState('for-you')
  const [sort, setSort] = useState('new')
  const [openThreadId, setOpenThreadId] = useState(null)
  const [groupToOpen, setGroupToOpen] = useState(null)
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

  // Open a shared #post-<id> link. Posts beyond the loaded page are fetched
  // and added to the feed; a group post opens its group instead. `loaded`
  // defaults to the current feed; the first load passes its fresh page.
  const openSharedPost = useEffectEvent(async (id, loaded = posts) => {
    if (loaded.some((p) => p.id === id)) {
      focusPost(id)
      return
    }
    try {
      const { post } = await api.post(id)
      if (post.groupId) {
        setView('groups')
        setGroupToOpen(post.groupId)
        return
      }
      setPosts((prev) => (prev.some((p) => p.id === post.id) ? prev : [post, ...prev]))
      focusPost(post.id)
    } catch {
      setNotice('That post is no longer available.')
    }
  })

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
        const postMatch = /^#post-(\d+)$/.exec(window.location.hash)
        if (postMatch) openSharedPost(Number(postMatch[1]), postsData.posts || [])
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

  // A link pasted while the dashboard is already open.
  useEffect(() => {
    function onHashChange() {
      const match = /^#post-(\d+)$/.exec(window.location.hash)
      if (match) openSharedPost(Number(match[1]))
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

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

  function openView(next) {
    setView(next)
    if (next !== 'messages') setMessageTarget(null)
    if (next === 'profile') {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#profile`)
    } else if (window.location.hash === '#profile') {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    }
    setCategory('all')
    setOpenThreadId(null)
    setGroupToOpen(null)
  }

  function openGroup(id) {
    openView('groups')
    setGroupToOpen(id)
  }

  function messagePerson(person) {
    setMessageTarget(person)
    openView('messages')
  }

  function openPerson(personId) {
    if (!personId) return
    if (personId === profile.id) {
      openView('profile')
      return
    }
    setViewedPersonId(personId)
    setView('person')
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#person-${personId}`)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function openCategory(next) {
    setCategory(next)
    setDomainFilterTag('')
    setActiveTagSlug('')
    setView('home')
    setOpenThreadId(null)
  }

  function openTag(tag) {
    const clean = String(tag || '').trim().replace(/^#+/, '').toLowerCase()
    if (clean && !String(tag).includes(' ')) {
      setActiveTagSlug(clean)
      setView('tag')
      setOpenThreadId(null)
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    openCategory(categoryForTag(tag))
  }

  function openPost(post) {
    setView('home')
    setCategory('all')
    setOpenThreadId(post.id)
    window.requestAnimationFrame(() => {
      document
        .getElementById(`post-${post.id}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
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
  const basePosts =
    view === 'my-feed'
      ? posts.filter((post) => post.author?.id === user.id)
      : posts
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
        onOpenBookmarks={() => openView('bookmarks')}
        onSignOut={onSignOut}
      />

      <div
        className={
          view === 'mentorship' || view === 'messages'
            ? 'dash-shell dash-shell--wide'
            : 'dash-shell'
        }
      >
        <LeftSidebar
          user={profile}
          activeView={view}
          onView={openView}
          activeCategory={view === 'home' ? category : null}
          onCategory={openCategory}
          onSignOut={onSignOut}
        />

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
              postActions={postActions}
              user={profile}
              term={query}
              onMessage={messagePerson}
            />
          ) : view === 'messages' ? (
            <MessengerView
              user={profile}
              term={query}
              initialPerson={messageTarget}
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
              onClose={() => openView('home')}
              onMessage={messagePerson}
            />
          ) : view === 'people' ? (
            <PeopleView
              {...postActions}
              query={query}
              onMessage={messagePerson}
            />
          ) : view === 'groups' ? (
            <GroupsPage key={groupToOpen ?? 'list'} user={profile} term={query} initialGroupId={groupToOpen} />
          ) : view === 'tag' && activeTagSlug ? (
            <TagView
              key={activeTagSlug}
              {...postActions}
              slug={activeTagSlug}
              user={profile}
              term={query}
              onBack={() => openView('home')}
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
              onEmailChanged={(next) => next && setProfile(next)}
              onOpenMentorship={() => openView('mentorship')}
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
      <FloatingDock activeView={view} onView={openView} bookmarkCount={bookmarks.length} />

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
