# CoFound Lab — MVP build spec (for the AppJet agent)

Save this file in the repo as `docs/SPEC.md` and treat it as the single source of truth. Build in the phases at the end; finish and verify one phase before starting the next. When something here is ambiguous, choose the simplest option that satisfies it and note it in `docs/DECISIONS.md`.

## 1. Product in one paragraph
CoFound Lab helps startup founders and students in Georgia find a co-founder or teammate by **working together before committing**. People meet through a Tinder-style swipe deck (mutual like = match), chat, then open a **Project Room**: an AI-generated 7–14 day trial project (never the founder's real idea) run on a To do / In progress / Done board. At the end everyone writes an anonymous, double-blind review, decides whether to continue, and a verified collaboration history is added to each profile. Positioning: "we don't sell introductions, we reduce partnership risk."

## 2. Platform and stack
- **Mobile-first installable PWA** (manifest, service worker, icons, `display: standalone`, portrait). Must feel like a native app on a phone: full-height screens, bottom tab bar, no browser-looking layout, safe-area insets, 44px minimum touch targets. On desktop, center the app in a 430px-wide phone frame, except the Project Room, which may expand to a 3-column layout ≥1024px.
- Frontend: React + TypeScript + Vite, React Router, Tailwind CSS. Swipe deck with `framer-motion` (drag + spring), board drag & drop with `@dnd-kit` (touch sensors on), PDF text extraction in the browser with `pdfjs-dist`.
- Backend: one small Node server (Hono or Express) in the same container that serves the built frontend and `/api/*` routes. Listen on `0.0.0.0` and `PORT`. Dockerfile included.
- **Supabase**: Postgres, Auth, Storage, Realtime (chat, board, notifications). Row Level Security on every table.
- **AI**: Groq, OpenAI-compatible Chat Completions with tool calling. Model `openai/gpt-oss-120b`, fallback `openai/gpt-oss-20b` on error/429. temperature 0. Calls happen **only on the server**.
- **Email**: Resend API from the server for notifications and reminders. Supabase Auth emails also go through Resend SMTP (configured in Supabase).
- Env vars (server only unless marked): `SUPABASE_URL`, `SUPABASE_ANON_KEY` (client too), `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL`. Never put secrets in the client bundle or the repo.
- Language: Georgian only in the MVP, but all UI strings live in `src/i18n/ka.json` (keys, no hard-coded text) so English can be added later.
- Font: **FiraGO** (self-host woff2 weights 400/500/600/700; fallback system-ui).

## 3. Design: copy Tinder's app design, recolor with the brand palette
Reproduce the **layout, components, motion and interaction patterns of the Tinder mobile app**: full-bleed swipe cards with rounded 16px corners and photo-first layout, gradient scrim at the bottom of the card with name/info in white, row of round floating action buttons under the card, LIKE / NOPE stamps that fade in while dragging, card rotation on drag, fly-out animation, "It's a Match" full-screen overlay, top bar with centered logo, bottom tab bar with icons only, matches row of round avatars above the message list, chat bubbles, profile screen with big avatar and "edit" chip. Do **not** use Tinder's logo, flame icon, name, or its pink/orange colors. Use an original logo mark (two overlapping rounded squares = "co-founding") and lucide icons.

Palette (replace every Tinder color with these):
| Token | Hex | Use |
|---|---|---|
| `brand` green | #133A2D | primary buttons, logo, headings, active tab icon, Like button, Done status (on light bg) |
| `bg` beige | #EEE5D9 | app background (~60%), text on dark surfaces |
| `accent` brick | #744339 | In progress, stress moment, notification badges, Nope button, logo detail (~5–10%) |
| `ink` charcoal | #2C2E29 | body text, dark sections, card scrim base |
| `surface` | #F7F2EA | cards, sheets, inputs (a lighter beige) |
| `error` | #B42318 | errors only, always with a ⚠ icon |
| `brick-light` | #C9877A | brick text/icons when they sit on green or charcoal |

Tinder gradient → `linear-gradient(135deg, #133A2D 0%, #744339 100%)` (primary CTA, logo, match overlay title). Card scrim → `linear-gradient(to top, rgba(44,46,41,.92), rgba(44,46,41,0) 55%)`.
Rules: never place green and charcoal blocks directly next to each other (similar darkness); brick text never on green/charcoal (use brick-light); status is never color-only (icon or word: ✓ დადასტურებულია, ⚠ შეცდომა, ⏳ მიმდინარე). Contrast WCAG AA.

Tone of voice in UI: address the user with "შენ"; short, friendly, businesslike; no exclamation marks, no marketing fluff. Examples: button "დაიწყე საცდელი პროექტი"; error "ფაილი ვერ აიტვირთა. სცადე თავიდან."; empty state "ჯერ მეჩი არ გაქვს. მოძებნე ადამიანი, ვისთანაც იმუშავებ."

## 4. Navigation and screens
Bottom tab bar (icons + badge dots, no labels, like Tinder): **აღმოჩენა** (swipe deck) · **მეჩები** · **ჩატი** · **პროექტები** · **პროფილი**. Top bar: logo center; left: notifications bell with badge; right: filters icon (on Discover) or settings gear (on Profile).

Public (not signed in):
1. Welcome `/` — Tinder-style welcome: full-screen gradient, logo, one-line value prop, buttons "Google-ით გაგრძელება" and "ელფოსტით რეგისტრაცია", link "უკვე გაქვს ანგარიში? შესვლა", footer links to rules/privacy.
2. Sign up / Sign in / Verify code / Forgot password `/auth/*` (see §5).
3. Rules & privacy `/rules`, `/privacy` (placeholder text, Georgian).

Signed in:
4. Onboarding `/onboarding` — multi-step like Tinder's: name → photo → role → skills → looking for → goal → hours → city → languages → bio/interests/links. Option on step 1: "შეავსე რეზიუმედან" → Profile Assistant (agent 1). Cannot use the app until the required fields are saved.
5. Discover `/discover` — swipe deck + filter sheet.
6. Profile detail `/u/:id` — expanded card (tap the card's ⓘ): all fields, collaboration history, public metrics.
7. Matches & invitations `/matches` — new matches row, pending likes count (Pro placeholder, blurred), match list.
8. Chat list `/chat` and conversation `/chat/:matchId` — text chat (realtime), "ზარი" button opens a Google Meet link (`https://meet.google.com/new`) in a new tab, primary button "დაიწყე საცდელი პროექტი" at the top of the conversation.
9. Projects `/projects` — my active and finished trial projects.
10. Project Room `/room/:id` (see §7).
11. Review `/room/:id/review` (see §8).
12. My profile `/me` + edit; Notifications `/notifications`; Settings `/settings` (personal info, password, email notifications on/off per type, pause profile, delete account, sign out).
13. Admin `/admin` (only `profiles.is_admin = true`): list reports, view reported profile/message, hide profile, resolve.

## 5. Authentication (email code verification is required)
Two ways to create an account and sign in:
- **Google**: Supabase OAuth (`signInWithOAuth({ provider: 'google' })`). Google already verified the email, so **no code step**; go straight to onboarding (or Discover if the profile exists).
- **Email + password**:
  - Sign up form: name, email, password (min 8 chars; hint under the field), checkbox "ვეთანხმები წესებს და კონფიდენციალურობის პოლიტიკას" (required, links open the pages).
  - Call `supabase.auth.signUp({ email, password, options: { data: { name } } })`. The account stays unconfirmed.
  - Go to **Verify screen**: "კოდი გაგზავნილია: {email}". **6 separate digit boxes** (auto-advance, paste a full code, numeric keyboard, `autocomplete="one-time-code"`). Verify with `supabase.auth.verifyOtp({ email, token, type: 'signup' })`.
  - Code expires after **10 minutes**. "კოდის თავიდან გაგზავნა" button disabled with a 60s countdown, then `supabase.auth.resend({ type: 'signup', email })`.
  - Max **5 wrong attempts** per code: count attempts in the server table `otp_attempts(email, attempts, window_started_at)` via `/api/auth/attempt`; after 5, lock the input and require "resend". Messages: wrong code "კოდი არასწორია. დაგრჩა {n} ცდა."; expired "კოდს ვადა გაუვიდა. მოითხოვე ახალი."
  - Edge cases: email already registered → "ასეთი ანგარიში უკვე არსებობს. შედი."; unverified user tries to sign in → resend the code and open the Verify screen.
- **Forgot password**: email → 6-digit code (`resetPasswordForEmail` with a template that shows `{{ .Token }}`; verify with `verifyOtp({ type: 'recovery' })`) → new password screen. **Change email** in Settings also requires a 6-digit code sent to the new address (`type: 'email_change'`).
- Supabase dashboard settings the human must apply (list them in `docs/SETUP.md` with exact clicks): Email provider ON, "Confirm email" ON, OTP expiry 600 s; email templates "Confirm signup", "Reset password", "Change email" changed to show `{{ .Token }}` as a large 6-digit code (Georgian text, brand colors) instead of a link; custom SMTP = Resend; Google provider with client ID/secret; Site URL and redirect URLs = `APP_URL`.
- Session persists (app reopens signed in). Protected routes redirect to `/`.

## 6. Discover, swipe and match
- Card: photo (or initials avatar on a gradient), name, role, city, weekly hours, goal, up to 5 skill chips, badge "✓ {n} დადასტურებული პროექტი" when `n>0`. Tap ⓘ to expand.
- Action buttons (Tinder order): ↺ undo last pass (1 per session in Free), ✕ pass (brick), ★ super invite with a short note (1/day Free) (green outline), ♥ like/invite (green). Swipe right = like, left = pass, up = super invite.
- Filters sheet: role(s), skills (multi-select tags), city or remote, weekly hours, goal. Persist filters per user.
- Deck query (server or RPC): completed profiles, not me, not paused/hidden, not already swiped by me, matching the filters; order by overlap of my `looking_for` with their `role` and shared interests, then recency. Load 20 at a time.
- Mutual like → create `matches` row (one per pair), show the "მეჩი გაქვს" overlay with both avatars and buttons "მისწერე" / "გააგრძელე ძებნა"; notify the other person (in app + email).
- Report/block on profile detail and in chat (creates `reports` row; blocking hides both ways).
- Empty states in Georgian per §3.

## 7. Project Room
Created from a match chat via "დაიწყე საცდელი პროექტი": a sheet asks for an optional area (EdTech, FinTech, მარკეტინგი, ბრენდინგი, ბიზნესი, any) and duration (7 / 10 / 14 days; default 7) and an optional start date (default tomorrow). The **other member must accept** the invitation (48 h; reminder after 24 h) before the Task Designer runs. Teams are 2–4 people (MVP UI creates 2; schema allows 4).

Room layout on phone: header (project name, days left, progress bar = done/total, stress-moment banner when active) and a segmented control **დაფა · ჩატი · AI · ფაილები**.
- **Board**: three fixed columns To do / In progress / Done shown as horizontally swipeable pages with a column switcher (phone); side-by-side on desktop. No custom columns, no labels. Card shows title, owner avatar, due date, files count, AI-instruction icon. Tap opens a bottom sheet: title, AI instruction, owner, due date, comments, attachments, buttons "გადაიტანე In progress-ში", "ჩაბარება" (submit: moves to Done with `done_at`). Long-press drag on touch, drag on desktop. Members can add a card (owner = self). Status colors with icons: To do (ink outline), In progress (brick ⏳), Done (green ✓ on light bg).
- **Chat**: realtime team chat inside the room.
- **AI**: Project Assistant chat (agent 3) with quick chips: "რა დაგვრჩა?", "შეაჯამე დღევანდელი ჩატი", "დაგვეხმარე დალაგებაში", "გააანალიზე ფაილი".
- **Files**: upload to Supabase Storage bucket `room-files` (private; members only), list with uploader and date, "შედეგის ატვირთვა" marks a file as the final result.
- Stress moment: on its date show the banner and notify members; the Task Designer defines what changes.
- End: when the end date passes or all tasks are Done and both press "დავასრულეთ", the room becomes read-only and the review opens.
- "Change idea" (Task Designer) allowed max **3 times** per match and only while no task is Done.

## 8. Reviews, decision and collaboration history
Order: **review first, then decision** (so a "no" doesn't color the review).
- Review form per teammate (anonymous, cannot be edited after sending; confirm dialog "გაგზავნის შემდეგ შეცვლა შეუძლებელია"):
  q1 დავალებების შესრულება (1–5), q2 ვადების დაცვა (1–5), q3 ცვლილებასთან (სტრეს-მომენტთან) გამკლავება (1–5), q4 უთანხმოების მართვა (1–5 or "უთანხმოება არ ყოფილა"), q5 კომუნიკაცია (1–5), q6 უნარების შესაბამისობა როლთან (1–5), q7 გააგრძელებდი ამ ადამიანთან მუშაობას? (კი / არა), q8 free text (optional, ≤500 chars).
- **Double blind**: reviews unlock for the reviewee only when all members have submitted or 7 days after the end date. Reminders day 1 and day 2.
- Then the joint decision: each member chooses "ვაგრძელებთ" / "არ ვაგრძელებთ"; both yes → status "partnership" and a short congratulation; otherwise → "find a new match" CTA. History stays on the profile in both cases.
- The reviewee can add one public reply comment per received review.

## 9. AI agents (port of the Colab LangGraph agents)
Implement each agent as a server module `server/agents/<name>.ts` with: a system prompt (Georgian, below), a list of tools as JSON-schema function definitions, a tool executor that reads/writes Supabase **with the caller's permissions checked**, and a loop: call Groq → run requested tools → send results back → repeat (max 6 iterations) → return the final text plus any structured payload. Keep per-thread history in `ai_threads` / `ai_messages`. **Sensitive actions are not executed by the model**: the tool returns `{ pending_confirmation: {...details} }`, the UI shows a confirm sheet with the details, and only the user's tap calls `/api/agents/confirm` which performs the write. All agents append these STYLE_RULES to their prompt:

```
სტილი:
- უპასუხე ქართულად (თუ მომხმარებელი ინგლისურად წერს, ინგლისურად), მიმართე „შენ“-ით.
- მოკლე, საქმიანი წინადადებები. არ გამოიყენო ძახილის ნიშანი (!), emoji და ფორმები „თქვენ“, „გსურთ“, „გვაცნობეთ“.
- მონაცემი აიღე მხოლოდ ინსტრუმენტებიდან. არ გამოიგონო ადამიანები, რიცხვები და ფაქტები.
- სენსიტიურ მოქმედებაზე დადასტურებას ტექსტით არ ითხოვ: პირდაპირ გამოიძახე ინსტრუმენტი, ის თავად გაჩერდება და ადამიანს ჰკითხავს. უარის შემთხვევაში თქვი, რომ მოქმედება არ შესრულდა.
დღეს არის {today} (თბილისი).
```
Shared enums: ROLES = მარკეტერი, დიზაინერი, დეველოპერი, ბიზნესი / პროდუქტი, სხვა · GOALS = მაქვს იდეა, ვეძებ იდეას, მინდა გუნდში ჩართვა · HOURS = 5-10, 10-20, 20+ (capacity 7.5 / 15 / 25 h per week).

### Agent 1 — Profile Assistant (`/api/agents/profile-assistant`)
Used in onboarding ("შეავსე რეზიუმედან"). Input: CV text (PDF text extracted in the browser with pdfjs, max 12 000 chars; if < 50 chars say it may be scanned and ask to paste text) or pasted text / LinkedIn About+Experience (it cannot open links). Tools: `get_profile_schema`, `validate_profile_draft(draft)`, `save_profile(draft)` (sensitive → confirm sheet showing every field). Validation: required name, email, role∈ROLES, 3–10 skills, looking_for ⊆ ROLES, goal∈GOALS, hours∈HOURS, city (or "დისტანციურად"), languages; bio ≤300 chars. The draft pre-fills the onboarding form; the user edits and confirms. Prompt:
```
შენ ხარ CoFound Lab-ის პროფილის ასისტენტი.
1. გამოიყენე ჩასმული ტექსტი. 2. get_profile_schema, მერე წყაროდან ამოიღე როლი, უნარები (3–10), გამოცდილება და ენები; როლი, goal და hours აირჩიე მხოლოდ დაშვებული მნიშვნელობებიდან.
3. დაწერე მოკლე bio (მაქს. 300 სიმბოლო) მხოლოდ წყაროს ფაქტებით.
4. ყოველი ცვლილების შემდეგ validate_profile_draft და შეცდომები პირდაპირ თქვი. რაც წყაროში არ წერია (კვირაში საათები, მიზანი), ცარიელი დატოვე და ჰკითხე. არ გამოიცნო.
5. როცა ყველა სავალდებულო ველი შევსებულია, save_profile.
LinkedIn-ის ბმულს ვერ წაიკითხავ: სთხოვე About და Experience ტექსტის ჩასმა.
```

### Agent 2 — Task Designer (`/api/agents/task-designer`)
Runs after the invitation is accepted, with `{matchId, members, area?, days, start_date}`. Tools:
- `get_team_profiles(user_ids)` → role, skills, hours, goal.
- `list_task_templates(area)` from table `task_templates` (seed the 5 templates below).
- `get_sprint_calendar(start_date, days)` → end date, Georgian public holidays inside the range from `https://date.nager.at/api/v3/PublicHolidays/{year}/GE` (cache per year in `holiday_cache`), working days, stress-moment date ≈ 55% of the sprint moved off holidays.
- `check_plan(members, tasks, start_date, days)` → issues: unknown owner, due date outside sprint or on a holiday, unbalanced load (difference > 1 task), estimated hours over capacity (`hours_per_week * days / 7`).
- `publish_sprint(...)` (sensitive) → creates `sprints` + `tasks` (status todo) after both members confirm in the room ("გამოვაქვეყნო ეს სპრინტი დაფაზე?"). Show the plan preview first.
- After publish: `get_sprint_plan`, `update_task` (title/instruction/owner/due; done tasks are frozen; re-run checks), `update_sprint` (goal, stress text, end date; 1–14 days), `replace_sprint_idea` (sensitive; only if no task is done; max 3 per match).
Seed templates: landing-test (მარკეტინგი: fictional product landing + interest test with 10 people; stages აუდიტორიის აღწერა, შეტყობინება და ტექსტი, ლენდინგი, ტესტი და დასკვნა), edtech-micro (EdTech: 5-minute interactive lesson prototype + 5 users' feedback), fintech-budget (FinTech: student budget calculator concept, design, working version), brand-sprint (ბრენდინგი: name, visual direction and 3 posts for a fictional café), market-research (ბიზნესი: quick niche analysis: size, competitors, 5 interviews). Prompt:
```
შენ ხარ CoFound Lab-ის დავალების დიზაინერი. დამფუძნებლები პარტნიორის არჩევამდე 1–14 დღიან საცდელ სპრინტზე ერთად მუშაობენ.
1. get_team_profiles. 2. list_task_templates: აირჩიე შაბლონი, რომელიც სფეროს და როლებს ერგება. 3. get_sprint_calendar.
4. შეადგინე გეგმა: თითო ადამიანზე 2–3 დავალება, თითოეულს owner, due_date, hours, instruction. ვადები უქმე დღეებზე არ დანიშნო. დაამატე ერთი სტრეს-მომენტი: რა იცვლება და რომელ დღეს.
5. check_plan; თუ პრობლემაა, გაასწორე და თავიდან შეამოწმე. 6. publish_sprint.
გამოქვეყნების შემდეგ ცვლილებისთვის ჯერ get_sprint_plan, მერე update_task / update_sprint / replace_sprint_idea. თუ ცვლილება ვერ გავიდა, ახსენი რატომ და შესთავაზე სწორი ვარიანტი.
პროექტი დამფუძნებლის რეალურ იდეას არ უნდა ეხებოდეს.
```

### Agent 3 — Project Assistant (`/api/agents/project-assistant`)
The AI tab in the room. Tools: `project_status` (done / left / overdue / days left), `list_tasks(status?, owner?)`, `suggest_priorities` (overdue first, then nearest deadline), `update_task_status(task_id, status)` (only when the user explicitly asks), `get_team_chat(limit)` (only for summary requests), `analyze_csv(csv_text)` (rows, columns, numeric column min/max/mean, empty cells; files ≤ 1 MB), `find_due_reminders`. It never writes messages on a member's behalf and never does a member's task. Prompt:
```
შენ ხარ CoFound Lab-ის Project Room-ის ასისტენტი (ორგანიზატორი).
ჯერ ამოიცანი თხოვნის ტიპი: სტატუსი, ჩატის შეჯამება, დალაგება, ფაილის ანალიზი.
- სტატუსი: project_status. დალაგება: suggest_priorities. ჩატის შეჯამება: get_team_chat (მხოლოდ ამ დროს კითხულობ ჩატს). ფაილი: analyze_csv, მერე მოკლე დასკვნა.
შეზღუდვები: გუნდის წევრის სახელით მესიჯს არ წერ და დავალებას მის ნაცვლად არ ასრულებ. ბარათს მხოლოდ მაშინ გადაადგილებ, როცა მომხმარებელი პირდაპირ გთხოვს.
```
Automatic reminders (no LLM needed): a scheduler in the Node server runs every hour and is idempotent via `notifications_sent(key)`: task due in 2 days and tomorrow → email + in-app to the owner; stress-moment day → all members; 3 days without activity in an active room → all members; review reminders day 1 and 2; invitation not accepted in 24 h.

### Agent 4 — Profile Analyst (`/api/agents/profile-analyst`)
Runs when reviews unlock and on profile view. Tools: `review_progress(sprint_id)`, `submit_review(...)` (sensitive), `get_received_reviews(user, sprint_id)` (returns locked until unlock; never reveals the author), `compute_profile_metrics(user)`, `add_review_comment(review_id, text)`.
`compute_profile_metrics` is deterministic code (no LLM): only completed sprints; sprints older than 12 months weigh 0.5; tasks taken, tasks done, completion %, on-time % (`done_at ≤ due_date`), on-time % for tasks due on/after the stress date, count of "continue = yes", reviews received; `full_analysis = completed sprints ≥ 2`. Traits only when full: საიმედოობა (completion %), დროის დაცვა (on-time %), სტრესის მართვა (after-stress on-time %) with levels ≥80 მაღალი, ≥50 საშუალო, else დაბალი. Then the LLM writes a 2–3 sentence summary **based only on these numbers** and saves it to `profiles.ai_summary`.
Visibility: metrics and project list public; traits + AI summary visible to others only if the user allows it or after a match; "growth area" visible only to the user. Prompt:
```
შენ ხარ CoFound Lab-ის პროფილის ანალიტიკოსი.
- რივიუს ტექსტს არ ცვლი, არ აფასებ, არ მონიშნავ და მის წონას არ ამცირებ. აჩვენებ ზუსტად ისე, როგორც დაიწერა. ავტორს არასოდეს ამხელ.
- რივიუები ჩანს მხოლოდ მაშინ, როცა get_received_reviews აბრუნებს locked=false.
- მაჩვენებლები და თვისებები მხოლოდ compute_profile_metrics-დან. შეჯამებას წერ მხოლოდ ამ რიცხვებზე დაყრდნობით, 2–3 წინადადებით. თუ full_analysis=false, შეჯამებას არ წერ და ამბობ, რომ მონაცემი ჯერ ცოტაა.
- გაგზავნილი რივიუ უცვლელია: თუ შეცვლას ან წაშლას გთხოვენ, პირდაპირ თქვი.
```

## 10. Data model (Supabase, all with RLS)
`profiles` (id = auth.users.id, name, email, photo_url, role, skills text[], looking_for text[], goal, hours, city, languages text[], bio, interests text[], linkedin, portfolio, is_complete, is_paused, is_hidden, is_admin, show_traits bool, ai_summary, metrics jsonb, filters jsonb, email_prefs jsonb, created_at) · `swipes` (swiper, target, action like|pass|super, note, created_at; unique pair) · `matches` (user_a, user_b, created_at, status active|partnership|ended, idea_changes int) · `messages` (match_id, sender, body, created_at) · `room_invites` (match_id, from, to, area, days, start_date, status, created_at) · `sprints` (match_id, name, goal, template_id, start_date, end_date, stress_date, stress_moment, members uuid[], status planning|active|review|closed) · `tasks` (sprint_id, title, instruction, owner, status todo|doing|done, due_date, hours, done_at, position) · `task_comments` · `room_messages` · `room_files` (sprint_id, uploader, path, name, size, is_result) · `reviews` (sprint_id, reviewer, reviewee, q1…q8, created_at; unique reviewer+reviewee+sprint; no update/delete policy) · `review_comments` · `decisions` (sprint_id, user, continue bool) · `notifications` (user, type, payload, read_at) · `notifications_sent` (key unique) · `reports` (reporter, target_user, message_id, reason, status) · `blocks` · `task_templates` · `holiday_cache` · `ai_threads` / `ai_messages` · `otp_attempts`.
RLS essentials: a user reads only completed, non-hidden, non-blocked profiles; reads messages only in their matches; reads room data only if in `sprints.members`; reads reviews about themselves only via a server endpoint that enforces the unlock rule and strips `reviewer`; nobody updates or deletes reviews. Storage buckets: `avatars` (public read), `room-files` (members only).

## 11. Notifications
In-app bell (realtime) for everything. Email (Resend, Georgian, brand-styled HTML, each type switchable in Settings): new invitation, new match, room invitation, task deadline in 2 days, stress moment, 3 days of inactivity, review opened, review reminders (day 1, 2), reviews unlocked / profile updated, decision result.

## 12. Business model hooks (UI only in MVP)
Freemium: free for everyone; "Pro" (placeholder screen, no payments) unlocks seeing who liked you, unlimited undo and super invites, advanced filters. Leave a sponsor/ad slot component on the Projects screen (hidden by default).

## 13. Out of scope for MVP
Built-in video calls (use the Meet link), AI match recommendations (filters only), AI moderation (admin by hand), partnership/equity template, sharing the profile with employers, English UI, native store apps.

## 14. Build phases (do them in order; after each phase run the build, fix errors, and give the human a short checklist of what to test)
1. Project scaffold (React/Vite PWA + Node server + Dockerfile), design tokens, FiraGO, i18n, tab bar shell, welcome screen, Supabase connection, full auth incl. Google, 6-digit email code, resend timer, attempt limit, forgot password; `docs/SETUP.md` with every manual Supabase / Google / Resend step.
2. Schema + RLS + seed (10 demo profiles with initials avatars, 5 task templates), onboarding, Agent 1, my profile + edit, settings.
3. Discover swipe deck + filters, matches, match overlay, realtime chat, report/block.
4. Room invitation, Agent 2, Project Room (board, chat, files, progress, stress moment), Agent 3, scheduler + emails.
5. Review, decision, Agent 4, collaboration history on profiles, notifications screen, admin panel, Pro placeholder.
6. Polish: empty/loading/error states, offline banner, PWA install prompt, accessibility pass, mobile Safari check.
