import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export interface RuntimeConfig {
  supabaseUrl?: string
  supabaseAnonKey?: string
  appUrl?: string
}

declare global {
  interface Window {
    __APP_CONFIG__?: RuntimeConfig
  }
}

/**
 * Config is injected into index.html by the Node server from SUPABASE_URL /
 * SUPABASE_ANON_KEY / APP_URL, so the deployed image needs no rebuild when the
 * environment changes. VITE_* values remain as a fallback for `vite dev`.
 */
const runtime: RuntimeConfig =
  typeof window !== 'undefined' && window.__APP_CONFIG__ ? window.__APP_CONFIG__ : {}

const url = (runtime.supabaseUrl || import.meta.env.VITE_SUPABASE_URL || '').trim()
const anonKey = (runtime.supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()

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

const configuredAppUrl = (runtime.appUrl || import.meta.env.VITE_APP_URL || '').trim()

/** Base URL used for OAuth / email redirects. */
export const appUrl = (
  configuredAppUrl || (typeof window !== 'undefined' ? window.location.origin : '')
).replace(/\/+$/, '')

export const authCallbackUrl = `${appUrl}/auth/callback`
