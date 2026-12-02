import { useState } from 'react'
import { t } from '../../i18n'
import { Sheet } from '../ui/Sheet'
import { createInvite } from '../../lib/room'

// Must match room_invite_create (SPEC §7: 7 / 10 / 14 days).
const DAY_OPTIONS = [7, 10, 14]

/** Chat → "საცდელი პროექტის შეთავაზება" (SPEC §7.1). */
/** Local date N days from today as YYYY-MM-DD (the format <input type="date"> uses). */
function isoDay(offset: number): string {
  const day = new Date()
  day.setDate(day.getDate() + offset)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`
}

export function InviteSheet({
  open,
  matchId,
  name,
  onClose,
  onSent,
}: {
  open: boolean
  matchId: string
  name: string
  onClose: () => void
  onSent: () => void
}) {
  const [area, setArea] = useState('')
  const [days, setDays] = useState(7)
  const [start, setStart] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  async function submit() {
    if (busy) return
    setBusy(true)
    setError(null)
    // The date field accepts 5–6 digit years when typed; catch that before the server does.
    if (start && (start < isoDay(0) || start > isoDay(90))) {
      setError(t(start < isoDay(0) ? 'invite.error_start_in_past' : 'invite.error_start_too_far'))
      setBusy(false)
      return
    }
    try {
      await createInvite({ matchId, area, days, startDate: start || null })
      setSent(true)
      onSent()
    } catch (err) {
      const code = err instanceof Error ? err.message : ''
      const messages: Record<string, string> = {
        room_exists: t('invite.error_room_exists'),
        invite_pending: t('invite.error_invite_pending'),
        invalid_days: t('invite.error_invalid_days'),
        start_in_past: t('invite.error_start_in_past'),
        start_too_far: t('invite.error_start_too_far'),
        blocked: t('invite.error_blocked'),
        match_not_active: t('invite.error_match_not_active'),
      }
      setError(messages[code] ?? t('invite.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} title={t('invite.title')} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-ink/60">{t('invite.subtitle', { name })}</p>

        <label className="block space-y-1">
          <span className="text-xs font-semibold text-ink/60">{t('invite.area')}</span>
          <input
            value={area}
            onChange={(event) => setArea(event.target.value)}
            placeholder={t('invite.area_placeholder')}
            maxLength={80}
            className="w-full rounded-xl border border-ink/15 bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand"
          />
        </label>

        <div className="space-y-1">
          <span className="text-xs font-semibold text-ink/60">{t('invite.days')}</span>
          <div className="flex gap-2">
            {DAY_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setDays(option)}
                aria-pressed={days === option}
                className={[
                  'flex-1 rounded-xl border px-3 py-2 text-sm font-semibold transition',
                  days === option
                    ? 'border-brand bg-brand text-bg'
                    : 'border-ink/15 bg-surface text-ink/70',
                ].join(' ')}
              >
                {t('invite.days_value', { days: option })}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-semibold text-ink/60">{t('invite.start')}</span>
          <input
            type="date"
            min={isoDay(0)}
            max={isoDay(90)}
            value={start}
            onChange={(event) => setStart(event.target.value)}
            className="w-full rounded-xl border border-ink/15 bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand"
          />
        </label>

        {sent ? <p className="text-sm font-semibold text-accent">{t('invite.sent')}</p> : null}
        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || sent}
          className="w-full rounded-full bg-brand py-3 text-sm font-bold text-bg disabled:opacity-50"
        >
          {busy ? t('invite.sending') : t('invite.send')}
        </button>
      </div>
    </Sheet>
  )
}
