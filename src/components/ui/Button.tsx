import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'onDark'

const variantClasses: Record<Variant, string> = {
  primary: 'gradient-brand text-bg shadow-card active:opacity-90',
  secondary: 'bg-surface text-brand border border-brand/15 active:bg-surface/70',
  ghost: 'bg-transparent text-brand active:bg-brand/5',
  onDark: 'bg-surface text-brand shadow-card active:opacity-90',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  loading?: boolean
  fullWidth?: boolean
  icon?: ReactNode
}

export function Button({
  variant = 'primary',
  loading = false,
  fullWidth = true,
  icon,
  className = '',
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={[
        'inline-flex min-h-tap items-center justify-center gap-2 rounded-xl px-5 py-3 text-[15px] font-semibold',
        'transition-transform duration-150 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        variantClasses[variant],
        fullWidth ? 'w-full' : '',
        className,
      ].join(' ')}
    >
      {loading ? (
        <span
          aria-hidden
          className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      ) : (
        icon
      )}
      <span>{children}</span>
    </button>
  )
}
