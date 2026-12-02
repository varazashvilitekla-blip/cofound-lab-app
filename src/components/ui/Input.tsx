import type { InputHTMLAttributes, ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  hint?: string
  error?: string | null
  trailing?: ReactNode
}

export function Input({ label, hint, error, trailing, id, className = '', ...rest }: InputProps) {
  const inputId = id ?? `field-${label.replace(/\s+/g, '-')}`

  return (
    <div className="w-full">
      <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-medium text-ink/70">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          {...rest}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined}
          className={[
            'min-h-tap w-full rounded-xl border bg-surface px-4 py-3 text-[15px] text-ink',
            'placeholder:text-ink/35 focus:outline-none focus:ring-2 focus:ring-brand/30',
            error ? 'border-error/70' : 'border-ink/12',
            trailing ? 'pr-12' : '',
            className,
          ].join(' ')}
        />
        {trailing ? (
          <div className="absolute inset-y-0 right-1 flex items-center">{trailing}</div>
        ) : null}
      </div>
      {error ? (
        <p id={`${inputId}-error`} className="mt-1.5 flex items-start gap-1.5 text-[13px] text-error">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="mt-1.5 text-[12px] text-ink/70">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
