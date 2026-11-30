import ka from './ka.json'

export type TranslationKey = keyof typeof ka
export type TranslationVars = Record<string, string | number>

const dictionaries: Record<string, Record<string, string>> = { ka }

export const DEFAULT_LOCALE = 'ka'
export const SUPPORTED_LOCALES = ['ka'] as const

let activeLocale: string = DEFAULT_LOCALE

export function setLocale(locale: string): void {
  if (dictionaries[locale]) activeLocale = locale
}

export function getLocale(): string {
  return activeLocale
}

/**
 * Look up a UI string. Every visible string lives in ka.json — no hard-coded
 * copy in components. Unknown keys return the key so a missing translation is
 * obvious during development.
 */
export function t(key: TranslationKey, vars?: TranslationVars): string {
  const dictionary = dictionaries[activeLocale] ?? dictionaries[DEFAULT_LOCALE]
  const template = dictionary[key] ?? key
  if (!vars) return template

  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name]
    return value === undefined ? match : String(value)
  })
}
