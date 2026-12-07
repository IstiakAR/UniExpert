// Window events that keep the groups page and the notification bell in step
// when one of them answers an invitation.
export const GROUPS_CHANGED = 'uniexpert:groups-changed'
export const NOTIFICATIONS_CHANGED = 'uniexpert:notifications-changed'

export function announce(eventName) {
  window.dispatchEvent(new Event(eventName))
}
