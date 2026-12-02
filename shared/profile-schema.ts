/**
 * Profile vocabulary and validation shared by the client forms and by Agent 1
 * (`server/agents/profile-assistant.ts`). Keep this file free of DOM/Node APIs.
 */

export const ROLES = ['მარკეტერი', 'დიზაინერი', 'დეველოპერი', 'ბიზნესი / პროდუქტი', 'სხვა'] as const
export const GOALS = ['მაქვს იდეა, ვეძებ გუნდს', 'მინდა სხვის პროექტში ჩართვა'] as const
export const HOURS = ['5-10', '10-20', '20+'] as const

export type Role = (typeof ROLES)[number]
/** "სხვა" is a placeholder: picking it means the user types their own role. */
export const OTHER_ROLE = 'სხვა'
const isCustomRole = (value: string) => {
  const text = value.trim()
  return text !== OTHER_ROLE && !ROLES.includes(text as Role) && text.length >= 2 && text.length <= 40
}
/** A listed role (except the bare "სხვა" placeholder) or a typed one of 2–40 chars. */
export const isValidRole = (value: string) =>
  (ROLES.includes(value as Role) && value !== OTHER_ROLE) || isCustomRole(value)
export type Goal = (typeof GOALS)[number]
export type Hours = (typeof HOURS)[number]

/** Weekly capacity in hours, used later by the Task Designer checks. */
export const HOURS_CAPACITY: Record<Hours, number> = { '5-10': 7.5, '10-20': 15, '20+': 25 }

export const MIN_SKILLS = 3
export const MAX_SKILLS = 10
export const MAX_BIO = 300
export const MAX_CV_CHARS = 12000
export const REMOTE_CITY = 'დისტანციურად'
export const DEFAULT_LANGUAGES = ['ქართული', 'ინგლისური']
export const LANGUAGE_OPTIONS = ['ქართული', 'ინგლისური', 'რუსული', 'გერმანული', 'ფრანგული', 'თურქული']

export interface ProfileDraft {
  name: string
  email: string
  photo_url: string | null
  role: string
  skills: string[]
  looking_for: string[]
  goal: string
  hours: string
  city: string
  languages: string[]
  bio: string
  interests: string[]
  linkedin: string
  portfolio: string
}

export function emptyDraft(overrides: Partial<ProfileDraft> = {}): ProfileDraft {
  return {
    name: '',
    email: '',
    photo_url: null,
    role: '',
    skills: [],
    looking_for: [],
    goal: '',
    hours: '',
    city: '',
    languages: [],
    bio: '',
    interests: [],
    linkedin: '',
    portfolio: '',
    ...overrides,
  }
}

export type DraftErrors = Partial<Record<keyof ProfileDraft, string>>

export interface ValidationResult {
  ok: boolean
  errors: DraftErrors
  /** Human labels of the missing/invalid fields, for the assistant reply. */
  missing: string[]
  draft: ProfileDraft
}

const FIELD_LABELS: Record<keyof ProfileDraft, string> = {
  name: 'სახელი',
  email: 'ელფოსტა',
  photo_url: 'ფოტო',
  role: 'როლი',
  skills: 'უნარები (3–10)',
  looking_for: 'ვის ეძებ',
  goal: 'მიზანი',
  hours: 'კვირაში საათები',
  city: 'ქალაქი',
  languages: 'ენები',
  bio: 'ბიო (მაქს. 300)',
  interests: 'ინტერესები',
  linkedin: 'LinkedIn',
  portfolio: 'პორტფოლიო',
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asStringArray(value: unknown, limit = 20): string[] {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of source) {
    if (typeof item !== 'string') continue
    const clean = item.trim()
    if (!clean) continue
    const key = clean.toLocaleLowerCase('ka')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= limit) break
  }
  return out
}

/** Coerces model/LLM output or a DB row into a complete, trimmed draft. */
export function normalizeDraft(raw: unknown): ProfileDraft {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const photo = asString(source.photo_url)
  return {
    name: asString(source.name).slice(0, 120),
    email: asString(source.email).slice(0, 254),
    photo_url: photo ? photo : null,
    role: asString(source.role),
    skills: asStringArray(source.skills, MAX_SKILLS),
    looking_for: asStringArray(source.looking_for, ROLES.length),
    goal: asString(source.goal),
    hours: asString(source.hours),
    city: asString(source.city).slice(0, 80),
    languages: asStringArray(source.languages, 6),
    bio: asString(source.bio),
    interests: asStringArray(source.interests, 10),
    linkedin: asString(source.linkedin).slice(0, 300),
    portfolio: asString(source.portfolio).slice(0, 300),
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Required fields: name, email, role, 3–10 skills, looking_for ⊆ ROLES, goal,
 * hours, city (or "დისტანციურად"), languages; bio ≤ 300 chars (SPEC §9).
 */
export function validateDraft(raw: unknown): ValidationResult {
  const draft = normalizeDraft(raw)
  const errors: DraftErrors = {}

  if (draft.name.length < 2) errors.name = 'validation.name_required'
  if (!EMAIL_PATTERN.test(draft.email)) errors.email = 'validation.email_invalid'
  if (draft.role === OTHER_ROLE) errors.role = 'validation.role_other_required'
  else if (!isValidRole(draft.role)) errors.role = 'validation.role_required'
  if (draft.skills.length < MIN_SKILLS || draft.skills.length > MAX_SKILLS) {
    errors.skills = 'validation.skills_count'
  }
  if (draft.looking_for.includes(OTHER_ROLE)) {
    errors.looking_for = 'validation.role_other_required'
  } else if (draft.looking_for.length === 0 || draft.looking_for.some((item) => !isValidRole(item))) {
    errors.looking_for = 'validation.looking_required'
  }
  if (!GOALS.includes(draft.goal as Goal)) errors.goal = 'validation.goal_required'
  if (!HOURS.includes(draft.hours as Hours)) errors.hours = 'validation.hours_required'
  if (draft.city.length < 2) errors.city = 'validation.city_required'
  if (draft.languages.length === 0) errors.languages = 'validation.languages_required'
  if (draft.bio.length > MAX_BIO) errors.bio = 'validation.bio_long'

  const missing = (Object.keys(errors) as Array<keyof ProfileDraft>).map((field) => FIELD_LABELS[field])

  return { ok: missing.length === 0, errors, missing, draft }
}

/** Column payload for `profiles`; ids/email come from the authenticated user. */
export function draftToProfileRow(draft: ProfileDraft, userId: string, email: string) {
  return {
    id: userId,
    name: draft.name,
    email: email || draft.email,
    photo_url: draft.photo_url,
    role: draft.role,
    skills: draft.skills,
    looking_for: draft.looking_for,
    goal: draft.goal,
    hours: draft.hours,
    city: draft.city,
    languages: draft.languages,
    bio: draft.bio,
    interests: draft.interests,
    linkedin: draft.linkedin,
    portfolio: draft.portfolio,
  }
}
