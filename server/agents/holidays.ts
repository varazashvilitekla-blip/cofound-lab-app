/**
 * Georgian public holidays from Nager.Date (SPEC §9, Agent 2).
 * Cached in `public.holiday_cache` (service role only) and in memory, so the
 * Task Designer can avoid scheduling work on non-working days.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export interface Holiday {
  date: string
  name: string
}

const TTL_MS = 30 * 24 * 60 * 60 * 1000
const RETRY_MS = 60 * 60 * 1000
const memory = new Map<number, { at: number; list: Holiday[] }>()

function normalize(payload: unknown): Holiday[] {
  if (!Array.isArray(payload)) return []
  const list: Holiday[] = []
  for (const raw of payload) {
    const row = (raw ?? {}) as Record<string, unknown>
    const date = typeof row.date === 'string' ? row.date.slice(0, 10) : ''
    if (!date) continue
    const name =
      typeof row.localName === 'string' && row.localName
        ? row.localName
        : typeof row.name === 'string'
          ? row.name
          : 'დღესასწაული'
    list.push({ date, name })
  }
  return list.sort((a, b) => a.date.localeCompare(b.date))
}

export async function getHolidays(year: number, admin: SupabaseClient | null): Promise<Holiday[]> {
  const cached = memory.get(year)
  if (cached && Date.now() - cached.at < TTL_MS) return cached.list

  if (admin) {
    try {
      const { data } = await admin
        .from('holiday_cache')
        .select('payload, fetched_at')
        .eq('year', year)
        .maybeSingle()
      if (data) {
        const fetchedAt = Date.parse(String(data.fetched_at ?? '')) || 0
        if (Date.now() - fetchedAt < TTL_MS) {
          const list = normalize(data.payload)
          memory.set(year, { at: Date.now(), list })
          return list
        }
      }
    } catch {
      // A cache miss must never block plan generation.
    }
  }

  let list: Holiday[] = []
  try {
    const response = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/GE`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
    if (response.ok) list = normalize(await response.json())
  } catch {
    list = []
  }

  // Failures are retried in an hour instead of being cached for a month.
  memory.set(year, { at: list.length > 0 ? Date.now() : Date.now() - TTL_MS + RETRY_MS, list })

  if (admin && list.length > 0) {
    try {
      await admin
        .from('holiday_cache')
        .upsert({ year, payload: list, fetched_at: new Date().toISOString() }, { onConflict: 'year' })
    } catch {
      // Best effort.
    }
  }

  return list
}

export async function holidaysBetween(
  start: string,
  end: string,
  admin: SupabaseClient | null,
): Promise<Holiday[]> {
  const startYear = Number(start.slice(0, 4))
  const endYear = Number(end.slice(0, 4))
  if (!Number.isFinite(startYear) || !Number.isFinite(endYear)) return []
  const years: number[] = []
  for (let year = startYear; year <= endYear; year += 1) years.push(year)
  const lists = await Promise.all(years.map((year) => getHolidays(year, admin)))
  return lists
    .flat()
    .filter((holiday) => holiday.date >= start && holiday.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date))
}

export function isWorkingDay(date: string, holidays: Holiday[]): boolean {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  if (day === 0 || day === 6) return false
  return !holidays.some((holiday) => holiday.date === date)
}

/** Working days in [start, end], inclusive. */
export function workingDays(start: string, end: string, holidays: Holiday[]): string[] {
  const days: string[] = []
  const cursor = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(last.getTime())) return days
  for (let guard = 0; cursor <= last && guard < 120; guard += 1) {
    const iso = cursor.toISOString().slice(0, 10)
    if (isWorkingDay(iso, holidays)) days.push(iso)
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return days
}
