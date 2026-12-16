import {
  BadgeCheck,
  Bell,
  CalendarDays,
  CalendarX,
  CheckCircle2,
  Hash,
  HeartHandshake,
  MessageCircle,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react'

// One place that knows how to present each notification kind: an icon, a
// tone for the icon badge, the sentence, and where clicking it should go:
// `href` (a #post-<id> link) when there is one item to open, else `view`.
export function describeNotification(n) {
  const p = n.payload || {}
  const actor = p.actorName
  switch (n.kind) {
    case 'group_invite':
      return {
        icon: Users,
        tone: 'purple',
        actor: actor || 'Someone',
        text: <>invited you to join <b>{p.groupName || 'a group'}</b></>,
        view: 'groups',
      }
    case 'group_invite_accepted':
      return {
        icon: UserCheck,
        tone: 'green',
        actor: actor || 'Someone',
        text: <>joined <b>{p.groupName || 'your group'}</b></>,
        view: 'groups',
      }
    case 'group_invite_declined':
      return {
        icon: UserX,
        tone: 'grey',
        actor: actor || 'Someone',
        text: <>declined your invitation to <b>{p.groupName || 'your group'}</b></>,
        view: 'groups',
      }
    case 'post_like':
      return {
        icon: HeartHandshake,
        tone: 'pink',
        actor: actor || 'Someone',
        text: <>liked your post</>,
        view: 'home',
        href: n.subjectId ? `#post-${n.subjectId}` : null,
      }
    case 'post_comment':
      return {
        icon: MessageCircle,
        tone: 'blue',
        actor: actor || 'Someone',
        text: <>replied to your post</>,
        view: 'home',
        href: n.subjectId ? `#post-${n.subjectId}` : null,
      }
    case 'tag_post':
      return {
        icon: Hash,
        tone: 'blue',
        actor: actor || 'Someone',
        text: <>posted in <b>#{p.tag || 'a tag you follow'}</b></>,
        view: 'home',
        href: n.subjectId ? `#post-${n.subjectId}` : null,
      }
    case 'event_going':
      return {
        icon: CalendarDays,
        tone: 'green',
        actor: actor || 'Someone',
        text: <>is going to <b>{p.title || 'your event'}</b></>,
        view: 'events',
        href: n.subjectId ? `#event-${n.subjectId}` : null,
      }
    case 'event_cancelled':
      return {
        icon: CalendarX,
        tone: 'grey',
        actor: actor || 'The organiser',
        text: <>cancelled <b>{p.title || 'an event'}</b></>,
        view: 'events',
      }
    case 'mentorship_request':
    case 'mentorship_slot_changed':
    case 'mentorship_withdrawn':
      return {
        icon: HeartHandshake,
        tone: 'purple',
        actor: actor || 'A student',
        text: n.kind === 'mentorship_request'
          ? <>sent you a mentorship request</>
          : n.kind === 'mentorship_slot_changed'
            ? <>changed the requested mentorship slot</>
            : <>withdrew their mentorship request</>,
        view: 'mentorship',
        href: '#mentorship-incoming',
      }
    case 'mentorship_response':
      return {
        icon: p.status === 'accepted' ? UserCheck : UserX,
        tone: p.status === 'accepted' ? 'green' : 'grey',
        actor: actor || 'Your mentor',
        text: <><b>{p.status || 'updated'}</b> your mentorship request</>,
        view: 'mentorship',
        href: p.status === 'accepted' ? '#mentorship-sessions' : null,
      }
    case 'mentorship_room_invite':
      return {
        icon: CalendarDays,
        tone: 'purple',
        actor: actor || 'A mentor',
        text: <>invited you to join a live mentorship room</>,
        href: n.subjectId ? `#mentorship-booking-${n.subjectId}` : '#mentorship-sessions',
      }
    case 'mentorship_booked':
    case 'mentorship_room_ready':
    case 'mentorship_reminder':
      return {
        icon: CalendarDays,
        tone: n.kind === 'mentorship_reminder' ? 'amber' : 'purple',
        text: n.kind === 'mentorship_booked'
          ? <>New mentorship booking for <b>{p.title}</b></>
          : n.kind === 'mentorship_room_ready'
            ? <>The room is ready for <b>{p.title}</b></>
            : <>Reminder for <b>{p.title}</b> at {new Date(p.startsAt).toLocaleTimeString(undefined, {
              hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Dhaka',
            })} Dhaka time</>,
        href: n.subjectId ? `#mentorship-booking-${n.subjectId}` : '#mentorship',
      }
    case 'help_new_question':
      return {
        icon: MessageCircle,
        tone: 'purple',
        actor: actor || 'Someone',
        text: <>asked a help question: <b>{p.title || 'New question'}</b></>,
        view: 'help',
      }
    case 'help_answer':
      return {
        icon: MessageCircle,
        tone: 'blue',
        actor: actor || 'An expert',
        text: <>answered <b>{p.title || 'your question'}</b></>,
        view: 'help',
      }
    case 'help_mentorship_offer':
      return {
        icon: HeartHandshake,
        tone: 'pink',
        actor: actor || 'An alumnus',
        text: <>offered mentorship on <b>{p.title || 'your question'}</b></>,
        view: 'help',
      }
    case 'help_solved':
      return {
        icon: CheckCircle2,
        tone: 'green',
        actor: actor || 'A student',
        text: <>marked your answer as solved</>,
        view: 'help',
      }
    case 'verification_update':
      return {
        icon: ShieldCheck,
        tone: p.status === 'verified' ? 'green' : 'amber',
        text: (
          <>
            Your account is now <b>{p.status}</b>
            {p.reason ? ` — ${p.reason}` : ''}
          </>
        ),
        view: 'profile',
      }
    case 'expertise_verification':
      return {
        icon: BadgeCheck,
        tone: p.status === 'verified' ? 'green' : 'amber',
        text: (
          <>
            Expertise tag <b>{p.status}</b>
            {p.reason ? ` — ${p.reason}` : ''}
          </>
        ),
        view: 'help',
      }
    default:
      return { icon: Bell, tone: 'grey', text: <>New campus update</>, view: null }
  }
}
