import { useRef, useState } from 'react'
import { BadgeCheck, Clock, MapPin } from 'lucide-react'
import { t } from '../../i18n'
import type { Profile } from '../../lib/profile'

export type CardSwipe = 'like' | 'pass'

const THRESHOLD = 110

/**
 * Draggable top card. Drag past the threshold (or let the parent's buttons call
 * `onSwipe`) to decide; the parent owns the actual swipe request.
 */
export function SwipeCard({
  profile,
  onSwipe,
  disabled = false,
}: {
  profile: Profile
  onSwipe: (action: CardSwipe) => void
  disabled?: boolean
}) {
  const [dx, setDx] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [leaving, setLeaving] = useState<CardSwipe | null>(null)
  const startX = useRef<number | null>(null)

  function fling(action: CardSwipe) {
    setLeaving(action)
    setDragging(false)
    setDx(action === 'like' ? 560 : -560)
    window.setTimeout(() => onSwipe(action), 190)
  }

  function handleUp() {
    if (startX.current === null) return
    startX.current = null
    setDragging(false)
    if (dx > THRESHOLD) fling('like')
    else if (dx < -THRESHOLD) fling('pass')
    else setDx(0)
  }

  const verdict = dx > 40 ? 'like' : dx < -40 ? 'pass' : null
  const sprints = profile.metrics?.sprints ?? 0

  return (
    <div
      style={{
        transform: `translate3d(${dx}px, ${Math.abs(dx) * 0.05}px, 0) rotate(${dx / 24}deg)`,
        transition: dragging || leaving ? 'none' : 'transform 200ms ease',
      }}
      className="absolute inset-0 touch-none"
    >
      <article
        aria-label={profile.name}
        onPointerDown={(event) => {
          if (disabled || leaving) return
          startX.current = event.clientX
          setDragging(true)
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (startX.current === null) return
          setDx(event.clientX - startX.current)
        }}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        className="relative flex h-full w-full flex-col overflow-hidden rounded-3xl bg-surface shadow-card"
      >
        <div className="relative h-1/2 shrink-0 bg-brand/10">
          {profile.photo_url ? (
            <img
              src={profile.photo_url}
              alt=""
              draggable={false}
              className="size-full object-cover"
            />
          ) : (
            <div className="grid size-full place-items-center bg-gradient-to-br from-brand to-brand-dark text-5xl font-bold text-bg">
              {profile.name.slice(0, 1).toUpperCase()}
            </div>
          )}

          {verdict ? (
            <span
              className={[
                'absolute top-4 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide shadow-card',
                verdict === 'like' ? 'left-4 bg-brand text-bg' : 'right-4 bg-accent text-bg',
              ].join(' ')}
            >
              {t(verdict === 'like' ? 'discover.like' : 'discover.pass')}
            </span>
          ) : null}
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-hidden p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-xl font-bold text-ink">{profile.name}</h2>
              <p className="truncate text-sm font-medium text-accent">{profile.role}</p>
            </div>
            {sprints > 0 ? (
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-brand/10 px-2 py-1 text-[11px] font-semibold text-brand">
                <BadgeCheck aria-hidden className="size-3.5" />
                {t('discover.sprints', { count: sprints })}
              </span>
            ) : null}
          </div>

          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink/60">
            {profile.city ? (
              <span className="inline-flex items-center gap-1">
                <MapPin aria-hidden className="size-3.5" />
                {profile.city}
              </span>
            ) : null}
            {profile.hours ? (
              <span className="inline-flex items-center gap-1">
                <Clock aria-hidden className="size-3.5" />
                {t('discover.hours_value', { hours: profile.hours })}
              </span>
            ) : null}
          </p>

          {profile.goal ? (
            <p className="inline-block rounded-full bg-accent/10 px-3 py-1 text-xs font-semibold text-accent">
              {profile.goal}
            </p>
          ) : null}

          {profile.bio ? (
            <p className="line-clamp-3 text-sm leading-relaxed text-ink/75">{profile.bio}</p>
          ) : null}

          {profile.skills.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5 pt-1">
              {profile.skills.slice(0, 6).map((skill) => (
                <li
                  key={skill}
                  className="rounded-full border border-brand/15 px-2 py-0.5 text-[11px] text-brand"
                >
                  {skill}
                </li>
              ))}
            </ul>
          ) : null}

          {profile.looking_for.length > 0 ? (
            <p className="truncate text-[11px] text-ink/70">
              {t('discover.looking_for')}: {profile.looking_for.join(' · ')}
            </p>
          ) : null}
        </div>
      </article>
    </div>
  )
}
