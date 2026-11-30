import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { t, type TranslationKey } from '../i18n'
import {
  fetchNotifications,
  markAllNotificationsRead,
  type AppNotification,
} from '../lib/reviews'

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

  useEffect(() => {
    let alive = true
    fetchNotifications()
      .then((rows) => {
        if (alive) setItems(rows)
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

      {loading && <p className="px-4 pt-6 text-sm text-muted">{t('common.loading')}</p>}

      {!loading && failed && (
        <p className="px-4 pt-6 text-sm text-muted">{t('notifications.load_failed')}</p>
      )}

      {!loading && !failed && items.length === 0 && (
        <p className="px-4 pt-6 text-sm text-muted">{t('notifications.empty')}</p>
      )}

      <ul className="mt-4 space-y-2 px-4">
        {items.map((item) => {
          const sprintId = typeof item.payload?.sprint_id === 'string' ? item.payload.sprint_id : null
          const key = TEXT_KEYS[item.type] ?? 'notifications.unknown'
          const body = (
            <div className="flex items-start gap-3">
              <span
                aria-hidden
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.read_at ? 'bg-line' : 'bg-brand'}`}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{t(key as TranslationKey)}</span>
                <span className="mt-0.5 block text-xs text-muted">{timeLabel(item.created_at)}</span>
              </span>
            </div>
          )
          return (
            <li key={item.id} className="rounded-2xl border border-line bg-surface">
              {sprintId ? (
                <Link to={`/room/${sprintId}/review`} className="block px-4 py-3">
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
