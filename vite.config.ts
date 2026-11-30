import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * The spec names the env vars SUPABASE_URL / SUPABASE_ANON_KEY / APP_URL.
 * Vite only exposes VITE_-prefixed vars, so the same server-side values are
 * injected into the client bundle at build time through `define`.
 * No secret is ever injected: only the public URL, the anon key and APP_URL.
 */
export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '')
  const pick = (name: string): string => process.env[name] ?? fileEnv[name] ?? ''

  const supabaseUrl = pick('SUPABASE_URL')
  const supabaseAnonKey = pick('SUPABASE_ANON_KEY')
  const appUrl = pick('APP_URL')

  return {
    plugins: [react()],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseAnonKey),
      'import.meta.env.VITE_APP_URL': JSON.stringify(appUrl),
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      target: 'es2020',
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3000',
          changeOrigin: false,
        },
      },
    },
  }
})
