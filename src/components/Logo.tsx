interface LogoProps {
  size?: number
  /** 'gradient' for light backgrounds, 'light' for dark/brand-gradient surfaces (mark sits on a beige tile). */
  variant?: 'gradient' | 'light'
  /** Show the "CoFound Lab" wordmark next to the mark. */
  wordmark?: boolean
  className?: string
}

/** CoFound Lab brand mark (AF monogram, /brand/logo-mark.png). */
export function Logo({ size = 56, variant = 'gradient', wordmark = false, className = '' }: LogoProps) {
  const mark =
    variant === 'light' ? (
      <span
        className="grid shrink-0 place-items-center rounded-[28%] bg-bg shadow-card"
        style={{ width: size, height: size }}
      >
        <img src="/brand/logo-mark.png" alt="" width={size * 0.72} height={size * 0.72} />
      </span>
    ) : (
      <img src="/brand/logo-mark.png" alt="" width={size} height={size} className="shrink-0" />
    )

  return (
    <span role="img" aria-label="CoFound Lab" className={`inline-flex items-center gap-2 ${className}`}>
      {mark}
      {wordmark ? (
        <span className="text-[17px] font-bold tracking-tight text-brand" aria-hidden>
          CoFound Lab
        </span>
      ) : null}
    </span>
  )
}
