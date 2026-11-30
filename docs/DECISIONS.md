# Decisions

Product decisions that modify or clarify `docs/SPEC.md`. The spec stays the
single source of truth; where a decision here contradicts it, this file wins.

## 2026-11-30 — Supabase project is connected

The Supabase project **cofound-lab** is connected to this branch through
Settings. Consequences:

- The app is written against `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`
  (client) and `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` (server).
- SQL lives in `supabase/migrations/`; `0001_phase1_otp_attempts.sql` is applied
  to that project.
- Manual dashboard steps (URL config, providers, SMTP, email templates) are
  listed in `docs/SETUP.md`.

## 2026-11-30 — Email provider: Gmail SMTP, no Resend

Replaces the spec's Resend integration entirely.

- **Supabase Auth** sends its own mail through a **custom SMTP** provider:
  `smtp.gmail.com:465` with a **Gmail App Password**, configured by the project
  owner in the Supabase dashboard. Not part of the app code.
- **The Node server** sends notification and reminder mail (later phases) with
  **nodemailer**, reading `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
  `EMAIL_FROM` from the environment. See `server/mailer.ts`.
- `RESEND_API_KEY` is removed everywhere (code, env template, docs).
- The 6-digit code still comes from Supabase Auth, so the confirm-signup and
  recovery templates must contain `{{ .Token }}` (see `docs/SETUP.md` §2.4).

## 2026-11-30 — Implementation notes for Phase 1

- **Stack**: React 19 + TypeScript + Vite 8 + Tailwind CSS 4 (CSS-first
  `@theme` tokens in `src/index.css`), react-router 7, `@supabase/supabase-js`.
- **Server**: a small Express 5 service serves the built SPA and the `/api`
  routes (`/api/health`, `/api/auth/attempt`). One process, one port
  (`0.0.0.0:$PORT`, default 3000).
- **6-digit code**: verified with `supabase.auth.verifyOtp` (`type: 'signup'` or
  `'recovery'`), not a magic link.
- **Attempt limit (spec §14)**: 5 wrong codes per 10 minutes per email. The
  counter lives in `public.otp_attempts` and is written **only** by the server
  with the service role key, so a client cannot reset it. Without
  `SUPABASE_SERVICE_ROLE_KEY` the server reports `configured: false` and the
  client falls back to counting locally in the screen state.
- **Resend**: 60 s cooldown in the UI; a successful resend resets the counter.
- **Password minimum**: 8 characters (client + Supabase dashboard).
- **Georgian UI**: all copy is in `src/i18n/ka.json`; FiraGO is self-hosted in
  `public/fonts`. There is no language switcher in Phase 1.
- **Placeholders**: `/onboarding`, `/discover`, `/matches`, `/chat`,
  `/projects`, `/notifications`, `/settings` render an explicit "coming in the
  next phase" placeholder behind the auth guard, so navigation and session
  restore can be tested end to end. They are not features of Phase 1.
