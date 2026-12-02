import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { t } from '../i18n'

export interface AuthScreenProps {
  title: string
  subtitle?: string
  backTo?: string
  children: ReactNode
  footer?: ReactNode
}

/** Shared layout for every /auth/* screen. */
export function AuthScreen({ title, subtitle, backTo, children, footer }: AuthScreenProps) {
  const navigate = useNavigate()

  return (
    <section className="flex flex-1 flex-col overflow-y-auto px-6 pb-[calc(env(safe-area-inset-bottom)+2rem)] pt-[calc(env(safe-area-inset-top)+0.75rem)]">
      <button
        type="button"
        onClick={() => (backTo ? navigate(backTo) : navigate(-1))}
        className="flex min-h-tap w-fit items-center gap-1.5 text-[14px] text-ink/60"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {t('common.back')}
      </button>

      <h1 className="mt-3 text-[24px] font-bold leading-tight text-brand">{title}</h1>
      {subtitle ? <p className="mt-1.5 text-[14px] leading-relaxed text-ink/60">{subtitle}</p> : null}

      <div className="mt-6 flex flex-col gap-4">{children}</div>
      {footer ? <div className="mt-auto pt-6">{footer}</div> : null}
    </section>
  )
}
