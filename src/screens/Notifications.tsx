import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { t, type TranslationKey } from '../i18n'
import { supabase } from '../lib/supabase'
import {
  fetchNotifications,
  markAllNotificationsRead,
  type AppNotification,
} from '../lib/reviews'
import { ScreenSkeleton } from '../components/ui/Skeleton'

/** Where tapping a notification should take the user. */
function destination(item: AppNotification): string | null {
  const payload = item.payload ?? {}
  const str = (key: string) => (typeof payload[key] === 'string' ? (payload[key] as string) : null)
  const sprintId = str('sprint_id')
  const matchId = str('match_id')
  switch (item.type) {
    case 'invite_received':
      return '/matches' // incoming invitations are listed at the top of Matches
    case 'match':
    case 'invite_accepted':
      return matchId ? `/chat/${matchId}` : '/matches'
    case 'invite':
    case 'invite_reminder':
      return matchId ? `/chat/${matchId}` : '/projects'
    case 'room_finished':
    case 'reviews_unlocked':
    case 'decision_result':
      return sprintId ? `/room/${sprintId}/review` : '/projects'
    default:
      return sprintId ? `/room/${sprintId}` : null
  }
}

const TEXT_KEYS: Record<string, string> = {
  match: 'notifications.type_match',
  invite_received: 'notifications.type_invite_received',
  invite_accepted: 'notifications.type_invite_accepted',
  room_finished: 'notifications.type_room_finished',
  reviews_unlocked: 'notifications.type_reviews_unlocked',
  decision_result: 'notifications.type_decision_result',
  invite: 'notifications.type_invite',
  invite_reminder: 'notifications.type_invite',
  task_reminder: 'notifications.type_task',
  stress_moment: 'notifications.type_stress',
  inactive_room: 'notifications.type_inactive',
}

function timeLabel(iso: string): string {
  const date = new Date(iso)
  return date.toLocaleDateString('ka-GE', { day: 'numeric', month: 'short' }) +
    ' · ' + date.toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' })
}

export function Notifications() {
  const { roomId } = useParams<{ roomId?: string }>()
  const [items, setItems] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [names, setNames] = useState<Record<string, string>>({})

  useEffect(() => {
    let alive = true
    fetchNotifications()
      .then(async (rows) => {
        if (!alive) return
        setItems(rows)
        // Show who the notification is about (sender of an invitation, new match, ...).
        const ids = [...new Set(rows.map((row) => row.payload?.user_id).filter((id): id is string => typeof id === 'string'))]
        if (ids.length > 0 && supabase) {
          const { data } = await supabase.from('profiles').select('id, name').in('id', ids)
          if (alive && data) setNames(Object.fromEntries(data.map((row) => [row.id as string, row.name as string])))
        }
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const unread = items.filter((item) => !item.read_at).length

  async function markAll() {
    try {
      await markAllNotificationsRead()
      setItems((rows) => rows.map((row) => ({ ...row, read_at: row.read_at ?? new Date().toISOString() })))
    } catch {
      setFailed(true)
    }
  }

  return (
    <div className="pb-24">
      <header className="flex items-center justify-between px-4 pt-4">
        <h1 className="text-xl font-bold">{t('nav.notifications')}</h1>
        {unread > 0 && (
          <button type="button" onClick={() => void markAll()} className="text-xs font-semibold text-brand">
            {t('notifications.mark_all')}
          </button>
        )}
      </header>

      {loading && <ScreenSkeleton rows={3} />}

      {!loading && failed && (
        <p className="px-4 pt-6 text-sm text-muted">{t('notifications.load_failed')}</p>
      )}

      {!loading && !failed && items.length === 0 && (
        <p className="px-4 pt-6 text-sm text-muted">{t('notifications.empty')}</p>
      )}

      <ul className="mt-4 space-y-2 px-4">
        {items.map((item) => {
          const target = destination(item)
          const who = typeof item.payload?.user_id === 'string' ? names[item.payload.user_id] : undefined
          const key = TEXT_KEYS[item.type] ?? 'notifications.unknown'
          const body = (
            <div className="flex items-start gap-3">
              <span
                aria-hidden
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.read_at ? 'bg-line' : 'bg-brand'}`}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{t(key as TranslationKey)}</span>
                {who && <span className="mt-0.5 block text-xs text-ink/70">{who}</span>}
                {item.type === 'invite_received' && (
                  <span className="mt-1 inline-block text-xs font-semibold text-brand">{t('notifications.open_invitations')}</span>
                )}
                <span className="mt-0.5 block text-xs text-muted">{timeLabel(item.created_at)}</span>
              </span>
            </div>
          )
          return (
            <li key={item.id} className="rounded-2xl border border-line bg-surface">
              {target ? (
                <Link to={target} className="block px-4 py-3">
                  {body}
                </Link>
              ) : (
                <div className="px-4 py-3">{body}</div>
              )}
            </li>
          )
        })}
      </ul>

      {roomId && <p className="px-4 pt-4 text-xs text-muted">{roomId}</p>}
    </div>
  )
}
