import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ChevronLeft, MoreVertical, Send, Sparkles } from 'lucide-react'
import { t } from '../i18n'
import { Avatar } from '../components/Avatar'
import { SafetySheet } from '../components/discover/SafetySheet'
import { blockUser, reportUser } from '../lib/discover'
import {
  fetchMatches,
  fetchMessages,
  sendMessage,
  subscribeToMessages,
  type ChatMessage,
} from '../lib/chat'
import { useProfile } from '../context/ProfileProvider'
import { InviteSheet } from '../components/room/InviteSheet'
import { fetchInvites, fetchRooms, respondInvite, type RoomInvite } from '../lib/room'
import type { Profile } from '../lib/profile'

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' })
}

export function ChatThread() {
  const { matchId } = useParams<{ matchId: string }>()
  const { profile } = useProfile()
  const navigate = useNavigate()

  const [other, setOther] = useState<Profile | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [safetyOpen, setSafetyOpen] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invite, setInvite] = useState<RoomInvite | null>(null)
  const [inviteBusy, setInviteBusy] = useState(false)
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!matchId) return
    let cancelled = false
    void (async () => {
      try {
        const [list, thread] = await Promise.all([fetchMatches(), fetchMessages(matchId)])
        if (cancelled) return
        const found = list.find((item) => item.matchId === matchId)
        setOther(found?.other ?? null)
        setMessages(thread)
        setFailed(!found)
      } catch {
        if (!cancelled) setFailed(true)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [matchId])

  useEffect(() => {
    if (!matchId) return
    return subscribeToMessages(matchId, (message) => {
      setMessages((prev) => (prev.some((item) => item.id === message.id) ? prev : [...prev, message]))
    })
  }, [matchId])

  useEffect(() => {
    if (!matchId) return
    let cancelled = false
    void (async () => {
      try {
        const [list, rooms] = await Promise.all([fetchInvites(), fetchRooms().catch(() => [])])
        if (!cancelled) {
          setInvite(list.find((item) => item.matchId === matchId && item.status === 'pending') ?? null)
          // A match can only have one open trial project (room_invite_create raises room_exists).
          setActiveRoomId(rooms.find((room) => room.matchId === matchId && !['closed', 'finished', 'cancelled'].includes(room.status as string))?.id ?? null)
        }
      } catch {
        // The invitation strip is optional; a failure must not block the chat.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [matchId, inviteOpen])

  async function answerInvite(accept: boolean) {
    if (!invite || inviteBusy) return
    setInviteBusy(true)
    try {
      await respondInvite(invite.id, accept)
      setInvite(null)
      if (accept) navigate('/projects')
    } catch {
      setFailed(true)
    } finally {
      setInviteBusy(false)
    }
  }

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!matchId || !profile || sending) return
    const body = draft.trim()
    if (!body) return
    setDraft('')
    setSending(true)
    try {
      const message = await sendMessage(matchId, profile.id, body)
      setMessages((prev) => (prev.some((item) => item.id === message.id) ? prev : [...prev, message]))
    } catch {
      setDraft(body)
      setFailed(true)
    } finally {
      setSending(false)
    }
  }

  if (loading) {
    return (
      <div className="grid h-full place-items-center text-sm text-ink/50">{t('chat.loading')}</div>
    )
  }

  if (!other) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div className="space-y-3">
          <p role="alert" className="text-sm text-ink/70">
            {t('chat.load_failed')}
          </p>
          <Link to="/chat" className="text-sm font-semibold text-brand underline">
            {t('common.back')}
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-ink/5 px-2 py-2">
        <button
          type="button"
          aria-label={t('common.back')}
          onClick={() => navigate('/chat')}
          className="rounded-full p-2 text-brand active:bg-brand/5"
        >
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <Avatar profile={other} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{other.name}</p>
          <p className="truncate text-[11px] text-accent">{other.role}</p>
        </div>
        <button
          type="button"
          aria-label={t('discover.menu')}
          onClick={() => setSafetyOpen(true)}
          className="rounded-full p-2 text-ink/50 active:bg-ink/5"
        >
          <MoreVertical aria-hidden className="size-5" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {messages.length === 0 ? (
          <p className="pt-6 text-center text-sm text-ink/50">{t('chat.no_messages_yet')}</p>
        ) : null}

        {messages.map((message) => {
          const mine = message.sender === profile?.id
          return (
            <div key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
              <div
                className={[
                  'max-w-[78%] rounded-2xl px-3 py-2 text-sm shadow-card',
                  mine ? 'bg-brand text-bg' : 'bg-surface text-ink',
                ].join(' ')}
              >
                <p className="whitespace-pre-wrap break-words">{message.body}</p>
                <p className={['mt-1 text-[10px]', mine ? 'text-bg/60' : 'text-ink/45'].join(' ')}>
                  {formatTime(message.createdAt)}
                </p>
              </div>
            </div>
          )
        })}
        <div ref={endRef} />
      </div>

      {failed ? (
        <p role="alert" className="px-4 pb-1 text-center text-xs text-red-600">
          {t('chat.send_failed')}
        </p>
      ) : null}

      {activeRoomId ? (
        <div className="px-3 pb-1">
          <Link
            to={`/room/${activeRoomId}`}
            className="flex w-full items-center justify-center gap-1.5 rounded-full bg-brand py-2 text-xs font-bold text-bg"
          >
            <Sparkles aria-hidden className="size-3.5" />
            {t('invite.open_room')}
          </Link>
        </div>
      ) : invite?.outgoing ? (
        <p className="mx-3 mb-1 rounded-2xl bg-brand/5 p-3 text-center text-xs font-semibold text-ink/70">
          {t('invite.waiting')}
        </p>
      ) : invite ? (
        <div className="mx-3 mb-1 rounded-2xl bg-brand/5 p-3">
          <p className="text-xs font-semibold text-ink">
            {t('invite.banner_title', { name: invite.fromName })}
          </p>
          <p className="mt-0.5 text-[11px] text-ink/55">
            {t('invite.banner_body', { days: invite.days, area: invite.area || '—' })}
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => void answerInvite(true)}
              disabled={inviteBusy}
              className="flex-1 rounded-full bg-brand py-2 text-xs font-bold text-bg disabled:opacity-50"
            >
              {t('invite.accept')}
            </button>
            <button
              type="button"
              onClick={() => void answerInvite(false)}
              disabled={inviteBusy}
              className="flex-1 rounded-full border border-ink/15 py-2 text-xs font-semibold text-ink/70 disabled:opacity-50"
            >
              {t('invite.decline')}
            </button>
          </div>
        </div>
      ) : (
        <div className="px-3 pb-1">
          <button
            type="button"
            onClick={() => setInviteOpen(true)}
            className="flex w-full items-center justify-center gap-1.5 rounded-full border border-brand/30 py-2 text-xs font-bold text-brand active:bg-brand/5"
          >
            <Sparkles aria-hidden className="size-3.5" />
            {t('invite.cta')}
          </button>
        </div>
      )}

      <form
        onSubmit={(event) => void submit(event)}
        className="flex items-end gap-2 border-t border-ink/5 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('chat.placeholder')}
          aria-label={t('chat.placeholder')}
          maxLength={2000}
          className="min-w-0 flex-1 rounded-full border border-ink/15 bg-surface px-4 py-2.5 text-sm text-ink outline-none focus:border-brand"
        />
        <button
          type="submit"
          aria-label={t('chat.send')}
          disabled={sending || draft.trim().length === 0}
          className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-bg disabled:opacity-40"
        >
          <Send aria-hidden className="size-5" />
        </button>
      </form>

      <InviteSheet
        open={inviteOpen}
        matchId={matchId ?? ''}
        name={other.name}
        onClose={() => setInviteOpen(false)}
        onSent={() => {
          setInviteOpen(false)
          setFailed(false)
        }}
      />

      <SafetySheet
        open={safetyOpen}
        name={other.name}
        onClose={() => setSafetyOpen(false)}
        onReport={async (reason) => {
          await reportUser(other.id, reason)
          setSafetyOpen(false)
          navigate('/chat')
        }}
        onBlock={async () => {
          await blockUser(other.id)
          setSafetyOpen(false)
          navigate('/chat')
        }}
      />
    </div>
  )
}
