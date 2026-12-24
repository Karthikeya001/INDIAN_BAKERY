-- Idempotent upgrade v6: Counter Heartbeat Check-In, Daily Backup Timestamp & Consistent 10 AM - 9 PM Delivery Hours
-- Safe to run multiple times without wiping existing data.

alter table public.bakery_settings
  add column if not exists last_counter_heartbeat_at timestamptz,
  add column if not exists counter_heartbeat_actor text not null default '',
  add column if not exists last_backup_exported_at timestamptz;

alter table public.bakery_settings
  alter column hours_delivery set default '10:00 AM – 9:00 PM (15 km UPI delivery)';

update public.bakery_settings
set hours_delivery = '10:00 AM – 9:00 PM (15 km UPI delivery)',
    updated_at = now()
where id = 1
  and hours_delivery in ('8:00 AM – 9:00 PM (5 km web delivery)', '');
