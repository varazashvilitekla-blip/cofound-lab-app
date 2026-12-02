import { Logo } from './Logo'
import { t } from '../i18n'

export function Splash({ label }: { label?: string }) {
  return (
    <div className="gradient-brand flex flex-1 flex-col items-center justify-center gap-4 text-bg">
      <Logo size={64} variant="light" />
      <span className="text-[13px] text-bg/80">{label ?? t('common.loading')}</span>
    </div>
  )
}
