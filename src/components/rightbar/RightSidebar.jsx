import { countLabel } from '../dashboard/shared'
import GroupsCard from './GroupsCard'
import MentorsCard from './MentorsCard'
import TrendingCard from './TrendingCard'
import './rightbar.css'

export default function RightSidebar({
  user,
  posts,
  stats,
  category,
  onOpenPost,
  onOpenGroups,
  onOpenGroup,
  onOpenMentorship,
}) {
  return (
    <aside className="discovery-sidebar" aria-label="Discover">
      <TrendingCard posts={posts} category={category} onOpenPost={onOpenPost} />
      <GroupsCard onOpenGroups={onOpenGroups} onOpenGroup={onOpenGroup} />
      <MentorsCard userId={user.id} onOpenMentorship={onOpenMentorship} />
      <p className="rail-footnote">
        {countLabel(stats?.posts ?? 0, 'post')} · {countLabel(stats?.students ?? 0, 'student')} · University of Dhaka
      </p>
    </aside>
  )
}
