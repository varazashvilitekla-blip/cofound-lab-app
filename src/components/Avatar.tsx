import type { Profile } from '../lib/profile'

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
  const letters = parts.map((part) => part[0]?.toUpperCase() ?? '').join('')
  return letters || '?'
}

/** Photo when available, otherwise a brand-colored initials disc. */
export function Avatar({
  profile,
  size = 52,
  className = '',
}: {
  profile: Pick<Profile, 'name' | 'photo_url'>
  size?: number
  className?: string
}) {
  const style = { width: size, height: size }

  if (profile.photo_url) {
    return (
      <img
        src={profile.photo_url}
        alt={profile.name}
        style={style}
        loading="lazy"
        className={`shrink-0 rounded-full bg-brand/10 object-cover ${className}`}
      />
    )
  }

  return (
    <span
      aria-hidden
      style={{ ...style, fontSize: Math.max(12, Math.round(size * 0.34)) }}
      className={`grid shrink-0 place-items-center rounded-full bg-brand font-semibold text-bg ${className}`}
    >
      {initials(profile.name)}
    </span>
  )
}
