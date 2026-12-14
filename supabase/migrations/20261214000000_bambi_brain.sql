-- Bambi's brain inside Park Universe: voice notes, reminders, and small saved values
-- (pairing code, last briefing day, snow alert, saved Park Universe answers).
-- Only the "bambi" edge function (service role) reads or writes these; RLS is on with no policies,
-- so the app's normal sign-ins and the anon key cannot see them.
create table if not exists public.bambi_notes (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  text text not null check (length(text) between 1 and 500)
);
create table if not exists public.bambi_reminders (
  id bigint generated always as identity primary key,
  what text not null check (length(what) between 1 and 120),
  due timestamptz not null,
  label text not null,
  said boolean not null default false,
  pushed boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists bambi_reminders_waiting on public.bambi_reminders (due) where not said;
create table if not exists public.bambi_kv (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);
alter table public.bambi_notes enable row level security;
alter table public.bambi_reminders enable row level security;
alter table public.bambi_kv enable row level security;
revoke all on public.bambi_notes, public.bambi_reminders, public.bambi_kv from anon, authenticated;
comment on table public.bambi_notes is 'Bambi voice notes. Service role only (bambi edge function).';
comment on table public.bambi_reminders is 'Bambi reminders and timers. Service role only (bambi edge function).';
comment on table public.bambi_kv is 'Bambi small saved values and cached Park Universe answers. Service role only.';
