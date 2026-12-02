import type { ReactNode } from 'react'

export interface IconButtonProps {
  label: string
  onClick?: () => void
  children: ReactNode
  badge?: boolean
}

export function IconButton({ label, onClick, children, badge }: IconButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="relative grid size-11 place-items-center rounded-full text-brand active:bg-brand/5"
    >
      {children}
      {badge ? (
        <span className="absolute right-2 top-2 size-2 rounded-full bg-accent ring-2 ring-bg" />
      ) : null}
    </button>
  )
}
