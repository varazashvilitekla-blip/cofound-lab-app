import { useNavigate } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { t } from '../i18n'

/** Placeholder text for /rules and /privacy until the real documents exist. */
export function LegalPage({ kind }: { kind: 'rules' | 'privacy' }) {
  const navigate = useNavigate()
  const titleKey = kind === 'rules' ? 'rules.title' : 'privacy.title'
  const bodyKey = kind === 'rules' ? 'rules.body' : 'privacy.body'

  return (
    <section className="flex flex-1 flex-col overflow-y-auto px-6 pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-[calc(env(safe-area-inset-top)+0.75rem)]">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="flex min-h-tap w-fit items-center gap-1.5 text-[14px] text-ink/60"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t('common.back')}
      </button>
      <h1 className="mt-3 text-[24px] font-bold text-brand">{t(titleKey)}</h1>
      <p className="mt-4 text-[15px] leading-relaxed text-ink/75">{t(bodyKey)}</p>
    </section>
  )
}
