import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * The spec names the env vars SUPABASE_URL / SUPABASE_ANON_KEY / APP_URL.
 * Vite only exposes VITE_-prefixed vars, so the same server-side values are
 * injected into the client bundle at build time through `define`.
 * Nothing secret is injected: only the project URL, the public anon key and APP_URL.
 */
export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '')
  const pick = (name: string): string => process.env[name] ?? fileEnv[name] ?? ''

  return {
    plugins: [react(), tailwindcss()],
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(pick('SUPABASE_URL')),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(pick('SUPABASE_ANON_KEY')),
      'import.meta.env.VITE_APP_URL': JSON.stringify(pick('APP_URL')),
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
