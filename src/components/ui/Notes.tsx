import { AlertTriangle } from 'lucide-react'

/** Errors always carry a warning icon and the error color (spec §3). */
export function ErrorNote({ children }: { children: string }) {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-error/25 bg-error/8 px-3.5 py-2.5 text-[13px] leading-snug text-error"
    >
      <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  )
}

export function NoticeNote({ children }: { children: string }) {
  return (
    <p
      role="status"
      className="rounded-xl border border-brand/15 bg-brand/5 px-3.5 py-2.5 text-[13px] leading-snug text-brand"
    >
      {children}
    </p>
  )
}
