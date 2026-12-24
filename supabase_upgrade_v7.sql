-- Idempotent upgrade v7: Owner & Counter PWA Push Subscriptions + Daily Closing Summary Tracking
-- Safe to run multiple times without losing existing data.

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  p256dh text not null,
  auth text not null,
  actor_email text not null,
  actor_role text not null,
  app_kind text not null check (app_kind in ('owner', 'counter')),
  user_agent text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

drop policy if exists "deny_anon_push_subscriptions" on public.push_subscriptions;
create policy "deny_anon_push_subscriptions"
  on public.push_subscriptions
  for all
  using (false)
  with check (false);

alter table public.bakery_settings
  add column if not exists last_closing_summary_date text not null default '',
  add column if not exists last_closing_summary_sent_at timestamptz;
