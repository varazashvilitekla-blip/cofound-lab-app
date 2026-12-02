import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isMailConfigured } from './mailer'
import { sendInviteAcceptedEmail, sendInviteReceivedEmail } from './invitations'
import { GroqError, isGroqConfigured } from './agents/groq'
import { AgentInputError, confirmProfileSave, handleProfileAssistant } from './agents/profile-assistant'
import { changePlan, designPlan, PlanError } from './agents/task-designer'
import { askProjectAssistant } from './agents/project-assistant'
import { isVoiceConfigured, transcribeAudio, VoiceError } from './agents/deepgram'
import { analyzeProfile, AnalystError } from './agents/profile-analyst'
import { runScheduler } from './scheduler'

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
    voice: isVoiceConfigured(),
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

/* ------------------------------ project rooms ----------------------------- */

const MAX_AUDIO_BYTES = 10 * 1024 * 1024
const AUDIO_TYPES = ['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-m4a']

function failAgent(res: import('express').Response, error: unknown, scope: string): void {
  if (error instanceof PlanError) {
    const map: Record<string, [number, string]> = {
      unauthorized: [401, 'unauthorized'],
      not_a_member: [403, 'not_a_member'],
      room_unavailable: [404, 'room_unavailable'],
      room_not_planning: [409, 'room_not_planning'],
      idea_limit_reached: [409, 'idea_limit_reached'],
      service_unavailable: [503, 'service_unavailable'],
      empty_message: [400, 'invalid_input'],
      message_too_long: [400, 'invalid_input'],
    }
    const [status, code] = map[error.message] ?? [502, 'agent_failed']
    res.status(status).json({ error: code })
    return
  }
  if (error instanceof VoiceError) {
    res.status(error.status).json({ error: error.code })
    return
  }
  if (error instanceof GroqError) {
    if (error.status === 429) {
      res.status(429).json({ error: 'ai_rate_limited' })
      return
    }
    res.status(502).json({ error: 'agent_failed' })
    return
  }
  console.error(`[${scope}] failed:`, (error as Error).message)
  res.status(502).json({ error: 'agent_failed' })
}

function readString(body: Record<string, unknown>, key: string, max: number): string {
  const value = body[key]
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** Agent 2: build the sprint plan (draft is stored, both members must confirm). */
app.post('/api/rooms/design', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`design:${auth.user.id}`, 6, 60_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }
  if (!isGroqConfigured()) {
    res.status(503).json({ error: 'ai_not_configured' })
    return
  }

  const body = (req.body ?? {}) as Record<string, unknown>
  const sprintId = readString(body, 'sprint_id', 40)
  if (!sprintId) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  try {
    const result = await designPlan({
      client: userClient(auth.token),
      admin,
      userId: auth.user.id,
      sprintId,
      note: readString(body, 'note', 1000),
    })
    res.json(result)
  } catch (error) {
    failAgent(res, error, 'rooms:design')
  }
})

/** Agent 2: change one idea of the plan (max 3 per sprint, enforced in SQL). */
app.post('/api/rooms/plan-change', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`planchange:${auth.user.id}`, 6, 60_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }
  if (!isGroqConfigured()) {
    res.status(503).json({ error: 'ai_not_configured' })
    return
  }

  const body = (req.body ?? {}) as Record<string, unknown>
  const sprintId = readString(body, 'sprint_id', 40)
  const instruction = readString(body, 'instruction', 1000)
  if (!sprintId || !instruction) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  try {
    const result = await changePlan({
      client: userClient(auth.token),
      admin,
      userId: auth.user.id,
      sprintId,
      instruction,
    })
    res.json(result)
  } catch (error) {
    failAgent(res, error, 'rooms:plan-change')
  }
})

/** Agent 3: room assistant, text or voice transcript. */
/** Agent 4: deterministic metrics + optional short summary for the caller's own profile. */
app.post('/api/agents/profile-analyst', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`analyst:${auth.user.id}`, 6, 60_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }
  try {
    const result = await analyzeProfile({
      client: userClient(auth.token),
      admin,
      userId: auth.user.id,
    })
    res.json(result)
  } catch (error) {
    if (error instanceof AnalystError) {
      res.status(error.status).json({ error: error.code })
      return
    }
    console.error('[server] profile-analyst failed', error)
    res.status(502).json({ error: 'agent_failed' })
  }
})

/* ------------------------------ invitations ------------------------------ */

/** Emails the invitee that an invitation arrived. Caller must be the inviter. */
app.post('/api/invitations/notify', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`invite:${auth.user.id}`, 30, 60_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }
  const raw = (req.body ?? {}) as { invite_id?: unknown }
  const inviteId = typeof raw.invite_id === 'string' ? raw.invite_id.trim() : ''
  if (!inviteId || !admin) {
    res.json({ sent: false, reason: 'unavailable' })
    return
  }
  const result = await sendInviteReceivedEmail(admin, auth.user.id, inviteId, publicAppUrl)
  res.json(result)
})

/** Emails the inviter that their invitation was accepted. Caller must be the invitee. */
app.post('/api/invitations/accepted', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`inviteok:${auth.user.id}`, 30, 60_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }
  const raw = (req.body ?? {}) as { invite_id?: unknown }
  const inviteId = typeof raw.invite_id === 'string' ? raw.invite_id.trim() : ''
  if (!inviteId || !admin) {
    res.json({ sent: false, reason: 'unavailable' })
    return
  }
  const result = await sendInviteAcceptedEmail(admin, auth.user.id, inviteId, publicAppUrl)
  res.json(result)
})

app.post('/api/agents/project-assistant', async (req, res) => {
  const auth = await requireUser(req)
  if (!auth) {
    res.status(401).json({ error: 'unauthorized' })
    return
  }
  if (!withinLimit(`roomai:${auth.user.id}`, 20, 60_000)) {
    res.status(429).json({ error: 'rate_limited' })
    return
  }
  if (!isGroqConfigured()) {
    res.status(503).json({ error: 'ai_not_configured' })
    return
  }

  const body = (req.body ?? {}) as Record<string, unknown>
  const sprintId = readString(body, 'sprint_id', 40)
  if (!sprintId) {
    res.status(400).json({ error: 'invalid_input' })
    return
  }

  const rawVoice = (body.voice ?? null) as Record<string, unknown> | null
  const voice =
    rawVoice && typeof rawVoice.transcript === 'string'
      ? {
          transcript: rawVoice.transcript.slice(0, 4000),
          confidence: Number(rawVoice.confidence ?? 0),
          duration: Number(rawVoice.duration ?? 0),
        }
      : null

  try {
    const result = await askProjectAssistant({
      client: userClient(auth.token),
      userId: auth.user.id,
      sprintId,
      message: readString(body, 'message', 4000),
      voice,
    })
    res.json(result)
  } catch (error) {
    failAgent(res, error, 'agents:project-assistant')
  }
})

/** Voice input: raw audio body -> Deepgram. The key never leaves the server. */
app.post(
  '/api/agents/transcribe',
  express.raw({ type: () => true, limit: MAX_AUDIO_BYTES }),
  async (req, res) => {
    const auth = await requireUser(req)
    if (!auth) {
      res.status(401).json({ error: 'unauthorized' })
      return
    }
    if (!withinLimit(`voice:${auth.user.id}`, 12, 60_000)) {
      res.status(429).json({ error: 'rate_limited' })
      return
    }
    if (!isVoiceConfigured()) {
      res.status(503).json({ error: 'voice_not_configured' })
      return
    }

    const sprintId = typeof req.query.sprint === 'string' ? req.query.sprint.trim() : ''
    if (!sprintId) {
      res.status(400).json({ error: 'invalid_input' })
      return
    }

    const contentType = (req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!AUDIO_TYPES.includes(contentType)) {
      res.status(415).json({ error: 'unsupported_audio' })
      return
    }

    const audio = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    if (audio.length === 0) {
      res.status(400).json({ error: 'invalid_input' })
      return
    }
    if (audio.length > MAX_AUDIO_BYTES) {
      res.status(413).json({ error: 'audio_too_large' })
      return
    }

    // Membership check through RLS: room_detail raises not_a_member otherwise.
    const client = userClient(auth.token)
    const { error: roomError } = await client.rpc('room_detail', { p_sprint: sprintId })
    if (roomError) {
      res.status(roomError.message.includes('not_a_member') ? 403 : 404).json({
        error: roomError.message.includes('not_a_member') ? 'not_a_member' : 'room_unavailable',
      })
      return
    }

    try {
      const transcript = await transcribeAudio(audio, contentType)
      res.json(transcript)
    } catch (error) {
      failAgent(res, error, 'agents:transcribe')
    }
  },
)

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
  if (!isGroqConfigured()) console.warn('[server] GROQ_API_KEY is not set: agents disabled')
  if (!isVoiceConfigured()) console.warn('[server] DEEPGRAM_API_KEY is not set: voice input disabled')

  // Hourly scheduler: claim_notification() makes each run idempotent per hour.
  if (admin) {
    const tick = () => {
      runScheduler(admin)
        .then((result) => {
          if (result.ran) console.log(`[scheduler] ${result.key} sent=${result.emails} failed=${result.failed}`)
        })
        .catch((error) => console.error('[scheduler] run failed:', (error as Error).message))
    }
    setTimeout(tick, 20_000).unref?.()
    setInterval(tick, 60 * 60 * 1000).unref?.()
  } else {
    console.warn('[server] scheduler disabled: no service-role client')
  }
})
