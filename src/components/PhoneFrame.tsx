import type { ReactNode } from 'react'

/**
 * Mobile-first shell: full screen on a phone, centered 430px phone frame on desktop.
 * The frame is a flex column so the tab bar sits at the bottom without `fixed`
 * positioning (which would escape the frame).
 */
export function PhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full justify-center md:py-6">
      <div className="relative flex min-h-dvh w-full max-w-phone flex-col overflow-hidden bg-bg md:min-h-[calc(100dvh-3rem)] md:rounded-[36px] md:shadow-frame">
        {children}
      </div>
    </div>
  )
}
