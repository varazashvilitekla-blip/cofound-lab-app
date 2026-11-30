import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isMailConfigured } from './mailer'
import { GroqError, isGroqConfigured } from './agents/groq'
import { AgentInputError, confirmProfileSave, handleProfileAssistant } from './agents/profile-assistant'

const here = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.resolve(here, '../dist')

const supabaseUrl = process.env.SUPABASE_URL?.trim() ?? ''
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY?.trim() ?? ''
const publicAppUrl = (process.env.APP_URL?.trim() ?? '').replace(/\/+$/, '')
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? ''

/** Service-role client: server only, bypasses RLS for the attempt counter. */
const admin: SupabaseClient | null =
  supabaseUrl && serviceRoleKey
    ? createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null

const MAX_ATTEMPTS = 5
const WINDOW_MINUTES = 10

/** Public client used only to validate a caller's access token. */
const authClient: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null

/** Client bound to the caller's JWT so every read/write goes through RLS. */
function userClient(accessToken: string): SupabaseClient {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  })
}

interface AuthedUser {
  id: string
  email: string | null
}

async function requireUser(
  req: express.Request,
): Promise<{ user: AuthedUser; token: string } | null> {
  const header = req.header('authorization') ?? ''
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
  if (!token || !authClient) return null
  const { data, error } = await authClient.auth.getUser(token)
  if (error || !data.user) return null
  return { user: { id: data.user.id, email: data.user.email ?? null }, token }
}

const app = express()
app.disable('x-powered-by')
// CV text pasted by Agent 1 can be large (Georgian is 3 bytes per character).
app.use(express.json({ limit: '128kb' }))

/* ------------------------------ rate limiting ----------------------------- */
const hits = new Map<string, { count: number; resetAt: number }>()

function withinLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now()
  const entry = hits.get(key)
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  entry.count += 1
  return entry.count <= max
}

function withinRateLimit(ip: string): boolean {
  return withinLimit(`ip:${ip}`, 60, 60_000)
}

/* --------------------------------- routes -------------------------------- */
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    supabase: Boolean(supabaseUrl),
    attempts_store: Boolean(admin),
    mail: isMailConfigured,
    ai: isGroqConfigured(),
    time: new Date().toISOString(),
  })
})

interface AttemptBody {
  email?: unknown
  outcome?: unknown
}

app.post('/api/auth/attempt', async (req, res) => {
  const body = (req.body ?? {}) as AttemptBody
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const outcome = body.outcome

  if (!email || email.length > 254 || !email.includes('@')) {
    res.status(400).json({ error: 'invalid_email' })
    return
  }
  if (outcome !== 'wrong' && outcome !== 'reset' && outcome !== 'success') {
    res.status(400).json({ error: 'invalid_outcome' })
    return
  }
  if (!withinRateLimit(req.ip ?? 'unknown')) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }

  // Without a service-role key the client counts locally.
  if (!admin) {
    res.json({ configured: false, attempts_left: MAX_ATTEMPTS, locked: false })
    return
  }

  const { data, error } = await admin
    .from('otp_attempts')
    .select('attempts, window_started_at')
    .eq('email', email)
    .maybeSingle()

  if (error) {
    console.error('[attempt] read failed:', error.message)
    res.status(500).json({ error: 'storage_failed' })
    return
  }

  const now = new Date()
  const startedAt = data?.window_started_at ? new Date(data.window_started_at) : null
  const windowExpired =
    !startedAt || now.getTime() - startedAt.getTime() > WINDOW_MINUTES * 60 * 1000

  let attempts = windowExpired ? 0 : (data?.attempts ?? 0)
  let windowStartedAt = windowExpired ? now.toISOString() : (startedAt as Date).toISOString()

  if (outcome === 'wrong') {
    attempts += 1
  } else {
    // A fresh code (resend) or a success resets the counter.
    attempts = 0
    windowStartedAt = now.toISOString()
  }

  const locked = attempts >= MAX_ATTEMPTS
  const { error: writeError } = await admin.from('otp_attempts').upsert(
    {
      email,
      attempts,
      window_started_at: windowStartedAt,
      locked,
      updated_at: now.toISOString(),
    },
    { onConflict: 'email' },
  )

  if (writeError) {
    console.error('[attempt] write failed:', writeError.message)
    res.status(500).json({ error: 'storage_failed' })
    return
  }

  res.json({
    configured: true,
    attempts_left: Math.max(0, MAX_ATTEMPTS - attempts),
    locked,
  })
})

/* -------------------------------- AI agents ------------------------------- */

app.post('/api/agents/profile-assistant', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`agent:${auth.user.id}`, 20, 60_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }
  if (!isGroqConfigured()) {
    res.status(503).json({ error: 'ai_not_configured' })
    return
  }

  try {
    const result = await handleProfileAssistant({
      client: userClient(auth.token),
      user: auth.user,
      body: (req.body ?? {}) as Record<string, unknown>,
    })
    res.json(result)
  } catch (error) {
    console.error('[agent:profile] failed:', (error as Error).message)
    if (error instanceof AgentInputError) {
      res.status(400).json({ error: 'invalid_input' })
      return
    }
    if (error instanceof GroqError && error.status === 429) {
      res.status(429).json({ error: 'ai_rate_limited' })
      return
    }
    res.status(502).json({ error: 'agent_failed' })
  }
})

app.post('/api/agents/confirm', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`confirm:${auth.user.id}`, 20, 60_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }

  const body = (req.body ?? {}) as { token?: unknown }
  const token = typeof body.token === 'string' ? body.token.trim() : ''
  if (!token || token.length > 100) {
    res.status(400).json({ error: 'invalid_token' })
    return
  }

  try {
    const profile = await confirmProfileSave({
      client: userClient(auth.token),
      user: auth.user,
      token,
    })
    if (!profile) {
      res.status(409).json({ error: 'confirmation_expired' })
      return
    }
    res.json({ ok: true, profile })
  } catch (error) {
    console.error('[agent:confirm] failed:', (error as Error).message)
    res.status(500).json({ error: 'save_failed' })
  }
})

app.post('/api/account/delete', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`delete:${auth.user.id}`, 3, 3_600_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }
  if (!admin) {
    res.status(503).json({ error: 'admin_unavailable' })
    return
  }

  const { error } = await admin.auth.admin.deleteUser(auth.user.id)
  if (error) {
    console.error('[account:delete] failed:', error.message)
    res.status(500).json({ error: 'delete_failed' })
    return
  }
  res.json({ ok: true })
})

/* ---------------------------- static frontend ---------------------------- */
const indexHtmlPath = path.join(distDir, 'index.html')
let indexHtml: string | null = null

/** index.html with the public Supabase config injected at request time. */
function renderIndex(): string | null {
  if (indexHtml) return indexHtml

  try {
    const raw = readFileSync(indexHtmlPath, 'utf8')
    const config = JSON.stringify({
      supabaseUrl,
      supabaseAnonKey,
      appUrl: publicAppUrl,
    }).replace(/</g, '\\u003c')
    indexHtml = raw.replace('</head>', `<script>window.__APP_CONFIG__=${config}</script></head>`)
    return indexHtml
  } catch (error) {
    console.error('[server] cannot read index.html:', (error as Error).message)
    return null
  }
}

app.use(
  express.static(distDir, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store')
    },
  }),
)

// SPA fallback for client-side routes (Express 5 has no bare '*' pattern).
app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    next()
    return
  }
  if (req.path.startsWith('/api/')) {
    res.status(404).json({ error: 'not_found' })
    return
  }

  const html = renderIndex()
  if (!html) {
    res.status(503).type('text').send('Frontend bundle is missing. Run `npm run build`.')
    return
  }
  res.setHeader('Cache-Control', 'no-store')
  res.type('html').send(html)
})

const port = Number(process.env.PORT ?? 3000)
app.listen(port, '0.0.0.0', () => {
  console.log(`[server] listening on 0.0.0.0:${port}`)
  if (!supabaseUrl) console.warn('[server] SUPABASE_URL is not set')
  if (!admin) console.warn('[server] SUPABASE_SERVICE_ROLE_KEY is not set: attempt limit is client-side')
  if (!isMailConfigured) console.warn('[server] SMTP_HOST/SMTP_USER/SMTP_PASS are not set: mail disabled')
  if (!isGroqConfigured()) console.warn('[server] GROQ_API_KEY is not set: Agent 1 disabled')
})
