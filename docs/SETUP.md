# CoFound Lab — setup guide (Phases 1–2)

This document lists **every manual step** required to make the app work. The
code is already implemented; nothing below changes it.

- **Phase 1** (spec §14): scaffold, design system, auth (Google + email/password
  with a 6-digit code), session persistence, PWA basics.
- **Phase 2** (spec §14.2): full schema + RLS, seed data, onboarding, Agent 1
  (profile assistant), my profile + edit, settings.

Later phases (Discover deck, matching, chat, sprints, notifications) are not
built yet.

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
| `GROQ_API_KEY` | Server | **Secret.** Groq key for Agent 1 (profile assistant) |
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

### 2.1 Apply the migrations (in this order)

Run these files in the Supabase **SQL Editor** (or `supabase db push` if you use
the CLI), top to bottom. All of them are idempotent, so re-running them is safe,
and each one is self-contained: it must run cleanly on an empty database.

> **Ordering rule:** every migration runs top-to-bottom without assuming a
> previous statement created something it needs. `0002` therefore starts with
> `set check_function_bodies = off;` — its SQL-language helpers reference
> `public.profiles` before that table exists, and without the flag a fresh run
> fails with `42P01 relation "public.profiles" does not exist`.

| # | File | What it does |
| --- | --- | --- |
| 1 | `supabase/migrations/0001_phase1_otp_attempts.sql` | `public.otp_attempts`: server-side counter of wrong 6-digit codes. RLS on, **no policies**; only the service role (our Node server) can read or write it. |
| 2 | `supabase/migrations/0002_phase2_schema_rls.sql` | Every table from spec §10 with RLS: `profiles`, `swipes`, `matches`, `blocks`, `reports`, `conversations`, `messages`, `sprints`, `sprint_members`, `tasks`, `task_assignments`, `reviews`, `notifications`, `ai_threads`, `ai_messages`, `task_templates`. Also the membership helper functions, the `avatars` storage bucket and its policies. |
| 3 | `supabase/migrations/0003_phase2_seed.sql` | 10 demo profiles (with `auth.users` rows that have no password and cannot sign in) and the 5 task templates from spec §9. |
| 4 | `supabase/migrations/0004_profile_backfill_upsert.sql` | Backfills a `profiles` row for every `auth.users` row that lacks one (accounts created before the signup trigger existed), re-asserts the `on_auth_user_created` trigger, and adds `save_my_profile(jsonb)` — an upsert keyed on `auth.uid()`. |
| 5 | `supabase/migrations/0005_phase3_discover_chat.sql` | Phase 3 RPCs: `discover_deck`, `swipe_profile` (creates the match on a mutual like), `undo_last_swipe`, `my_matches`, `my_match_detail`, `report_user`, `block_user`, `unblock_user`; enables the realtime publication for `messages` and `matches`. |
| 6 | `supabase/migrations/0006_phase4_rooms_agents.sql` | Phase 4 room tables (room_invites, sprints, tasks, task_comments, room_messages, room_files), plan store with the 3-change limit, both-member confirmation, room RPCs and the private `room-files` bucket. |
| 7 | `supabase/migrations/0007_phase5_reviews_decisions.sql` | Phase 5: `review_state`, `submit_review`, `add_review_comment`, `submit_decision`, deterministic `compute_profile_metrics`, `profile_history` with the visibility rules, and notification fan-out. |

> **Status:** `0001`–`0003` are applied (22 tables, 10 demo profiles, 5 task
templates). `0004` and `0005` still need to run — the Supabase connection in
Settings answers `401` ("sign in again") to the management API, so I cannot
apply them for you. Paste the two files into the SQL editor in the order above,
or re-authorize under **Settings → Supabase** and I will apply them next round.
>
> Until `0004` runs, an account created before the schema existed has no
> `profiles` row, so onboarding cannot save. `0005` is required for Discover,
> Matches and chat.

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

---

## 9. Phase 2 — data, onboarding and Agent 1

### 9.1 What Phase 2 adds

- Migrations `0002` (schema + RLS + `avatars` bucket) and `0003` (seed).
- Onboarding wizard `/onboarding`, my profile `/me`, edit `/profile/edit` and
  `/settings` — Georgian, behind the auth guard.
- **Agent 1 — Profile Assistant** on the server:
  `POST /api/agents/profile-assistant` (Groq + tool calling) and
  `POST /api/agents/profile-save` (writes only after the user confirms).
  `DELETE /api/account` deletes the signed-in account.
- `shared/profile-schema.ts` holds roles, goals, hours, languages and validation
  once, imported by the forms, the screens and the agent, so rules cannot drift.

### 9.2 How the agent's write is protected (spec §9)

1. The user types, pastes a CV, or uploads a PDF — PDF text is extracted **in the
   browser** (`pdfjs-dist`), so the file never leaves the device.
2. The agent fills a draft with `update_draft` (safe) and calls `save_profile`
   (sensitive) once the draft is complete.
3. The server does **not** save: it returns a pending confirmation with a token
   (10-minute TTL) and the list of changed fields.
4. The sheet shows the diff; only **შენახვა** writes the profile.
5. Turns are stored in `ai_threads` / `ai_messages`, owner-only RLS.

### 9.3 Health flags

`GET /api/health` → `{ ok, supabase, attempts_store, mail, ai }`. `attempts_store`
is `true` when the service-role key works, `ai` is `true` when `GROQ_API_KEY` is
set.

### 9.4 What to test in Phase 2

1. Sign up / sign in → onboarding opens, step counter 1/3 → 3/3.
2. Paste a CV → „შემივსე CV-დან“ → agent proposes values → confirm sheet → save
   → profile complete → Discover opens.
3. My profile shows the saved data; edit a field, save, reload — it persists.
4. Settings: toggle email preferences / pause / hide, reload — still saved.
5. Settings → sign out → sign in → straight to Discover (no onboarding).
6. `GET /api/health` shows `attempts_store: true`, `mail: true`, `ai: true`.

Demo profiles (needed for the Discover deck in Phase 3) only exist after `0003`
is applied.

## Phase 4 — trial project rooms

Apply the migrations in this exact order in the Supabase SQL editor (each file is self-contained and runs cleanly on an empty DB):

   1. 0001_phase1_otp_attempts.sql
   2. 0002_phase2_schema_rls.sql
   3. 0003_phase2_seed.sql
   4. 0004_profile_backfill_upsert.sql
   5. 0005_phase3_discover_chat.sql
   6. 0006_phase4_rooms_agents.sql
   7. 0007_phase5_reviews_decisions.sql

`0006_phase4_rooms_agents.sql` creates the room tables (room_invites, sprints, tasks, task_comments, room_messages, room_files), the plan store with the 3-change limit, both-member confirmation, the room RPCs used by the UI and the private `room-files` storage bucket.

### Environment variables (Settings → Environment variables)

| Name | Purpose |
| --- | --- |
| `GROQ_API_KEY` | Agent 1 / 2 / 3 |
| `DEEPGRAM_API_KEY` | Voice transcription for Agent 3 (`/api/health` → `voice:true`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | nodemailer notifications and reminders (Gmail SMTP) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Supabase access; the service-role key is required for the hourly scheduler |

### Scheduler

The server runs an hourly tick that only sends what it has not sent for the current hour (claim_notification makes each run idempotent): task reminders, the stress-moment notice, inactive-project nudges and invitation reminders. Nothing needs to be configured in Supabase — it starts with the server when the service-role key is present.

## Phase 5 — reviews, decision, history, notifications

Run `0007_phase5_reviews_decisions.sql` after `0006`. It adds no new tables: it puts the review lifecycle on the existing `reviews`, `review_comments`, `decisions` and `notifications` tables from `0002`, plus the deterministic metric functions. Reviews unlock for the reviewee when every member has submitted or 7 days after the sprint end date, a review can never be edited (no update/delete policy exists), and the joint decision opens only after you submit your own review. Agent 4 needs `GROQ_API_KEY`; without it the metrics are still computed and only the summary is skipped.
