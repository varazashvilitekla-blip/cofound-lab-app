import { useRef, useState } from 'react'
import { Loader2, Paperclip, Send, Sparkles, X } from 'lucide-react'
import { AgentError, askProfileAssistant, confirmProfileSave, type PendingConfirmation } from '../../lib/agent'
import { extractPdfText } from '../../lib/pdf'
import type { Profile } from '../../lib/profile'
import type { ProfileDraft } from '../../../shared/profile-schema'
import { t, type TranslationKey } from '../../i18n'
import { errorText } from './fields'

interface ChatEntry {
  role: 'user' | 'assistant'
  text: string
}

const ERROR_TEXT: Record<string, TranslationKey> = {
  ai_not_configured: 'agent.not_configured',
  ai_rate_limited: 'agent.rate_limited',
  rate_limited: 'agent.rate_limited',
  unauthorized: 'agent.unauthorized',
  invalid_input: 'agent.error',
  confirmation_expired: 'agent.expired',
  agent_failed: 'agent.error',
  network: 'agent.error',
}

export function ProfileAssistant({
  open,
  onClose,
  draft,
  onApply,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  draft: ProfileDraft
  onApply: (draft: ProfileDraft) => void
  onSaved: (profile: Profile) => void
}) {
  const [entries, setEntries] = useState<ChatEntry[]>([])
  const [threadId, setThreadId] = useState<string | null>(null)
  const [cvText, setCvText] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pending, setPending] = useState<PendingConfirmation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  if (!open) return null

  const run = async (text: string, cv: string) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    setEntries((prev) => [...prev, { role: 'user', text: text || t('agent.cv_sent') }])
    try {
      const reply = await askProfileAssistant({ message: text, cvText: cv, draft, threadId })
      setThreadId(reply.thread_id)
      setEntries((prev) => [...prev, { role: 'assistant', text: reply.reply }])
      onApply(reply.draft)
      setPending(reply.pending)
      setCvText('')
      setMessage('')
    } catch (cause) {
      const code = cause instanceof AgentError ? cause.code : 'agent_failed'
      setError(t(ERROR_TEXT[code] ?? 'agent.error'))
    } finally {
      setBusy(false)
    }
  }

  const onPickPdf = async (file: File | undefined) => {
    if (!file) return
    setPdfBusy(true)
    setError(null)
    try {
      const text = await extractPdfText(file)
      if (!text) {
        setError(t('agent.pdf_empty'))
        return
      }
      setCvText(text)
      setNotice(t('agent.pdf_ready'))
    } catch (cause) {
      const code = (cause as Error).message
      setError(code === 'pdf_too_large' ? t('agent.pdf_too_large') : t('agent.pdf_empty'))
    } finally {
      setPdfBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const approve = async () => {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      const profile = await confirmProfileSave(pending.token)
      setPending(null)
      setEntries((prev) => [...prev, { role: 'assistant', text: t('agent.saved') }])
      onSaved(profile)
    } catch (cause) {
      const code = cause instanceof AgentError ? cause.code : 'agent_failed'
      setPending(null)
      setError(t(ERROR_TEXT[code] ?? 'agent.error'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('agent.title')}
        className="flex max-h-[92vh] w-full max-w-md flex-col rounded-t-3xl bg-bg shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-brand/10 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="size-5 text-brand" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink">{t('agent.title')}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="grid size-9 place-items-center rounded-full text-muted active:bg-brand/5"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          <p className="rounded-2xl bg-brand/5 px-3 py-2 text-xs leading-relaxed text-muted">
            {t('agent.intro')}
          </p>

          {entries.length === 0 ? (
            <div className="space-y-3">
              <label className="block text-sm font-medium text-ink" htmlFor="cv-text">
                {t('agent.cv_label')}
              </label>
              <textarea
                id="cv-text"
                value={cvText}
                onChange={(event) => setCvText(event.target.value)}
                rows={5}
                maxLength={12000}
                placeholder={t('agent.cv_placeholder')}
                className="w-full resize-none rounded-2xl border border-brand/15 bg-white px-4 py-3 text-sm leading-relaxed outline-none focus:border-brand"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={pdfBusy || busy}
                  className="inline-flex items-center gap-2 rounded-full border border-brand/20 px-4 py-2 text-sm font-medium text-brand disabled:opacity-50"
                >
                  {pdfBusy ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Paperclip className="size-4" aria-hidden="true" />
                  )}
                  {pdfBusy ? t('agent.reading_pdf') : t('agent.upload_pdf')}
                </button>
                <button
                  type="button"
                  onClick={() => void run(t('agent.cv_prompt'), cvText)}
                  disabled={busy || cvText.trim().length < 40}
                  className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Sparkles className="size-4" aria-hidden="true" />
                  {t('agent.fill_from_cv')}
                </button>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(event) => void onPickPdf(event.target.files?.[0])}
              />
            </div>
          ) : null}

          {entries.map((entry, index) => (
            <div
              key={`${entry.role}-${index}`}
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                entry.role === 'user'
                  ? 'ml-auto bg-brand text-white'
                  : 'bg-white text-ink shadow-sm'
              }`}
            >
              <span className="mb-0.5 block text-[10px] uppercase tracking-wide opacity-60">
                {entry.role === 'user' ? t('agent.you') : t('agent.assistant')}
              </span>
              {entry.text}
            </div>
          ))}

          {busy ? (
            <p className="flex items-center gap-2 text-xs text-muted">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              {t('agent.thinking')}
            </p>
          ) : null}

          {notice ? (
            <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{notice}</p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-2xl bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          ) : null}

          {pending ? (
            <div className="rounded-2xl border border-brand/20 bg-white p-3 shadow-sm">
              <p className="text-sm font-semibold text-ink">{t('agent.confirm_title')}</p>
              <p className="mt-1 text-xs text-muted">{t('agent.confirm_hint')}</p>
              <dl className="mt-2 space-y-1 text-xs text-ink">
                <div className="flex gap-1">
                  <dt className="text-muted">{t('profile.name')}:</dt>
                  <dd className="font-medium">{pending.draft.name || '—'}</dd>
                </div>
                <div className="flex gap-1">
                  <dt className="text-muted">{t('profile.role')}:</dt>
                  <dd className="font-medium">{pending.draft.role || '—'}</dd>
                </div>
                <div className="flex gap-1">
                  <dt className="text-muted">{t('profile.skills')}:</dt>
                  <dd className="font-medium">{pending.draft.skills.join(', ') || '—'}</dd>
                </div>
                <div className="flex gap-1">
                  <dt className="text-muted">{t('profile.city')}:</dt>
                  <dd className="font-medium">{pending.draft.city || '—'}</dd>
                </div>
              </dl>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => void approve()}
                  disabled={busy}
                  className="flex-1 rounded-full bg-brand px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {t('agent.confirm')}
                </button>
                <button
                  type="button"
                  onClick={() => setPending(null)}
                  disabled={busy}
                  className="rounded-full border border-brand/20 px-4 py-2.5 text-sm font-medium text-brand disabled:opacity-50"
                >
                  {t('agent.confirm_deny')}
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <form
          className="flex items-center gap-2 border-t border-brand/10 px-3 py-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (!message.trim() || busy) return
            void run(message.trim(), cvText)
          }}
        >
          <input
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder={t('agent.message_placeholder')}
            maxLength={2000}
            className="min-w-0 flex-1 rounded-full border border-brand/15 bg-white px-4 py-2.5 text-sm outline-none focus:border-brand"
          />
          <button
            type="submit"
            disabled={busy || !message.trim()}
            aria-label={t('agent.send')}
            className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-white disabled:opacity-40"
          >
            <Send className="size-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  )
}
