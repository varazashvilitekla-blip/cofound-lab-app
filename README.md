# CoFound Lab — App

> Work together before you choose a co-founder.

A mobile PWA in Georgian that helps founders find a co-founder or team member and test how well they work together on a short trial project before committing.
BTU · Vibe Coding & AI Agents · final project.

- **Live app:** https://n05aoego83.dev.ap-jt.com
- **AI agents (Colab/LangGraph):** [cofound-lab-agent](https://github.com/varazashvilitekla-blip/cofound-lab-agent)

## How it works

1. **Sign up:** email + 6-digit code, or Google. Fill the profile by hand or from a CV (PDF).
2. **Discover:** Tinder-style cards. Swipe right on people whose role and goal fit yours; a mutual like is a match.
3. **Chat and invite:** send a 7, 10 or 14-day trial project invitation.
4. **Project room:** the AI builds a plan with tasks split by role (Georgian public holidays skipped). Track tasks, share documents and ask the AI or talk to it by voice.
5. **Review:** both sides rate the collaboration anonymously. Ratings open double-blind and feed the profile's history.

## AI agents

| Agent | What it does in the app |
|---|---|
| **Profile Assistant** | Fills the profile from a CV or chat; saves only after you confirm |
| **Task Designer** | Builds the trial plan: tasks, owners, deadlines on working days |
| **Project Assistant** | Answers "what's left / what's late", sets priorities; accepts voice questions (Deepgram, Georgian) |
| **Profile Analyst** | Turns finished projects and reviews into metrics and a short AI summary |

## Stack

React + TypeScript + Vite + Tailwind (PWA) · Node/Express server · Supabase (Postgres with RLS, Auth, Storage, Realtime) · Groq (`openai/gpt-oss-120b`, fallback `gpt-oss-20b`) · Deepgram `nova-3` · Gmail SMTP · deployed on AppJet.

## Structure

| Path | Purpose |
|---|---|
| `src/` | App screens and components |
| `server/` | API, the four agents, voice, email, scheduler |
| `shared/` | Profile schema and validation used by both sides |
| `supabase/migrations/` | Database schema, security rules and functions (run in order) |
| `docs/` | Spec, setup steps and design decisions |

## Run locally

1. `npm install`
2. Copy `.env.example` to `.env` and fill in Supabase, Groq, Deepgram and SMTP values (never commit them).
3. Run the SQL files in `supabase/migrations/` in order in the Supabase SQL editor.
4. `npm run dev` (app) and `npm run dev:server` (API) · production: `npm run build` then `npm start`.
