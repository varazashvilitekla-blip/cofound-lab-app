/** Placeholder blocks shown while a screen loads, so the layout never goes blank. */
export function ScreenSkeleton({ rows = 4, label }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-3 px-4 py-4" role="status" aria-live="polite">
      <span className="sr-only">{label ?? 'იტვირთება'}</span>
      <div className="h-6 w-40 animate-pulse rounded-lg bg-ink/10" />
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 rounded-2xl bg-surface p-4 shadow-card">
          <div className="size-10 shrink-0 animate-pulse rounded-full bg-ink/10" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-3/4 animate-pulse rounded bg-ink/10" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-ink/10" />
          </div>
        </div>
      ))}
    </div>
  )
}
