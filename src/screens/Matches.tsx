import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { MessageCircle, Star, HeartHandshake } from 'lucide-react'
import { t, type TranslationKey } from '../i18n'
import { Avatar } from '../components/Avatar'
import { MatchOverlay } from '../components/discover/MatchOverlay'
import { Button } from '../components/ui/Button'
import { useProfile } from '../context/ProfileProvider'
import { fetchMatches, subscribeToMatches, type MatchStatus, type MatchSummary } from '../lib/chat'
import {
  fetchIncomingInvitations,
  fetchSentInvitations,
  notifyInviteAccepted,
  respondInvitation,
  subscribeToInvitations,
  type Invitation,
} from '../lib/invitations'
import type { Profile } from '../lib/profile'
import { ScreenSkeleton } from '../components/ui/Skeleton'

const STATUS_KEY: Record<MatchStatus, TranslationKey> = {
  active: 'matches.status_active',
  partnership: 'matches.status_partnership',
  ended: 'matches.status_ended',
}

interface MatchState {
  matchId: string
  other: Profile
}

function preview(match: MatchSummary): string {
  return match.lastMessage?.body ?? t('matches.no_messages')
}

/** Whole days left before the invitation expires (never negative). */
function daysLeft(expiresAt: string): number {
  const end = new Date(expiresAt).getTime()
  if (!Number.isFinite(end)) return 0
  return Math.max(0, Math.ceil((end - Date.now()) / 86_400_000))
}

function invitationError(err: unknown): string {
  const code = err instanceof Error ? err.message : ''
  if (code.includes('invite_expired')) return t('matches.invite_expired')
  if (code.includes('invite_limit')) return t('discover.error_invite_limit')
  if (code.includes('invite_not_found')) return t('matches.invite_expired')
  if (code.includes('not_authenticated')) return t('discover.error_session')
  return t('matches.action_failed')
}

function Skills({ profile }: { profile: Profile }) {
  const skills = (profile.skills ?? []).slice(0, 3)
  if (skills.length === 0) return null
  return (
    <ul className="mt-1 flex flex-wrap gap-1">
      {skills.map((skill) => (
        <li
          key={skill}
          className="rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand"
        >
          {skill}
        </li>
      ))}
    </ul>
  )
}

export function Matches() {
  const { profile } = useProfile()

  const [matches, setMatches] = useState<MatchSummary[]>([])
  const [incoming, setIncoming] = useState<Invitation[]>([])
  const [sent, setSent] = useState<Invitation[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [match, setMatch] = useState<MatchState | null>(null)

  const load = useCallback(async () => {
    try {
      const [matchRows, incomingRows, sentRows] = await Promise.all([
        fetchMatches(),
        fetchIncomingInvitations(),
        fetchSentInvitations(),
      ])
      setMatches(matchRows)
      setIncoming(incomingRows)
      setSent(sentRows)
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

  // A new match or a freshly delivered invitation refreshes this tab live.
  useEffect(() => {
    const stopMatches = subscribeToMatches(() => void load())
    const stopInvites = subscribeToInvitations(() => void load())
    return () => {
      stopMatches()
      stopInvites()
    }
  }, [load])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function answer(invitation: Invitation, accept: boolean) {
    if (busyId) return
    setBusyId(invitation.inviteId)
    try {
      const outcome = await respondInvitation(invitation.inviteId, accept)
      if (outcome.matched && outcome.matchId) {
        setMatch({ matchId: outcome.matchId, other: outcome.other ?? invitation.other })
        void notifyInviteAccepted(invitation.inviteId)
      } else if (outcome.declined) {
        setToast(t('matches.declined'))
      }
      await load()
    } catch (err) {
      setToast(invitationError(err))
      await load()
    } finally {
      setBusyId(null)
    }
  }

  if (loading) {
    return <ScreenSkeleton />
  }

  if (failed && matches.length === 0 && incoming.length === 0 && sent.length === 0) {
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

  const empty = matches.length === 0 && incoming.length === 0 && sent.length === 0

  if (empty) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div className="space-y-3">
          <HeartHandshake aria-hidden className="mx-auto size-10 text-brand/70" />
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
    <div className="space-y-6 px-4 py-3 pb-24">
      {incoming.length > 0 ? (
        <section aria-labelledby="invitations-heading">
          <h2
            id="invitations-heading"
            className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-brand"
          >
            {t('matches.invitations_title')}
            <span className="rounded-full bg-brand px-1.5 py-0.5 text-[10px] text-bg">
              {incoming.length}
            </span>
          </h2>
          <p className="mt-1 text-xs text-ink/70">{t('matches.invitations_hint')}</p>

          <ul className="mt-2 space-y-2">
            {incoming.map((invitation) => (
              <li key={invitation.inviteId} className="rounded-2xl bg-surface p-3 shadow-card">
                <div className="flex items-start gap-3">
                  <Avatar profile={invitation.other} size={56} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-ink">{invitation.other.name}</p>
                    <p className="truncate text-xs text-accent">{invitation.other.role}</p>
                    <Skills profile={invitation.other} />
                    <p className="mt-1 text-[11px] text-ink/70">
                      {t('matches.expires_in', { days: daysLeft(invitation.expiresAt) })}
                    </p>
                  </div>
                  {invitation.action === 'super' ? (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand"
                      title={t('matches.super_note')}
                    >
                      <Star aria-hidden className="size-3" />
                      {t('matches.super_note')}
                    </span>
                  ) : null}
                </div>

                {invitation.note ? (
                  <p className="mt-2 rounded-xl bg-bg/70 px-3 py-2 text-xs italic text-ink/70">
                    {invitation.note}
                  </p>
                ) : null}

                <div className="mt-3 flex gap-2">
                  <Button
                    onClick={() => void answer(invitation, true)}
                    disabled={busyId === invitation.inviteId}
                  >
                    {t('matches.accept')}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void answer(invitation, false)}
                    disabled={busyId === invitation.inviteId}
                  >
                    {t('matches.decline')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {sent.length > 0 ? (
        <section aria-labelledby="sent-heading">
          <h2
            id="sent-heading"
            className="text-sm font-bold uppercase tracking-wide text-ink/70"
          >
            {t('matches.sent_title')}
          </h2>
          <ul className="mt-2 space-y-2">
            {sent.map((invitation) => (
              <li
                key={invitation.inviteId}
                className="flex items-center gap-3 rounded-2xl border border-ink/10 bg-surface/60 p-3"
              >
                <Avatar profile={invitation.other} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{invitation.other.name}</p>
                  <p className="truncate text-xs text-accent">{invitation.other.role}</p>
                </div>
                <span className="shrink-0 text-[11px] text-ink/70">
                  {t('matches.expires_in', { days: daysLeft(invitation.expiresAt) })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="matches-heading">
        {matches.length > 0 ? (
          <h2 id="matches-heading" className="text-sm font-bold uppercase tracking-wide text-ink/70">
            {t('matches.title')}
          </h2>
        ) : null}
        <ul className="mt-2 space-y-2">
          {matches.map((item) => (
            <li key={item.matchId}>
              <Link
                to={`/chat/${item.matchId}`}
                className="flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-card active:bg-surface/70"
              >
                <Avatar profile={item.other} size={56} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold text-ink">{item.other.name}</p>
                    <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand">
                      {t(STATUS_KEY[item.status])}
                    </span>
                  </div>
                  <p className="truncate text-xs text-accent">{item.other.role}</p>
                  <p className="mt-1 flex items-center gap-1 truncate text-xs text-ink/70">
                    <MessageCircle aria-hidden className="size-3.5 shrink-0" />
                    {preview(item)}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {toast ? (
        <div
          role="alert"
          aria-live="assertive"
          className="pointer-events-none fixed inset-x-4 bottom-24 z-30 mx-auto w-fit max-w-full rounded-full bg-ink px-4 py-2 text-center text-xs font-semibold text-bg shadow-card"
        >
          {toast}
        </div>
      ) : null}

      {match ? (
        <MatchOverlay
          me={profile}
          other={match.other}
          matchId={match.matchId}
          onClose={() => setMatch(null)}
        />
      ) : null}
    </div>
  )
}
