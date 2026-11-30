import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ChevronLeft, MoreVertical, Send } from 'lucide-react'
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
