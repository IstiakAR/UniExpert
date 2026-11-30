import { avatarStyle, initials } from './shared'

export default function Avatar({ name, size = 'md' }) {
  return (
    <span
      className={`avatar avatar--${size}`}
      style={avatarStyle(name)}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}
