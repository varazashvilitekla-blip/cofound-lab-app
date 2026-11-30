import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { MessageCircle } from 'lucide-react'
import { t, type TranslationKey } from '../i18n'
import { Avatar } from '../components/Avatar'
import { fetchMatches, subscribeToMatches, type MatchStatus, type MatchSummary } from '../lib/chat'

const STATUS_KEY: Record<MatchStatus, TranslationKey> = {
  active: 'matches.status_active',
  partnership: 'matches.status_partnership',
  ended: 'matches.status_ended',
}

function preview(match: MatchSummary): string {
  return match.lastMessage?.body ?? t('matches.no_messages')
}

export function Matches() {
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

  useEffect(() => subscribeToMatches(() => void load()), [load])

  if (loading) {
    return (
      <div className="grid h-full place-items-center text-sm text-ink/50">{t('common.loading')}</div>
    )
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
          <h2 className="text-lg font-bold text-brand">{t('matches.empty_title')}</h2>
          <p className="text-sm text-ink/60">{t('matches.empty_body')}</p>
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
    <ul className="space-y-2 px-4 py-3">
      {matches.map((match) => (
        <li key={match.matchId}>
          <Link
            to={`/chat/${match.matchId}`}
            className="flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-card active:bg-surface/70"
          >
            <Avatar profile={match.other} size={56} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate font-semibold text-ink">{match.other.name}</p>
                <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand">
                  {t(STATUS_KEY[match.status])}
                </span>
              </div>
              <p className="truncate text-xs text-accent">{match.other.role}</p>
              <p className="mt-1 flex items-center gap-1 truncate text-xs text-ink/55">
                <MessageCircle aria-hidden className="size-3.5 shrink-0" />
                {preview(match)}
              </p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
