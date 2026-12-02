import { useState, type ReactNode } from 'react'
import { t, type TranslationKey } from '../../i18n'

/** Renders a validation code from shared/profile-schema as localized text. */
export function errorText(code?: string): string | undefined {
  if (!code) return undefined
  return t(code as TranslationKey)
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
      {children}
      {error ? (
        <span className="mt-1 block text-xs font-medium text-red-600" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-muted">{hint}</span>
      ) : null}
    </div>
  )
}

const inputClass =
  'w-full rounded-2xl border border-brand/15 bg-white px-4 py-3 text-base text-ink outline-none transition placeholder:text-muted/70 focus:border-brand'

export function TextInput({
  value,
  onChange,
  placeholder,
  type = 'text',
  inputMode,
  autoComplete,
  maxLength,
  id,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  type?: string
  inputMode?: 'text' | 'email' | 'url' | 'numeric'
  autoComplete?: string
  maxLength?: number
  id?: string
}) {
  return (
    <input
      id={id}
      type={type}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      inputMode={inputMode}
      autoComplete={autoComplete}
      maxLength={maxLength}
      className={inputClass}
    />
  )
}

export function TextArea({
  value,
  onChange,
  placeholder,
  rows = 4,
  maxLength,
  id,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  rows?: number
  maxLength?: number
  id?: string
}) {
  return (
    <textarea
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      rows={rows}
      maxLength={maxLength}
      className={`${inputClass} resize-none leading-relaxed`}
    />
  )
}

export function Chip({
  label,
  selected,
  onClick,
  disabled,
}: {
  label: string
  selected?: boolean
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected ? true : false}
      disabled={disabled}
      className={`rounded-full border px-3.5 py-2 text-sm transition disabled:opacity-40 ${
        selected
          ? 'border-brand bg-brand text-white shadow-sm'
          : 'border-brand/15 bg-white text-ink active:bg-brand/5'
      }`}
    >
      {label}
    </button>
  )
}

export function ChipSelect({
  options,
  value,
  onChange,
  multiple = false,
  max,
}: {
  options: readonly string[]
  value: string[]
  onChange: (next: string[]) => void
  multiple?: boolean
  max?: number
}) {
  const toggle = (option: string) => {
    if (!multiple) {
      onChange(value[0] === option ? [] : [option])
      return
    }
    if (value.includes(option)) {
      onChange(value.filter((item) => item !== option))
      return
    }
    if (max && value.length >= max) return
    onChange([...value, option])
  }

  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => (
        <Chip
          key={option}
          label={option}
          selected={value.includes(option)}
          onClick={() => toggle(option)}
        />
      ))}
    </div>
  )
}

export function CustomChipInput({
  onAdd,
  placeholder,
  disabled,
}: {
  onAdd: (value: string) => void
  placeholder: string
  disabled?: boolean
}) {
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const input = event.currentTarget.elements.namedItem('custom') as HTMLInputElement | null
        const value = input?.value.trim() ?? ''
        if (!value) return
        onAdd(value)
        if (input) input.value = ''
      }}
    >
      <input
        name="custom"
        placeholder={placeholder}
        maxLength={40}
        disabled={disabled}
        className="min-w-0 flex-1 rounded-2xl border border-brand/15 bg-white px-4 py-2.5 text-sm outline-none focus:border-brand"
      />
      <button
        type="submit"
        disabled={disabled}
        className="rounded-2xl border border-brand/20 px-4 text-sm font-medium text-brand disabled:opacity-40"
      >
        +
      </button>
    </form>
  )
}

export function Avatar({
  name,
  photoUrl,
  size = 88,
}: {
  name: string
  photoUrl?: string | null
  size?: number
}) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || '?'

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="rounded-full object-cover"
      />
    )
  }

  return (
    <div
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      className="grid place-items-center rounded-full bg-gradient-to-br from-brand to-accent font-semibold text-white"
      aria-hidden="true"
    >
      {initials}
    </div>
  )
}

export function Progress({ value }: { value: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)))
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full bg-brand/10"
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-brand transition-[width] duration-300"
        style={{ width: `${clamped}%` }}
      />
    </div>
  )
}

export function SectionCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-brand/10 bg-white p-4 shadow-sm">
      {title ? <h2 className="mb-3 text-sm font-semibold text-ink">{title}</h2> : null}
      {children}
    </section>
  )
}

/** Language chips plus "სხვა": the user can type any language that is not listed. */
export function LanguageSelect({
  options,
  value,
  onChange,
  max = 6,
}: {
  options: readonly string[]
  value: string[]
  onChange: (next: string[]) => void
  max?: number
}) {
  const [adding, setAdding] = useState(false)
  const [custom, setCustom] = useState('')
  const extra = value.filter((item) => !options.includes(item))
  const full = value.length >= max

  const add = () => {
    const name = custom.trim().replace(/\s+/g, ' ').slice(0, 30)
    if (name.length < 2 || full) return
    if (!value.some((item) => item.toLowerCase() === name.toLowerCase())) onChange([...value, name])
    setCustom('')
    setAdding(false)
  }

  return (
    <div className="space-y-2">
      <ChipSelect options={[...options, ...extra]} value={value} onChange={onChange} multiple max={max} />
      {adding ? (
        <div className="flex gap-2">
          <input
            autoFocus
            value={custom}
            maxLength={30}
            onChange={(event) => setCustom(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                add()
              }
            }}
            placeholder="მაგ.: იტალიური"
            aria-label="სხვა ენა"
            className="min-w-0 flex-1 rounded-full border border-brand/20 bg-white px-4 py-2 text-sm text-ink outline-none focus:border-brand"
          />
          <button
            type="button"
            onClick={add}
            disabled={custom.trim().length < 2}
            className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            დამატება
          </button>
        </div>
      ) : (
        <Chip label="+ სხვა" onClick={() => setAdding(true)} disabled={full} />
      )}
    </div>
  )
}

/**
 * Role chips where "სხვა" opens a text field. The typed text replaces "სხვა"
 * in the value, so the stored role is what the user wrote.
 */
export function RoleSelect({
  options,
  value,
  onChange,
  multiple = false,
  other = 'სხვა',
}: {
  options: readonly string[]
  value: string[]
  onChange: (next: string[]) => void
  multiple?: boolean
  other?: string
}) {
  const listed = options.filter((option) => option !== other)
  const picked = value.filter((item) => listed.includes(item))
  const custom = value.find((item) => !listed.includes(item))
  const otherOn = custom !== undefined
  const text = custom === other || custom === undefined ? '' : custom

  const toggleListed = (option: string) => {
    if (!multiple) {
      onChange(picked[0] === option ? [] : [option])
      return
    }
    const nextPicked = picked.includes(option) ? picked.filter((item) => item !== option) : [...picked, option]
    onChange(otherOn ? [...nextPicked, custom as string] : nextPicked)
  }

  const toggleOther = () => {
    if (otherOn) onChange(multiple ? picked : [])
    else onChange(multiple ? [...picked, other] : [other])
  }

  const type = (input: string) => {
    const next = input.slice(0, 40)
    const stored = next.trim() ? next : other
    onChange(multiple ? [...picked, stored] : [stored])
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {listed.map((option) => (
          <Chip key={option} label={option} selected={picked.includes(option)} onClick={() => toggleListed(option)} />
        ))}
        <Chip label={other} selected={otherOn} onClick={toggleOther} />
      </div>
      {otherOn ? (
        <input
          autoFocus
          value={text}
          maxLength={40}
          onChange={(event) => type(event.target.value)}
          onBlur={(event) => type(event.target.value.trim().replace(/\s+/g, ' '))}
          placeholder="ჩაწერე როლი, მაგ.: ფინანსისტი"
          aria-label="სხვა როლი"
          className="w-full rounded-full border border-brand/20 bg-white px-4 py-2 text-sm text-ink outline-none focus:border-brand"
        />
      ) : null}
    </div>
  )
}
