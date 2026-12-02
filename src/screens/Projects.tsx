import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, Inbox, FolderKanban } from 'lucide-react'
import { t } from '../i18n'
import {
  fetchInvites,
  fetchRooms,
  respondInvite,
  type RoomInvite,
  type RoomSummary,
} from '../lib/room'
import { ScreenSkeleton } from '../components/ui/Skeleton'
import { roomTitle } from '../lib/format'

/** "პროექტები" tab: active trial projects + incoming invitations. */
export function Projects() {
  const [rooms, setRooms] = useState<RoomSummary[]>([])
  const [invites, setInvites] = useState<RoomInvite[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [roomList, inviteList] = await Promise.all([fetchRooms(), fetchInvites()])
      setRooms(roomList)
      // Only invitations addressed to me can be accepted or declined here.
      setInvites(inviteList.filter((invite) => invite.status === 'pending' && !invite.outgoing))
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

  async function respond(inviteId: string, accept: boolean) {
    setBusyId(inviteId)
    try {
      await respondInvite(inviteId, accept)
      await load()
    } catch {
      setFailed(true)
    } finally {
      setBusyId(null)
    }
  }

  if (loading) {
    return <ScreenSkeleton rows={3} />
  }

  return (
    <div className="space-y-4 px-4 py-4">
      <h1 className="text-xl font-bold text-brand">{t('projects.title')}</h1>

      {failed ? (
        <p role="alert" className="text-sm text-red-600">
          {t('projects.load_failed')}
        </p>
      ) : null}

      {invites.length > 0 ? (
        <section className="space-y-2">
          <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink/70">
            <Inbox aria-hidden className="size-3.5" />
            {t('projects.invites')}
          </h2>
          {invites.map((invite) => (
            <article key={invite.id} className="rounded-2xl bg-surface p-3 shadow-card">
              <p className="text-sm font-semibold text-ink">
                {t('invite.banner_title', { name: invite.fromName })}
              </p>
              <p className="mt-0.5 text-xs text-ink/70">
                {t('invite.banner_body', { days: invite.days, area: invite.area || '—' })}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => void respond(invite.id, true)}
                  disabled={busyId === invite.id}
                  className="flex-1 rounded-full bg-brand py-2 text-xs font-bold text-bg disabled:opacity-50"
                >
                  {t('invite.accept')}
                </button>
                <button
                  type="button"
                  onClick={() => void respond(invite.id, false)}
                  disabled={busyId === invite.id}
                  className="flex-1 rounded-full border border-ink/15 py-2 text-xs font-semibold text-ink/70 disabled:opacity-50"
                >
                  {t('invite.decline')}
                </button>
              </div>
            </article>
          ))}
        </section>
      ) : null}

      {rooms.length === 0 ? (
        <div className="rounded-2xl bg-surface p-5 text-center shadow-card">
          <FolderKanban aria-hidden className="mx-auto mb-2 size-9 text-brand/70" />
          <p className="text-sm font-semibold text-ink">{t('projects.empty')}</p>
          <p className="mt-1 text-xs text-ink/70">{t('projects.empty_hint')}</p>
          <Link to="/chat" className="mt-3 inline-block rounded-full bg-brand px-4 py-2 text-sm font-semibold text-bg">
            {t('projects.empty_cta')}
          </Link>
        </div>
      ) : (
        <section className="space-y-2">
          {rooms.map((room) => (
            <Link
              key={room.id}
              to={`/room/${room.id}`}
              className="flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-card active:bg-ink/5"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">
                  {roomTitle(room.name, room.startDate, room.endDate)}
                </p>
                <p className="mt-0.5 text-xs text-ink/70">
                  {t('projects.progress', { done: room.done, total: room.total })} ·{' '}
                  {room.status === 'review' || room.status === 'closed'
                    ? t(room.status === 'closed' ? 'projects.status_closed' : 'projects.status_review')
                    : room.status === 'planning'
                      ? t('projects.status_planning')
                      : t('room.days_left', { days: room.daysLeft })}
                </p>
                {room.stressActive ? (
                  <p className="mt-1 text-[11px] font-semibold text-red-600">
                    {t('room.stress_title')}
                  </p>
                ) : null}
              </div>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-ink/35" />
            </Link>
          ))}
        </section>
      )}
    </div>
  )
}
