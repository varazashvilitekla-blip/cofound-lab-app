import { useState } from 'react'
import { t, type TranslationKey } from '../../i18n'
import { Button } from '../ui/Button'
import { Sheet } from '../ui/Sheet'

const REASONS: Array<{ key: string; labelKey: TranslationKey }> = [
  { key: 'spam', labelKey: 'safety.reason_spam' },
  { key: 'inappropriate', labelKey: 'safety.reason_inappropriate' },
  { key: 'fake', labelKey: 'safety.reason_fake' },
  { key: 'other', labelKey: 'safety.reason_other' },
]

/** Report and block actions for one profile, with an explicit block confirm. */
export function SafetySheet({
  open,
  name,
  onClose,
  onReport,
  onBlock,
}: {
  open: boolean
  name: string
  onClose: () => void
  onReport: (reason: string) => Promise<void>
  onBlock: () => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function reset() {
    setReason('')
    setDetails('')
    setError(null)
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      reset()
    } catch {
      setError(t('safety.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      title={t('safety.report_title')}
      onClose={() => {
        reset()
        onClose()
      }}
    >
      <p className="mb-3 text-sm text-ink/70">
        {t('safety.about_user', { name })}
      </p>

      <div className="space-y-2">
        {REASONS.map((item) => (
          <label
            key={item.key}
            className="flex items-center gap-3 rounded-xl border border-ink/10 bg-surface px-3 py-2.5 text-sm text-ink"
          >
            <input
              type="radio"
              name="report-reason"
              value={item.key}
              checked={reason === item.key}
              onChange={() => setReason(item.key)}
              className="size-4 accent-[var(--color-brand)]"
            />
            <span>{t(item.labelKey)}</span>
          </label>
        ))}
      </div>

      <label htmlFor="report-details" className="mt-3 block text-sm font-semibold text-ink/70">
        {t('safety.details')}
      </label>
      <textarea
        id="report-details"
        value={details}
        onChange={(event) => setDetails(event.target.value)}
        rows={3}
        maxLength={600}
        className="mt-1 w-full rounded-xl border border-ink/15 bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand"
      />

      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      ) : null}

      <div className="mt-4 space-y-2">
        <Button
          variant="secondary"
          loading={busy}
          disabled={!reason}
          onClick={() => void run(() => onReport(details.trim() ? `${reason}: ${details.trim()}` : reason))}
        >
          {t('safety.send')}
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void run(onBlock)}
          className="text-red-700"
        >
          {t('safety.confirm_block')}
        </Button>
        <p className="text-center text-xs text-ink/50">{t('safety.block_body')}</p>
      </div>
    </Sheet>
  )
}
