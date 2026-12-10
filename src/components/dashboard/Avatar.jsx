import { avatarStyle, initials } from './shared'

export default function Avatar({ name, photo, size = 'md' }) {
  return (
    <span
      className={`avatar avatar--${size}`}
      style={avatarStyle(name)}
      aria-hidden="true"
    >
      {photo ? <img src={photo} alt="" /> : initials(name)}
    </span>
  )
}
