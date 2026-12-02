import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { t } from '../i18n'
import { Avatar } from '../components/Avatar'
import { fetchMatches, subscribeToMatches, subscribeToMessages, type MatchSummary } from '../lib/chat'
import { ScreenSkeleton } from '../components/ui/Skeleton'
import { MessageCircle } from 'lucide-react'

/** Conversation list: same match data, chat-first presentation. */
export function Chat() {
  const [matches, setMatches] = useState<MatchSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    try {
      setMatches(await fetchMatches())
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // New matches and new messages both change the previews.
  useEffect(() => {
    const offMatches = subscribeToMatches(() => void load())
    const offMessages = subscribeToMessages(null, () => void load())
    return () => {
      offMatches()
      offMessages()
    }
  }, [load])

  if (loading) {
    return <ScreenSkeleton />
  }

  if (failed) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div>
          <p role="alert" className="text-sm text-red-600">
            {t('errors.load_failed')}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-bg"
          >
            {t('common.try_again')}
          </button>
        </div>
      </div>
    )
  }

  if (matches.length === 0) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div className="space-y-3">
          <MessageCircle aria-hidden className="mx-auto size-10 text-brand/70" />
          <h2 className="text-lg font-bold text-brand">{t('chat.empty_title')}</h2>
          <p className="text-sm text-ink/60">{t('chat.empty_body')}</p>
          <Link
            to="/discover"
            className="inline-block rounded-full bg-brand px-4 py-2 text-sm font-semibold text-bg"
          >
            {t('matches.go_discover')}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <ul className="divide-y divide-ink/5">
      {matches.map((match) => (
        <li key={match.matchId}>
          <Link
            to={`/chat/${match.matchId}`}
            className="flex items-center gap-3 px-4 py-3 active:bg-surface/60"
          >
            <Avatar profile={match.other} size={48} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-ink">{match.other.name}</p>
              <p className="truncate text-sm text-ink/60">
                {match.lastMessage?.body ?? t('chat.no_messages_yet')}
              </p>
            </div>
            {match.unread > 0 ? (
              <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-bg">
                {match.unread}
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  )
}
