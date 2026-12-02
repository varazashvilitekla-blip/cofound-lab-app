-- Phase 1 — server-side attempt counter for the 6-digit email code.
-- Written only by the Node server using SUPABASE_SERVICE_ROLE_KEY.
-- RLS is enabled with no policies, so anon/authenticated clients cannot read or
-- write it (the service role bypasses RLS).

create table if not exists public.otp_attempts (
  email text primary key,
  attempts integer not null default 0,
  window_started_at timestamptz not null default now(),
  locked boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint otp_attempts_email_length check (char_length(email) <= 254),
  constraint otp_attempts_attempts_range check (attempts >= 0)
);

comment on table public.otp_attempts is
  'Phase 1: wrong-code counter per email for the 6-digit OTP. Server-only.';

alter table public.otp_attempts enable row level security;

-- Deliberately no policies: nobody but the service role may touch this table.
revoke all on public.otp_attempts from anon, authenticated;
grant all on public.otp_attempts to service_role;

create index if not exists otp_attempts_updated_at_idx
  on public.otp_attempts (updated_at);
