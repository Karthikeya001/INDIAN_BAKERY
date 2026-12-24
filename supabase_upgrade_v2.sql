-- Idempotent upgrade for existing Indian Bakery Supabase projects (Safe to re-run)

-- Stage 2: Order rejection reason visible to customers
alter table public.orders
  add column if not exists reject_reason text default '';

-- Stage 3: Full Menu Editor columns (descriptions, badges, uploaded photos, hide/delete)
alter table public.menu_items
  add column if not exists description text not null default '',
  add column if not exists badge text not null default 'Fresh Counter',
  add column if not exists image_url text not null default '',
  add column if not exists is_hidden boolean not null default false,
  add column if not exists is_deleted boolean not null default false;

-- Stage 3: Public storage bucket for owner-uploaded dish & offer images
insert into storage.buckets (id, name, public)
values ('bakery-media', 'bakery-media', true)
on conflict (id) do update set public = true;

-- Stage 4: Feedback read status, Scheduled Offers (Banners & Combos), and Activity Log
alter table public.feedback
  add column if not exists is_read boolean not null default false;

create table if not exists public.offers (
  id text primary key,
  kind text not null check (kind in ('banner', 'combo')),
  title text not null,
  subtitle text not null default '',
  badge_text text not null default 'Offer',
  price integer,
  veg boolean not null default true,
  image_url text not null default '',
  active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_activity_log (
  id bigserial primary key,
  actor_email text not null,
  action_type text not null,
  summary text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_created_at on public.admin_activity_log (created_at desc);

-- Stage 4+: Editable WhatsApp, Call Phone, Storefront Identity & Address in Owner Console
alter table public.bakery_settings
  add column if not exists shop_tagline text not null default 'Fresh bakes by day. Midnight bites till 12.',
  add column if not exists hero_headline text not null default 'Freshly baked celebration cakes, ₹20 pastries, and hot café bites made daily in Padmavathi Colony. Pick up at the counter or order straight to your door until midnight.',
  add column if not exists shop_address text not null default 'Q23C+9VV, Hyderabad Rd, beside Himalayan Restaurant, Padmavathi Colony, Mahbubnagar, Telangana 509001',
  add column if not exists short_address text not null default 'Padmavathi Colony, Hyderabad Rd, Mahbubnagar',
  add column if not exists hours_counter text not null default '10:00 AM – 12:00 AM (Mon – Sun)',
  add column if not exists hours_delivery text not null default '8:00 AM – 9:00 PM (5 km web delivery)',
  add column if not exists whatsapp_number text not null default '919666669169',
  add column if not exists phone_display text not null default '096666 69169';

alter table public.offers enable row level security;
alter table public.admin_activity_log enable row level security;
