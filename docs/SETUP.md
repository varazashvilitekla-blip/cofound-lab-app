# CoFound Lab — setup guide (Phase 1)

This document lists **every manual step** required to make Phase 1 work.
The app itself is already implemented; nothing below changes the code.

Phase 1 (spec §14) covers: project scaffold, design system, auth (Google +
email/password with a 6-digit code), session persistence and PWA basics.
Nothing from later phases is included.

---

## 1. Environment variables

Set these in **Settings → Environment variables** (AppJet) and/or in `.env.local`
for local development. See `.env.example`.

| Variable | Where it is used | Notes |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Browser | Supabase → Project Settings → API → Project URL |
| `VITE_SUPABASE_ANON_KEY` | Browser | anon / public key (safe to expose) |
| `VITE_APP_URL` | Browser | Public base URL, e.g. `https://<your-app>.appjet.dev` |
| `SUPABASE_URL` | Server | Same project URL |
| `SUPABASE_ANON_KEY` | Server | Same anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | **Secret.** Only used by `/api/auth/attempt` |
| `APP_URL` | Server | Same public base URL |
| `SMTP_HOST` | Server | `smtp.gmail.com` |
| `SMTP_PORT` | Server | `465` (implicit TLS) |
| `SMTP_USER` | Server | Gmail address that sends notifications |
| `SMTP_PASS` | Server | Gmail **App Password** (16 chars, no spaces) |
| `EMAIL_FROM` | Server | e.g. `CoFound Lab <you@gmail.com>` |

`VITE_*` variables are inlined by Vite **at build time** — after changing them,
the app must be rebuilt/redeployed.

> There is **no Resend** integration. All email uses Gmail SMTP (spec update).

---

## 2. Supabase project

Project: **cofound-lab** (already connected to this branch in Settings).

### 2.1 Apply the migration

Run `supabase/migrations/0001_phase1_otp_attempts.sql` in the Supabase
**SQL Editor** (or `supabase db push` if you use the CLI).

It creates `public.otp_attempts`: the server-side counter of wrong 6-digit
codes. RLS is enabled with **no policies**, and `anon`/`authenticated` have no
grants — only the service role (our Node server) can read or write it.

### 2.2 Authentication → URL configuration

- **Site URL**: your public app URL, e.g. `https://<your-app>.appjet.dev`
- **Redirect URLs** (add both, plus `http://localhost:5173/**` for local dev):
  - `https://<your-app>.appjet.dev/auth/callback`
  - `https://<your-app>.appjet.dev/auth/callback?next=/auth/reset-password`

`/auth/callback` is the single landing route for Google OAuth and for email
links; it forwards to `?next=` (default `/onboarding`).

### 2.3 Authentication → Providers → Email

- Enable **Email** provider.
- **Confirm email: ON** (the 6-digit code flow depends on it).
- Minimum password length: **8** (matches client validation).

### 2.4 Authentication → Email Templates

The app verifies a **6-digit code typed in the app**, not a magic link, so each
template must contain the token placeholder `{{ .Token }}`.

**Confirm signup**

```html
<h2>CoFound Lab — დადასტურების კოდი</h2>
<p>შენი კოდი: <strong style="font-size:24px;letter-spacing:4px">{{ .Token }}</strong></p>
<p>კოდი იწურება 1 საათში.</p>
```

**Reset password (recovery)**

```html
<h2>CoFound Lab — პაროლის აღდგენა</h2>
<p>შენი კოდი: <strong style="font-size:24px;letter-spacing:4px">{{ .Token }}</strong></p>
<p>თუ ეს მოთხოვნა შენ არ გამოგზავნე, უგულებელყავი ეს წერილი.</p>
```

Subject lines (suggested): `CoFound Lab — დადასტურების კოდი` and
`CoFound Lab — პაროლის აღდგენის კოდი`.

Keep the code validity at the default (1 hour) or set it under
**Authentication → Providers → Email → Email OTP Expiration**.

### 2.5 Authentication → SMTP (custom SMTP, Gmail)

Supabase's built-in mailer is rate-limited, so use Gmail SMTP:

- Host: `smtp.gmail.com`
- Port: `465`
- Username: your Gmail address
- Password: a Gmail **App Password** (Google Account → Security →
  2-Step Verification → App passwords)
- Sender name: `CoFound Lab`
- Sender email: the same Gmail address

Then send a test email from the Supabase dashboard.

---

## 3. Google OAuth

1. **Google Cloud Console** → APIs & Services → Credentials →
   *Create credentials* → **OAuth client ID** → *Web application*.
2. Authorised JavaScript origin: `https://<your-app>.appjet.dev`
   (plus `http://localhost:5173` for local dev).
3. Authorised redirect URI (this is Supabase's callback, **not** the app):
   `https://<project-ref>.supabase.co/auth/v1/callback`
4. Copy the **Client ID** and **Client Secret** into
   Supabase → Authentication → Providers → **Google** → enable + paste → Save.
5. Fill in the OAuth consent screen (app name `CoFound Lab`, support email,
   privacy policy URL `https://<your-app>.appjet.dev/privacy`,
   terms URL `https://<your-app>.appjet.dev/rules`).

The app calls `signInWithOAuth({ provider: 'google', redirectTo: <app>/auth/callback })`.

---

## 4. PWA

- `public/manifest.webmanifest`, `public/sw.js` and `public/icons/*` are already
  in the repo. The service worker caches the shell and never caches `/api/*`.
- Icons are placeholders generated from the brand logo; replace
  `icon-192.png`, `icon-512.png` and `apple-touch-icon.png` with final artwork
  before store submission.
- Installability requires HTTPS — it works on the deployed AppJet URL.

---

## 5. Gmail SMTP for server-side notifications

`server/mailer.ts` uses `nodemailer` with `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASS`, `EMAIL_FROM`. In Phase 1 nothing is sent yet (reminders and
notifications arrive in Phase 4); the mailer and its health flag
(`GET /api/health` → `"mail": true|false`) are ready.

Checklist:

1. Create the Gmail App Password.
2. Set the five `SMTP_*` / `EMAIL_FROM` variables in Settings.
3. Redeploy and open `/api/health` — `mail` should be `true`.
4. Send a test message with any SMTP client (or the Supabase test button) to
   confirm the App Password works.

---

## 6. Local development

```bash
npm install
npm run dev          # Vite dev server on :5173 (client only, /api calls fail)
# or the full stack:
npm run build && npm start   # Express on :3000 serving dist + /api
```

`npm run typecheck`, `npm run build` must both pass.

## 7. Deployment

The app is a Node service: Express serves `dist/` and the `/api` routes on
`0.0.0.0:$PORT` (default 3000). `Dockerfile` is multi-stage (Node 26 Alpine,
non-root `node` user). Rebuild after changing any `VITE_*` variable.

---

## 8. What to test in Phase 1

1. Welcome screen → "Continue with Google" (returns signed in).
2. Welcome → email sign-up → 6-digit code arrives by email → verify → onboarding.
3. Wrong code 5× → input locks; resend after 60 s unlocks it.
4. Sign out from the profile tab, sign in again, reload — session persists.
5. Forgot password → code → new password → signed in.
6. `/rules` and `/privacy` open from the welcome footer.
7. Add to home screen (PWA) and reopen — still signed in.
