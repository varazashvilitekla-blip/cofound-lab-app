import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { AlertTriangle, ArrowLeft, CheckCircle2, Circle, Clock, FileText, Mic, Send, Sparkles, Square, Trash2, Upload, FolderOpen } from 'lucide-react'
import { t } from '../i18n'
import { supabase } from '../lib/supabase'
import {
  addTask,
  commentTask,
  confirmPlan,
  fetchRoom,
  fetchRoomMessages,
  fileLink,
  finishRoom,
  sendRoomMessage,
  subscribeRoom,
  updateTask,
  uploadRoomFile,
  deleteRoomFile,
  type RoomDetail,
  type RoomMessage,
  type RoomTask,
  type TaskStatus,
} from '../lib/room'
import { ScreenSkeleton } from '../components/ui/Skeleton'
import { Avatar } from '../components/Avatar'
import { displayName, formatShortDate, roomTitle } from '../lib/format'

type Tab = 'board' | 'chat' | 'ai' | 'files'

interface AiMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  voice?: boolean
}

const MAX_RECORD_SECONDS = 60

async function accessToken(): Promise<string | null> {
  const { data } = await supabase!.auth.getSession()
  return data.session?.access_token ?? null
}

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' })
}

function formatSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function Room() {
  const { roomId } = useParams<{ roomId: string }>()
  const navigate = useNavigate()

  const [room, setRoom] = useState<RoomDetail | null>(null)
  const [messages, setMessages] = useState<RoomMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('board')
  const memberOf = (id: string | null | undefined) => (id ? room?.members.find((member) => member.id === id) : undefined)
  const memberName = (id: string | null | undefined): string =>
    displayName(memberOf(id)?.name) || t('room.task_unassigned')
  const [busy, setBusy] = useState(false)
  const [me, setMe] = useState('')

  // task sheet
  const [openTask, setOpenTask] = useState<RoomTask | null>(null)
  const [newTask, setNewTask] = useState(false)
  const [taskTitle, setTaskTitle] = useState('')
  const [taskInstruction, setTaskInstruction] = useState('')
  const [taskDue, setTaskDue] = useState('')
  const [comment, setComment] = useState('')

  // plan
  const [planNote, setPlanNote] = useState('')
  const [planChange, setPlanChange] = useState('')

  // chat
  const [draft, setDraft] = useState('')

  // ai
  const [aiMessages, setAiMessages] = useState<AiMessage[]>([])
  const [aiDraft, setAiDraft] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  // files
  const [uploading, setUploading] = useState(false)

  const load = useCallback(async () => {
    if (!roomId) return
    try {
      const [detail, thread] = await Promise.all([fetchRoom(roomId), fetchRoomMessages(roomId)])
      setRoom(detail)
      setMessages(thread)
      setError(null)
    } catch {
      setError(t('room.load_failed'))
    } finally {
      setLoading(false)
    }
  }, [roomId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!supabase) return
    void supabase.auth.getUser().then(({ data }) => setMe(data.user?.id ?? ''))
  }, [])

  useEffect(() => {
    if (!roomId) return
    return subscribeRoom(roomId, () => {
      void load()
    })
  }, [roomId, load])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  async function guard(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    try {
      await action()
      await load()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  function errorText(err: unknown): string {
    const code = err instanceof Error ? err.message : ''
    const known: Record<string, string> = {
      upload_failed: t('room.upload_failed'),
      file_too_large: t('room.file_too_large'),
      file_failed: t('room.upload_failed'),
      not_uploader: t('room.file_not_uploader'),
      room_read_only: t('room.read_only_error'),
      file_delete_failed: t('room.file_delete_failed'),
    }
    return known[code] ?? t('room.action_failed')
  }

  /** Uploads must not depend on `busy`: a running action used to swallow the upload silently. */
  async function upload(file: File) {
    if (!room) return
    if (file.size > 25 * 1024 * 1024) {
      setError(t('room.file_too_large'))
      return
    }
    setUploading(true)
    setError('')
    try {
      await uploadRoomFile(room.id, file)
      await load()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setUploading(false)
    }
  }

  /* ------------------------------- agent calls ------------------------------ */

  async function design() {
    if (!roomId || busy) return
    setBusy(true)
    setError(null)
    try {
      const token = await accessToken()
      const response = await fetch('/api/rooms/design', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ sprint_id: roomId, note: planNote }),
      })
      const result = (await response.json().catch(() => ({}))) as { stored?: boolean; error?: string; issues?: string[] }
      if (!response.ok || result.stored === false) {
        console.warn('[design]', response.status, result.error ?? '', (result.issues ?? []).slice(0, 3))
        throw new Error(result.error === 'ai_rate_limited' ? 'rate' : 'design_failed')
      }
      setPlanNote('')
      await load()
    } catch (err) {
      setError(err instanceof Error && err.message === 'rate' ? t('room.plan_rate_limited') : t('room.plan_failed'))
    } finally {
      setBusy(false)
    }
  }

  async function changeIdea() {
    if (!roomId || busy || !planChange.trim()) return
    setBusy(true)
    setError(null)
    try {
      const token = await accessToken()
      const response = await fetch('/api/rooms/plan-change', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ sprint_id: roomId, instruction: planChange.trim() }),
      })
      if (response.status === 409) {
        setError(t('room.idea_limit'))
        return
      }
      if (!response.ok) throw new Error('change_failed')
      setPlanChange('')
      await load()
    } catch {
      setError(t('room.plan_failed'))
    } finally {
      setBusy(false)
    }
  }

  async function askAssistant(message: string, voice: { transcript: string; confidence: number; duration: number } | null) {
    if (!roomId) return
    const text = message.trim()
    if (!text && !voice) return
    const userText = voice ? voice.transcript : text
    setAiMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: userText, voice: Boolean(voice) },
    ])
    setAiDraft('')
    setAiBusy(true)
    setAiError(null)
    try {
      const token = await accessToken()
      const response = await fetch('/api/agents/project-assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ sprint_id: roomId, message: text, voice }),
      })
      if (!response.ok) throw new Error('ai_failed')
      const payload = (await response.json()) as { reply?: string; transcript?: string | null }
      const reply = (payload.reply ?? '').trim()
      setAiMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', text: reply || t('room.ai_empty_reply') },
      ])
    } catch {
      setAiError(t('room.ai_failed'))
    } finally {
      setAiBusy(false)
    }
  }

  /* --------------------------------- voice ---------------------------------- */

  async function startRecording() {
    if (recording || aiBusy) return
    setAiError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const preferred = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : ''
      const recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream)
      recorderRef.current = recorder
      chunksRef.current = []

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        const type = recorder.mimeType || preferred || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type })
        streamRef.current?.getTracks().forEach((track) => track.stop())
        streamRef.current = null
        setRecording(false)
        if (timerRef.current) clearInterval(timerRef.current)
        timerRef.current = null
        void transcribe(blob, type)
      }

      recorder.start()
      setRecording(true)
      setSeconds(0)
      timerRef.current = setInterval(() => {
        setSeconds((prev) => {
          if (prev + 1 >= MAX_RECORD_SECONDS) {
            recorderRef.current?.stop()
            return MAX_RECORD_SECONDS
          }
          return prev + 1
        })
      }, 1000)
    } catch {
      setAiError(t('room.mic_denied'))
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop()
    }
  }

  async function transcribe(blob: Blob, type: string) {
    if (!roomId || blob.size === 0) return
    setAiBusy(true)
    setAiError(null)
    try {
      const token = await accessToken()
      const contentType = type.split(';')[0]
      const response = await fetch(`/api/agents/transcribe?sprint=${encodeURIComponent(roomId)}`, {
        method: 'POST',
        headers: { 'content-type': contentType, authorization: `Bearer ${token}` },
        body: blob,
      })
      if (response.status === 401 || response.status === 403) {
        setAiError(t('room.voice_unauthorized'))
        return
      }
      if (!response.ok) {
        setAiError(t('room.voice_failed'))
        return
      }
      const result = (await response.json()) as {
        transcript?: string
        confidence?: number
        duration?: number
      }
      const transcript = (result.transcript ?? '').trim()
      const confidence = Number(result.confidence ?? 0)
      if (!transcript || confidence < 0.5) {
        setAiError(t('room.voice_empty'))
        return
      }
      setAiBusy(false)
      await askAssistant(transcript, {
        transcript,
        confidence,
        duration: Number(result.duration ?? 0),
      })
    } catch {
      setAiError(t('room.voice_failed'))
    } finally {
      setAiBusy(false)
    }
  }

  /* --------------------------------- render --------------------------------- */

  if (loading) {
    return <ScreenSkeleton rows={5} />
  }

  if (!room) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <div className="space-y-3">
          <p role="alert" className="text-sm text-ink/70">
            {error ?? t('room.load_failed')}
          </p>
          <Link to="/projects" className="text-sm font-semibold text-brand underline">
            {t('projects.title')}
          </Link>
        </div>
      </div>
    )
  }

  const planning = room.status === 'planning'
  const columns: { status: TaskStatus; label: string }[] = [
    { status: 'todo', label: t('room.col_todo') },
    { status: 'doing', label: t('room.col_doing') },
    { status: 'done', label: t('room.col_done') },
  ]
  const percent = room.progress.total > 0 ? Math.round((room.progress.done / room.progress.total) * 100) : 0
  const allDone = room.progress.total > 0 && room.progress.done === room.progress.total

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 border-b border-ink/5 px-2 py-2">
        <button
          type="button"
          aria-label={t('common.back')}
          onClick={() => navigate('/projects')}
          className="rounded-full p-2 text-brand active:bg-brand/5"
        >
          <ArrowLeft aria-hidden className="size-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{roomTitle(room.name, room.startDate, room.endDate)}</p>
          <p className="truncate text-xs text-ink/70">
            {room.status === 'review' || room.status === 'closed'
              ? t(room.status === 'closed' ? 'projects.status_closed' : 'projects.status_review')
              : t('room.days_left', { days: room.daysLeft })}{' '}
            · {room.members.map((member) => displayName(member.name)).join(' · ')}
          </p>
        </div>
        {room.readOnly ? (
          <span className="rounded-full bg-ink/10 px-2 py-1 text-[10px] font-semibold text-ink/60">
            {t('room.read_only')}
          </span>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <p role="alert" className="mx-4 mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        ) : null}

        {planning ? (
          <section className="space-y-3 px-4 py-4">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-brand">
              <Sparkles aria-hidden className="size-4" />
              {t('room.plan_title')}
            </h2>

            {room.plan ? (
              <>
                <p className="text-xs text-ink/70">{t('room.plan_hint')}</p>
                <ol className="space-y-2">
                  {room.plan.tasks.map((task, index) => (
                    <li key={`${task.title}-${index}`} className="rounded-2xl bg-surface p-3 shadow-card">
                      <p className="text-sm font-semibold text-ink">
                        {index + 1}. {task.title}
                      </p>
                      <p className="mt-1 text-xs text-ink/60">{task.instruction}</p>
                      <p className="mt-1 text-[11px] text-ink/70">
                        {memberName(task.owner)} · {formatShortDate(task.due_date)} · {task.hours} {t('room.hours_short')}
                      </p>
                    </li>
                  ))}
                </ol>

                {room.myPlanConfirmed ? (
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-accent">
                    <CheckCircle2 aria-hidden className="size-4" />
                    {room.planConfirmed.length >= 2 ? t('room.plan_confirmed') : t('room.plan_waiting')}
                  </p>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void guard(() => confirmPlan(room.id))}
                    className="w-full rounded-full bg-brand py-3 text-sm font-bold text-bg disabled:opacity-50"
                  >
                    {t('room.plan_confirm')}
                  </button>
                )}

                <div className="space-y-2 rounded-2xl bg-surface p-3 shadow-card">
                  <p className="text-xs font-semibold text-ink/60">{t('room.plan_change')}</p>
                  <textarea
                    value={planChange}
                    onChange={(event) => setPlanChange(event.target.value)}
                    placeholder={t('room.plan_change_placeholder')}
                    maxLength={1000}
                    rows={2}
                    className="w-full rounded-xl border border-ink/15 bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-brand"
                  />
                  <button
                    type="button"
                    disabled={busy || !planChange.trim()}
                    onClick={() => void changeIdea()}
                    className="w-full rounded-full border border-brand py-2 text-xs font-bold text-brand disabled:opacity-40"
                  >
                    {t('room.plan_change_send')}
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-2 rounded-2xl bg-surface p-4 shadow-card">
                <p className="text-xs text-ink/60">{t('room.design_hint')}</p>
                <textarea
                  value={planNote}
                  onChange={(event) => setPlanNote(event.target.value)}
                  placeholder={t('room.design_note')}
                  maxLength={1000}
                  rows={2}
                  className="w-full rounded-xl border border-ink/15 bg-bg px-3 py-2 text-sm text-ink outline-none focus:border-brand"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void design()}
                  className="w-full rounded-full bg-brand py-3 text-sm font-bold text-bg disabled:opacity-50"
                >
                  {busy ? t('room.designing') : t('room.design_cta')}
                </button>
              </div>
            )}
          </section>
        ) : (
          <>
            <section className="space-y-2 px-4 pt-3">
              <div className="flex items-center justify-between text-xs font-semibold text-ink/60">
                <span>{t('room.progress')}</span>
                <span>{percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-ink/10">
                <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${percent}%` }} />
              </div>
              <p className="text-[11px] text-ink/70">
                {t('room.progress_detail', {
                  done: room.progress.done,
                  doing: room.progress.doing,
                  overdue: room.progress.overdue,
                })}
              </p>
            </section>

            {(room.status === 'review' || room.status === 'closed' || room.daysLeft <= 0) && (
              <Link
                to={`/room/${room.id}/review`}
                className="mx-4 mt-3 flex items-center justify-between rounded-2xl border border-brand/40 bg-brand/5 px-4 py-3"
              >
                <span className="text-sm font-semibold text-brand">{t('room.review_cta')}</span>
                <span aria-hidden className="text-brand">→</span>
              </Link>
            )}

            {room.stressActive ? (
              <div className="mx-4 mt-3 flex items-start gap-2 rounded-2xl bg-amber-50 p-3">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <div>
                  <p className="text-xs font-bold text-amber-800">{t('room.stress_title')}</p>
                  <p className="mt-0.5 text-xs text-amber-700">
                    {t('room.stress_body', { days: room.daysLeft })}
                  </p>
                </div>
              </div>
            ) : null}

            <nav className="mx-4 mt-3 flex gap-1 rounded-full bg-ink/5 p-1">
              {(
                [
                  ['board', t('room.tab_board')],
                  ['ai', t('room.tab_ai')],
                  ['files', t('room.tab_files')],
                ] as [Tab, string][]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTab(value)}
                  aria-pressed={tab === value}
                  className={[
                    'flex-1 rounded-full py-1.5 text-xs font-bold transition',
                    tab === value ? 'bg-brand text-bg' : 'text-ink/60',
                  ].join(' ')}
                >
                  {label}
                </button>
              ))}
            </nav>

            {tab === 'board' ? (
              <section className="space-y-3 px-4 py-3">
                {columns.map((column) => {
                  const tasks = room.tasks.filter((task) => task.status === column.status)
                  return (
                    <div key={column.status} className="space-y-2">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-ink/70">
                        {column.label} ({tasks.length})
                      </h3>
                      {tasks.length === 0 ? (
                        <p className="text-[11px] text-ink/35">{t('room.no_tasks')}</p>
                      ) : (
                        tasks.map((task) => (
                          <button
                            key={task.id}
                            type="button"
                            onClick={() => setOpenTask(task)}
                            className="w-full rounded-2xl bg-surface p-3 text-left shadow-card active:bg-ink/5"
                          >
                            <p className="flex items-start gap-2 text-sm font-semibold text-ink">
                              {task.status === 'done' ? (
                                <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-accent" />
                              ) : (
                                <Circle aria-hidden className="mt-0.5 size-4 shrink-0 text-ink/25" />
                              )}
                              <span className="min-w-0 flex-1">{task.title}</span>
                            </p>
                            <p className="mt-1.5 flex items-center gap-2 text-xs text-ink/70">
                              <span className="flex min-w-0 items-center gap-1.5">
                                <Avatar profile={{ name: memberName(task.owner), photo_url: memberOf(task.owner)?.photo_url ?? null }} size={20} />
                                <span className="truncate font-medium">{memberName(task.owner)}</span>
                              </span>
                              {task.due_date ? (
                                <span className="flex shrink-0 items-center gap-0.5">
                                  <Clock aria-hidden className="size-3" />
                                  {formatShortDate(task.due_date)}
                                </span>
                              ) : null}
                              {task.comments.length > 0 ? (
                                <span>· {task.comments.length}</span>
                              ) : null}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  )
                })}

                {!room.readOnly ? (
                  <button
                    type="button"
                    onClick={() => setNewTask(true)}
                    className="w-full rounded-full border border-dashed border-brand/40 py-2.5 text-xs font-bold text-brand"
                  >
                    + {t('room.add_task')}
                  </button>
                ) : null}

                {allDone ? (
                  room.myFinished ? (
                    <p className="text-center text-xs font-semibold text-accent">{t('room.finished_wait')}</p>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void guard(() => finishRoom(room.id))}
                      className="w-full rounded-full bg-accent py-3 text-sm font-bold text-bg disabled:opacity-50"
                    >
                      {t('room.finish')}
                    </button>
                  )
                ) : null}
              </section>
            ) : null}

            {tab === 'chat' ? (
              <section className="space-y-2 px-4 py-3">
                {messages.length === 0 ? (
                  <p className="pt-6 text-center text-sm text-ink/70">{t('room.chat_empty')}</p>
                ) : (
                  messages.map((message) => {
                    const mine = message.sender === me
                    return (
                      <div key={message.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
                        <div
                          className={[
                            'max-w-[78%] rounded-2xl px-3 py-2 text-sm shadow-card',
                            mine ? 'bg-brand text-bg' : 'bg-surface text-ink',
                          ].join(' ')}
                        >
                          <p className="whitespace-pre-wrap break-words">{message.body}</p>
                          <p className={['mt-1 text-[10px]', mine ? 'text-bg/60' : 'text-ink/70'].join(' ')}>
                            {formatTime(message.createdAt)}
                          </p>
                        </div>
                      </div>
                    )
                  })
                )}
              </section>
            ) : null}

            {tab === 'ai' ? (
              <section className="space-y-2 px-4 py-3">
                {aiMessages.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 pt-6 text-center">
                    <Sparkles aria-hidden className="size-7 text-brand" />
                    <p className="text-sm text-ink/70">{t('room.ai_intro')}</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {[t('room.ai_chip_today'), t('room.ai_chip_status'), t('room.ai_chip_risk')].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          disabled={aiBusy}
                          onClick={() => void askAssistant(chip, null)}
                          className="rounded-full border border-brand/25 bg-surface px-3 py-1.5 text-xs font-semibold text-brand active:bg-brand/5 disabled:opacity-50"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  aiMessages.map((message) => (
                    <div
                      key={message.id}
                      className={message.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
                    >
                      <div
                        className={[
                          'max-w-[82%] rounded-2xl px-3 py-2 text-sm shadow-card',
                          message.role === 'user' ? 'bg-brand text-bg' : 'bg-surface text-ink',
                        ].join(' ')}
                      >
                        {message.voice ? (
                          <p
                            className={[
                              'mb-1 flex items-center gap-1 text-[10px] font-semibold',
                              message.role === 'user' ? 'text-bg/70' : 'text-ink/70',
                            ].join(' ')}
                          >
                            <Mic aria-hidden className="size-3" />
                            {t('room.voice_badge')}
                          </p>
                        ) : null}
                        <p className="whitespace-pre-wrap break-words">{message.text}</p>
                      </div>
                    </div>
                  ))
                )}
                {aiBusy ? <p className="text-xs text-ink/70">{t('room.ai_thinking')}</p> : null}
                {aiError ? (
                  <p role="alert" className="text-xs text-red-600">
                    {aiError}
                  </p>
                ) : null}
              </section>
            ) : null}

            {tab === 'files' ? (
              <section className="space-y-2 px-4 py-3">
                {room.files.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 pt-6 text-center">
                    <FolderOpen aria-hidden className="size-8 text-brand/70" />
                    <p className="text-sm font-semibold text-ink">{t('room.files_empty')}</p>
                    <p className="text-xs text-ink/70">{t('room.files_empty_hint')}</p>
                  </div>
                ) : (
                  room.files.map((file) => (
                    <div key={file.id} className="flex items-center gap-2 rounded-2xl bg-surface p-3 shadow-card">
                      <FileText aria-hidden className="size-4 shrink-0 text-ink/70" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">{file.name}</p>
                        <p className="text-[11px] text-ink/70">
                          {formatSize(file.size)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void openFile(file.path)}
                        className="rounded-full border border-ink/15 px-2 py-1 text-[11px] font-semibold text-ink/70"
                      >
                        {t('room.open_file')}
                      </button>
                      {!room.readOnly ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(t('room.file_delete_confirm', { name: file.name }))) {
                              void guard(() => deleteRoomFile(file.id))
                            }
                          }}
                          className="flex items-center gap-1 rounded-full border border-error/30 px-2 py-1 text-[11px] font-semibold text-error"
                        >
                          <Trash2 aria-hidden className="size-3" />
                          {t('room.file_delete_short')}
                        </button>
                      ) : null}
                    </div>
                  ))
                )}

                {!room.readOnly ? (
                  <label className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-dashed border-brand/40 py-2.5 text-xs font-bold text-brand">
                    <Upload aria-hidden className="size-3.5" />
                    {uploading ? t('room.uploading') : t('room.upload')}
                    <input
                      type="file"
                      className="hidden"
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        event.target.value = ''
                        if (!file) return
                        void upload(file)
                      }}
                    />
                  </label>
                ) : null}
              </section>
            ) : null}
          </>
        )}
      </div>

      {!planning && tab === 'chat' ? (
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            const body = draft.trim()
            if (!body || busy) return
            setDraft('')
            void guard(async () => {
              await sendRoomMessage(room.id, me, body)
            })
          }}
          className="flex items-end gap-2 border-t border-ink/5 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t('room.chat_placeholder')}
            aria-label={t('room.chat_placeholder')}
            maxLength={2000}
            className="min-w-0 flex-1 rounded-full border border-ink/15 bg-surface px-4 py-2.5 text-sm text-ink outline-none focus:border-brand"
          />
          <button
            type="submit"
            aria-label={t('room.send')}
            disabled={busy || draft.trim().length === 0}
            className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-bg disabled:opacity-40"
          >
            <Send aria-hidden className="size-5" />
          </button>
        </form>
      ) : null}

      {!planning && tab === 'ai' ? (
        <form
          onSubmit={(event: FormEvent) => {
            event.preventDefault()
            if (aiBusy) return
            void askAssistant(aiDraft, null)
          }}
          className="flex items-end gap-2 border-t border-ink/5 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          {recording ? (
            <button
              type="button"
              onClick={stopRecording}
              aria-label={t('room.stop')}
              className="relative grid size-10 shrink-0 place-items-center rounded-full bg-red-600 text-white"
            >
              <Square aria-hidden className="size-4" />
              <span className="absolute -top-1 -right-1 size-2.5 animate-pulse rounded-full bg-red-500 ring-2 ring-bg" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void startRecording()}
              aria-label={t('room.record')}
              disabled={aiBusy}
              className="grid size-10 shrink-0 place-items-center rounded-full border border-ink/15 text-brand disabled:opacity-40"
            >
              <Mic aria-hidden className="size-5" />
            </button>
          )}
          <input
            value={recording ? t('room.recording', { seconds }) : aiDraft}
            onChange={(event) => setAiDraft(event.target.value)}
            readOnly={recording}
            placeholder={t('room.ai_placeholder')}
            aria-label={t('room.ai_placeholder')}
            maxLength={4000}
            className="min-w-0 flex-1 rounded-full border border-ink/15 bg-surface px-4 py-2.5 text-sm text-ink outline-none focus:border-brand"
          />
          <button
            type="submit"
            aria-label={t('room.send')}
            disabled={aiBusy || aiDraft.trim().length === 0 || recording}
            className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-bg disabled:opacity-40"
          >
            <Send aria-hidden className="size-5" />
          </button>
        </form>
      ) : null}

      {/* task sheet */}
      {openTask ? (
        <div className="fixed inset-0 z-40 flex flex-col justify-end bg-ink/45">
          <button type="button" aria-label={t('common.close')} onClick={() => setOpenTask(null)} className="flex-1" />
          <div className="max-h-[85%] overflow-y-auto rounded-t-3xl bg-bg px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
            <h2 className="text-base font-bold text-brand">{openTask.title}</h2>
            {openTask.instruction ? (
              <p className="mt-2 text-sm text-ink/70">{openTask.instruction}</p>
            ) : null}
            <p className="mt-2 text-xs text-ink/70">
              <span className="inline-flex items-center gap-1.5">
                <Avatar profile={{ name: memberName(openTask.owner), photo_url: memberOf(openTask.owner)?.photo_url ?? null }} size={22} />
                {memberName(openTask.owner)}
              </span>
              {openTask.due_date ? ` · ${openTask.due_date}` : ''}
              {openTask.hours ? ` · ${openTask.hours} ${t('room.hours_short')}` : ''}
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              {(['todo', 'doing', 'done'] as TaskStatus[]).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() =>
                    void guard(async () => {
                      await updateTask(openTask.id, { status })
                      setOpenTask({ ...openTask, status })
                    })
                  }
                  aria-pressed={openTask.status === status}
                  className={[
                    'rounded-full px-3 py-1.5 text-xs font-semibold',
                    openTask.status === status ? 'bg-brand text-bg' : 'border border-ink/15 text-ink/60',
                  ].join(' ')}
                >
                  {status === 'todo' ? t('room.col_todo') : status === 'doing' ? t('room.col_doing') : t('room.col_done')}
                </button>
              ))}
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-xs font-semibold text-ink/60">{t('room.comments')}</p>
              {openTask.comments.length === 0 ? (
                <p className="text-[11px] text-ink/35">{t('room.no_comments')}</p>
              ) : (
                openTask.comments.map((item) => (
                  <div key={item.id} className="rounded-xl bg-surface px-3 py-2">
                    <p className="text-xs text-ink">{item.body}</p>
                    <p className="mt-0.5 text-[10px] text-ink/70">{formatTime(item.created_at)}</p>
                  </div>
                ))
              )}
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  const body = comment.trim()
                  if (!body) return
                  setComment('')
                  void guard(async () => {
                    await commentTask(openTask.id, body)
                  })
                }}
                className="flex gap-2"
              >
                <input
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder={t('room.comment_placeholder')}
                  className="min-w-0 flex-1 rounded-full border border-ink/15 bg-surface px-3 py-2 text-xs text-ink outline-none focus:border-brand"
                />
                <button
                  type="submit"
                  className="rounded-full bg-brand px-3 py-2 text-xs font-bold text-bg disabled:opacity-40"
                  disabled={!comment.trim()}
                >
                  {t('room.comment_send')}
                </button>
              </form>
            </div>

            <button
              type="button"
              onClick={() => setOpenTask(null)}
              className="mt-4 w-full rounded-full border border-ink/15 py-2.5 text-sm font-semibold text-ink/70"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      ) : null}

      {/* new task sheet */}
      {newTask ? (
        <div className="fixed inset-0 z-40 flex flex-col justify-end bg-ink/45">
          <button type="button" aria-label={t('common.close')} onClick={() => setNewTask(false)} className="flex-1" />
          <div className="rounded-t-3xl bg-bg px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
            <h2 className="text-base font-bold text-brand">{t('room.new_task')}</h2>
            <div className="mt-3 space-y-2">
              <input
                value={taskTitle}
                onChange={(event) => setTaskTitle(event.target.value)}
                placeholder={t('room.task_title')}
                maxLength={160}
                className="w-full rounded-xl border border-ink/15 bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand"
              />
              <textarea
                value={taskInstruction}
                onChange={(event) => setTaskInstruction(event.target.value)}
                placeholder={t('room.task_instruction')}
                rows={2}
                maxLength={1200}
                className="w-full rounded-xl border border-ink/15 bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand"
              />
              <input
                type="date"
                value={taskDue}
                onChange={(event) => setTaskDue(event.target.value)}
                aria-label={t('room.task_due')}
                className="w-full rounded-xl border border-ink/15 bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand"
              />
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => setNewTask(false)}
                className="flex-1 rounded-full border border-ink/15 py-2.5 text-sm font-semibold text-ink/70"
              >
                {t('room.cancel')}
              </button>
              <button
                type="button"
                disabled={busy || !taskTitle.trim()}
                onClick={() =>
                  void guard(async () => {
                    await addTask({
                      sprintId: room.id,
                      title: taskTitle,
                      instruction: taskInstruction,
                      due: taskDue || null,
                    })
                    setTaskTitle('')
                    setTaskInstruction('')
                    setTaskDue('')
                    setNewTask(false)
                  })
                }
                className="flex-1 rounded-full bg-brand py-2.5 text-sm font-bold text-bg disabled:opacity-40"
              >
                {t('room.save')}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

async function openFile(path: string) {
  const url = await fileLink(path)
  if (url) window.open(url, '_blank', 'noopener')
}
