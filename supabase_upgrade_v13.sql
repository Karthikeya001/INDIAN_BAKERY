-- Idempotent upgrade v13: Persistent Table & Counter QRs + Clear/Reset Epoch
-- Safe to run multiple times without wiping existing data.

alter table public.bakery_settings
  add column if not exists saved_table_qrs jsonb not null default '[]'::jsonb,
  add column if not exists table_qr_epoch integer not null default 1;
