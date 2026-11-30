import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { t } from '../../i18n'

/** Bottom sheet used by the filter and safety dialogs. */
export function Sheet({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-40 flex flex-col justify-end bg-ink/45"
    >
      <button
        type="button"
        aria-label={t('common.close')}
        onClick={onClose}
        className="flex-1"
      />
      <div className="max-h-[85%] overflow-y-auto rounded-t-3xl bg-bg px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="rounded-full p-2 text-ink/60 active:bg-ink/5"
          >
            <X aria-hidden className="size-5" />
          </button>
        </div>
        {children}
        {footer}
      </div>
    </div>
  )
}
