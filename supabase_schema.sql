-- Run this once in your Supabase SQL Editor (Project -> SQL Editor -> New Query)

create extension if not exists pgcrypto;

-- 1. Live Store Settings, Contact Numbers, Copy & Geofence Rules
create table if not exists public.bakery_settings (
  id integer primary key default 1 check (id = 1),
  shop_name text not null default 'INDIAN BAKERY',
  shop_tagline text not null default 'Fresh bakes by day. Midnight bites till 12.',
  hero_headline text not null default 'Freshly baked celebration cakes, ₹20 pastries, and hot café bites made daily in Padmavathi Colony. Pick up at the counter or order straight to your door until midnight.',
  shop_address text not null default 'Q23C+9VV, Hyderabad Rd, beside Himalayan Restaurant, Padmavathi Colony, Mahbubnagar, Telangana 509001',
  short_address text not null default 'Padmavathi Colony, Hyderabad Rd, Mahbubnagar',
  hours_counter text not null default '10:00 AM – 12:00 AM (Mon – Sun)',
  hours_delivery text not null default '8:00 AM – 9:00 PM (5 km web delivery)',
  whatsapp_number text not null default '919666669169',
  phone_display text not null default '096666 69169',
  shop_lat double precision not null default 16.753488,
  shop_lng double precision not null default 78.022172,
  cod_radius_km double precision not null default 5.0,
  prepay_radius_km double precision not null default 15.0,
  upi_id text not null default '',
  upi_name text not null default 'INDIAN BAKERY',
  fssai_number text not null default '',
  manual_open_override text not null default 'auto' check (manual_open_override in ('auto', 'open', 'closed')),
  delivery_enabled boolean not null default true,
  custom_cake_advance_pct integer not null default 50 check (custom_cake_advance_pct between 10 and 100),
  updated_at timestamptz not null default now()
);

insert into public.bakery_settings (id)
values (1)
on conflict (id) do nothing;

-- 2. Complete Menu Stock & Price Overrides (Hero + Full Counter Menu + Owner Custom Additions)
create table if not exists public.menu_items (
  id text primary key,
  name text not null,
  category text not null,
  group_name text not null default '',
  description text not null default '',
  badge text not null default 'Fresh Counter',
  image_url text not null default '',
  price integer not null check (price >= 10),
  swiggy_price integer,
  veg boolean not null default true,
  eggless_option boolean not null default false,
  bestseller boolean not null default false,
  in_stock boolean not null default true,
  is_featured boolean not null default false,
  is_hidden boolean not null default false,
  is_deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 3. Verified Google Customers & Blocklist
create table if not exists public.customers (
  sub text primary key,
  email text not null,
  name text not null,
  picture text default '',
  phone text default '',
  is_blocked boolean not null default false,
  block_reason text default '',
  owner_note text default '',
  orders_count integer not null default 0,
  total_spent integer not null default 0,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_customers_email on public.customers (email);

-- 4. Verified Orders, Custom Cakes & UPI UTR Queue
create table if not exists public.orders (
  id text primary key,
  customer_sub text references public.customers (sub) on delete set null,
  customer_name text not null,
  customer_email text not null,
  customer_phone text not null,
  order_mode text not null check (order_mode in ('Dine-In', 'Counter Pickup', '5km Delivery', 'Custom Cake')),
  table_number text default '',
  delivery_address text default '',
  notes text default '',
  items jsonb not null default '[]'::jsonb,
  subtotal integer not null check (subtotal >= 0),
  advance_due integer not null default 0 check (advance_due >= 0),
  payment_method text not null check (payment_method in ('COD', 'UPI_UTR')),
  upi_utr text default '',
  payment_status text not null default 'unpaid_cod'
    check (payment_status in ('unpaid_cod', 'pending_upi_verification', 'paid', 'rejected')),
  order_status text not null default 'new'
    check (order_status in ('new', 'accepted', 'preparing', 'ready', 'completed', 'cancelled')),
  reject_reason text default '',
  gps_lat double precision,
  gps_lng double precision,
  distance_km double precision,
  location_zone text not null default 'gps_denied'
    check (location_zone in ('table_qr', 'local_cod', 'prepay_15km', 'out_of_area', 'gps_denied')),
  pickup_date text default '',
  pickup_slot text default '',
  is_eggless_order boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_created_at on public.orders (created_at desc);
create index if not exists idx_orders_customer_sub on public.orders (customer_sub);
create unique index if not exists idx_orders_unique_utr on public.orders (upi_utr) where upi_utr <> '';

-- 5. Private Customer Feedback ("Tell the owner privately")
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  customer_sub text default '',
  customer_name text not null default 'Guest',
  customer_email text default '',
  rating integer not null check (rating between 1 and 5),
  category text not null default 'General',
  message text not null,
  order_id text default '',
  is_read boolean not null default false,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_feedback_created_at on public.feedback (created_at desc);

-- 6. Real Telemetry Events (Dish views, Add-to-tray, Table QR scans, Order submits)
create table if not exists public.analytics_events (
  id bigserial primary key,
  event_type text not null,
  product_id text default '',
  table_code text default '',
  customer_sub text default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_analytics_created_at on public.analytics_events (created_at desc);
create index if not exists idx_analytics_event_type on public.analytics_events (event_type);

-- 7. Scheduled Offers (Storefront Banners & Combos)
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

-- 8. Server-Verified Owner Activity Log
create table if not exists public.admin_activity_log (
  id bigserial primary key,
  actor_email text not null,
  action_type text not null,
  summary text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_created_at on public.admin_activity_log (created_at desc);

-- Enable Row Level Security with zero public anonymous policies (only server SERVICE_ROLE accesses these tables)
alter table public.bakery_settings enable row level security;
alter table public.menu_items enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.feedback enable row level security;
alter table public.analytics_events enable row level security;
alter table public.offers enable row level security;
alter table public.admin_activity_log enable row level security;
