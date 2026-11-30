import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react'
import { CODE_LENGTH } from '../../lib/api'

export interface CodeInputProps {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  invalid?: boolean
  autoFocus?: boolean
}

/**
 * Six separate digit boxes: auto-advance, paste a full code, numeric keyboard,
 * and `autocomplete="one-time-code"` so iOS/Android can offer the SMS/email code.
 */
export function CodeInput({ value, onChange, disabled, invalid, autoFocus }: CodeInputProps) {
  const refs = useRef<Array<HTMLInputElement | null>>([])
  const digits = Array.from({ length: CODE_LENGTH }, (_, index) => value[index] ?? '')

  const focusBox = (index: number) => {
    const target = refs.current[Math.max(0, Math.min(index, CODE_LENGTH - 1))]
    target?.focus()
    target?.select()
  }

  const handleInput = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, '')
    if (!clean) return

    // Digits before this box stay, then the new digits are appended.
    const next = (value.slice(0, index) + clean).slice(0, CODE_LENGTH)
    onChange(next)
    focusBox(next.length)
  }

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace') {
      event.preventDefault()
      if (value[index]) {
        onChange(value.slice(0, index) + value.slice(index + 1))
        return
      }
      onChange(value.slice(0, Math.max(0, index - 1)))
      focusBox(index - 1)
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusBox(index - 1)
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusBox(index + 1)
    }
  }

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const clean = event.clipboardData.getData('text').replace(/\D/g, '')
    if (!clean) return
    event.preventDefault()
    const next = clean.slice(0, CODE_LENGTH)
    onChange(next)
    focusBox(next.length)
  }

  return (
    <div className="flex justify-between gap-2" onPaste={handlePaste}>
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(element) => {
            refs.current[index] = element
          }}
          value={digit}
          onChange={(event) => handleInput(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onFocus={(event) => event.target.select()}
          disabled={disabled}
          autoFocus={autoFocus && index === 0}
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`${index + 1}`}
          aria-invalid={invalid ? true : undefined}
          className={[
            'h-14 w-full min-w-0 rounded-xl border bg-surface text-center text-[22px] font-semibold text-ink',
            'focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:opacity-50',
            invalid ? 'border-error/70' : 'border-ink/12',
          ].join(' ')}
        />
      ))}
    </div>
  )
}
