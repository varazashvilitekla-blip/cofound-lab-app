/** Shared display formatting so names, dates and titles look the same everywhere. */

const MONTHS = ['იან.', 'თებ.', 'მარ.', 'აპრ.', 'მაი.', 'ივნ.', 'ივლ.', 'აგვ.', 'სექ.', 'ოქტ.', 'ნოე.', 'დეკ.']

function parseDay(value: string | null | undefined): Date | null {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/** "2026-12-05" -> "5 დეკ." */
export function formatShortDate(value: string | null | undefined): string {
  const day = parseDay(value)
  return day ? `${day.getDate()} ${MONTHS[day.getMonth()]}` : (value ?? '')
}

/** "2026-12-02", "2026-12-08" -> "2–8 დეკ." (months shown on both sides when they differ). */
export function formatDateRange(start: string | null | undefined, end: string | null | undefined): string {
  const a = parseDay(start)
  const b = parseDay(end)
  if (!a || !b) return formatShortDate(start ?? end)
  if (a.getMonth() === b.getMonth()) return `${a.getDate()}–${b.getDate()} ${MONTHS[b.getMonth()]}`
  return `${formatShortDate(start)} – ${formatShortDate(end)}`
}

/** "tekla varazashvili" -> "Tekla Varazashvili" (Latin words only; Georgian has no case). */
export function displayName(name: string | null | undefined): string {
  if (!name) return ''
  return name
    .trim()
    .split(/\s+/)
    .map((word) => (/^[a-z]/.test(word) ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ')
}

/**
 * One title format for trial projects: "სპრინტი 1 · 2–8 დეკ.".
 * Generated English titles ("Sprint 1 – 2026-12-02..2026-12-08") are rewritten;
 * a descriptive Georgian title is kept and the date range appended.
 */
export function roomTitle(name: string | null | undefined, start?: string | null, end?: string | null): string {
  const range = formatDateRange(start, end)
  const raw = (name ?? '').trim()
  const generated = /^sprint\s*(\d+)\s*[–-]\s*\d{4}-\d{2}-\d{2}\s*\.\.\s*\d{4}-\d{2}-\d{2}$/i.exec(raw)
  if (!raw || generated) return `სპრინტი ${generated?.[1] ?? 1}${range ? ` · ${range}` : ''}`
  const titled = raw.replace(/^sprint\s*(\d+)/i, 'სპრინტი $1')
  return range && !titled.includes(range) ? `${titled} · ${range}` : titled
}
