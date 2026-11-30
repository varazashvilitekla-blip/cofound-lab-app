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
 * Look up a Georgian string by key. Every visible string in the app goes
 * through this function so an English dictionary can be added later.
 */
export function t(key: TranslationKey, vars?: TranslationVars): string {
  const dictionary = dictionaries[activeLocale] ?? dictionaries[DEFAULT_LOCALE]
  let value = dictionary[key] ?? dictionaries[DEFAULT_LOCALE][key] ?? key

  if (vars) {
    for (const [name, replacement] of Object.entries(vars)) {
      value = value.split(`{${name}}`).join(String(replacement))
    }
  }

  return value
}

export function useI18n(): { t: typeof t; locale: string } {
  return { t, locale: activeLocale }
}
