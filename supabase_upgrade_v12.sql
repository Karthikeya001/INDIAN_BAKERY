-- Idempotent upgrade v12: Customer Push Subscriptions, Google Wallet Pass Ready & Fresh-Batch Live Timer
-- Safe to run multiple times without wiping existing data.

-- 1. Allow 'customer' app_kind alongside 'owner' & 'counter' in push_subscriptions
alter table public.push_subscriptions
  drop constraint if exists push_subscriptions_app_kind_check;

alter table public.push_subscriptions
  add constraint push_subscriptions_app_kind_check
  check (app_kind in ('owner', 'counter', 'customer'));

-- 2. Live Fresh-Batch Countdown on bakery_settings
alter table public.bakery_settings
  add column if not exists fresh_batch_label text not null default '',
  add column if not exists fresh_batch_until timestamptz;
