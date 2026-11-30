import { useId } from 'react'

interface LogoProps {
  size?: number
  /** 'gradient' for light backgrounds, 'light' for the brand gradient surface. */
  variant?: 'gradient' | 'light'
  className?: string
}

/**
 * Original logo mark: two overlapping rounded squares = co-founding.
 * No Tinder flame, no Tinder colors.
 */
export function Logo({ size = 56, variant = 'gradient', className }: LogoProps) {
  const gradientId = useId()
  const frontFill = variant === 'light' ? '#EEE5D9' : '#133A2D'
  const backFill = variant === 'light' ? 'url(#' + gradientId + ')' : '#EEE5D9'

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label="CoFound Lab"
      className={className}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop stopColor="#133A2D" />
          <stop offset="1" stopColor="#744339" />
        </linearGradient>
      </defs>
      <rect x="4" y="16" width="32" height="32" rx="10" fill={backFill} opacity="0.92" />
      <rect
        x="26"
        y="16"
        width="34"
        height="34"
        rx="11"
        fill={frontFill}
        stroke={variant === 'light' ? '#EEE5D9' : '#133A2D'}
        strokeOpacity="0.12"
        strokeWidth="2"
      />
      <rect x="34" y="26" width="18" height="4" rx="2" fill="#744339" opacity="0.85" />
      <rect x="34" y="34" width="12" height="4" rx="2" fill="#744339" opacity="0.45" />
    </svg>
  )
}
