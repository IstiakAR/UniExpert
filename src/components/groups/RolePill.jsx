import { ROLE_LABELS } from './roles'

export default function RolePill({ role }) {
  return <span className={`role-pill role-pill--${role}`}>{ROLE_LABELS[role] || role}</span>
}
