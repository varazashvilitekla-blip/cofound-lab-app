import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = (import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

/** True only when both public Supabase values were provided at build time. */
export const isSupabaseConfigured = url.length > 0 && anonKey.length > 0

/**
 * Public Supabase client. Sessions persist in localStorage, so the PWA reopens
 * signed in. Only the anon key is used here — never the service role key.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
        storageKey: 'cofound-lab-auth',
      },
    })
  : null

const configuredAppUrl = (import.meta.env.VITE_APP_URL ?? '').trim()

/** Base URL used for OAuth / email redirects. */
export const appUrl = (
  configuredAppUrl || (typeof window !== 'undefined' ? window.location.origin : '')
).replace(/\/+$/, '')

export const authCallbackUrl = `${appUrl}/auth/callback`
