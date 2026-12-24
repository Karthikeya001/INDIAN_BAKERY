-- Idempotent upgrade v4: Server-first orders, bank-verified UPI, idempotency, fixed size pricing & atomic rate limits
-- Safe to run multiple times without wiping existing data.

-- 1. Menu size price overrides (fixed server price per size label)
alter table public.menu_items
  add column if not exists size_prices jsonb not null default '{}'::jsonb;

-- 2. Orders: idempotency, payment verification audit/gateway columns, and location/QR claims
alter table public.orders
  add column if not exists idempotency_key text not null default '',
  add column if not exists verified_amount integer,
  add column if not exists verified_utr text not null default '',
  add column if not exists verification_source text not null default '',
  add column if not exists verified_by text not null default '',
  add column if not exists verified_at timestamptz,
  add column if not exists gateway_payment_id text not null default '',
  add column if not exists claimed_via_table_qr boolean not null default false,
  add column if not exists location_claim text not null default '';

alter table public.orders
  drop constraint if exists orders_payment_status_check;

alter table public.orders
  add constraint orders_payment_status_check
  check (payment_status in ('unpaid_cod', 'awaiting_upi_payment', 'pending_upi_verification', 'paid', 'rejected'));

alter table public.orders
  drop constraint if exists orders_location_zone_check;

alter table public.orders
  add constraint orders_location_zone_check
  check (location_zone in ('table_qr', 'local_cod', 'counter_pickup', 'prepay_15km', 'out_of_area', 'gps_denied'));

create unique index if not exists idx_orders_customer_idempotency
  on public.orders (customer_sub, idempotency_key)
  where idempotency_key <> '';

create index if not exists idx_orders_customer_created_at
  on public.orders (customer_sub, created_at desc);

create index if not exists idx_analytics_created_event
  on public.analytics_events (created_at desc, event_type);

-- 3. Rate-limit bucket table for anonymous/authenticated endpoint throttling (server-only via RLS)
create table if not exists public.rate_limit_buckets (
  bucket_key text not null,
  window_start timestamptz not null,
  hit_count integer not null default 0,
  primary key (bucket_key, window_start)
);

alter table public.rate_limit_buckets enable row level security;

-- 4. Atomic Order Creation RPC (advisory lock prevents parallel 5-order bypass + enforces idempotency)
create or replace function public.create_order_atomic(
  p_order_id text,
  p_customer_sub text,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_customer_picture text,
  p_order_mode text,
  p_table_number text,
  p_delivery_address text,
  p_notes text,
  p_items jsonb,
  p_subtotal integer,
  p_advance_due integer,
  p_payment_method text,
  p_upi_utr text,
  p_payment_status text,
  p_idempotency_key text,
  p_gps_lat double precision,
  p_gps_lng double precision,
  p_distance_km double precision,
  p_location_zone text,
  p_claimed_via_table_qr boolean,
  p_location_claim text,
  p_pickup_date text,
  p_pickup_slot text,
  p_is_eggless_order boolean,
  p_max_per_window integer default 5,
  p_window_minutes integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.orders%rowtype;
  v_inserted public.orders%rowtype;
  v_recent_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('orders:' || coalesce(p_customer_sub, '')));

  if coalesce(p_idempotency_key, '') <> '' then
    select * into v_existing
    from public.orders
    where customer_sub = p_customer_sub
      and idempotency_key = p_idempotency_key
    limit 1;

    if found then
      return jsonb_build_object('status', 'deduplicated', 'order', to_jsonb(v_existing));
    end if;
  end if;

  select count(*) into v_recent_count
  from public.orders
  where customer_sub = p_customer_sub
    and created_at >= now() - make_interval(mins => greatest(1, p_window_minutes));

  if v_recent_count >= greatest(1, p_max_per_window) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.customers (sub, email, name, picture, phone, last_seen_at)
  values (
    p_customer_sub,
    coalesce(p_customer_email, ''),
    coalesce(p_customer_name, 'Customer'),
    coalesce(p_customer_picture, ''),
    coalesce(p_customer_phone, ''),
    now()
  )
  on conflict (sub) do update
  set email = excluded.email,
      name = excluded.name,
      picture = case when excluded.picture <> '' then excluded.picture else public.customers.picture end,
      phone = case when excluded.phone <> '' then excluded.phone else public.customers.phone end,
      last_seen_at = now();

  insert into public.orders (
    id,
    customer_sub,
    customer_name,
    customer_email,
    customer_phone,
    order_mode,
    table_number,
    delivery_address,
    notes,
    items,
    subtotal,
    advance_due,
    payment_method,
    upi_utr,
    payment_status,
    order_status,
    idempotency_key,
    gps_lat,
    gps_lng,
    distance_km,
    location_zone,
    claimed_via_table_qr,
    location_claim,
    pickup_date,
    pickup_slot,
    is_eggless_order
  )
  values (
    p_order_id,
    p_customer_sub,
    p_customer_name,
    p_customer_email,
    p_customer_phone,
    p_order_mode,
    coalesce(p_table_number, ''),
    coalesce(p_delivery_address, ''),
    coalesce(p_notes, ''),
    coalesce(p_items, '[]'::jsonb),
    p_subtotal,
    p_advance_due,
    p_payment_method,
    coalesce(p_upi_utr, ''),
    p_payment_status,
    'new',
    coalesce(p_idempotency_key, ''),
    p_gps_lat,
    p_gps_lng,
    p_distance_km,
    p_location_zone,
    coalesce(p_claimed_via_table_qr, false),
    coalesce(p_location_claim, ''),
    coalesce(p_pickup_date, ''),
    coalesce(p_pickup_slot, ''),
    coalesce(p_is_eggless_order, false)
  )
  returning * into v_inserted;

  update public.customers
  set orders_count = (
        select count(*) from public.orders
        where customer_sub = p_customer_sub and order_status <> 'cancelled'
      ),
      total_spent = (
        select coalesce(sum(subtotal), 0) from public.orders
        where customer_sub = p_customer_sub and order_status <> 'cancelled'
      ),
      last_seen_at = now()
  where sub = p_customer_sub;

  return jsonb_build_object('status', 'created', 'order', to_jsonb(v_inserted));
end;
$$;

-- 5. Atomic Feedback Submission RPC
create or replace function public.submit_feedback_atomic(
  p_customer_sub text,
  p_customer_name text,
  p_customer_email text,
  p_rating integer,
  p_category text,
  p_message text,
  p_order_id text,
  p_max_per_hour integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recent_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('feedback:' || coalesce(p_customer_sub, '')));

  select count(*) into v_recent_count
  from public.feedback
  where customer_sub = p_customer_sub
    and created_at >= now() - interval '60 minutes';

  if v_recent_count >= greatest(1, p_max_per_hour) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  insert into public.feedback (
    customer_sub,
    customer_name,
    customer_email,
    rating,
    category,
    message,
    order_id
  )
  values (
    p_customer_sub,
    p_customer_name,
    coalesce(p_customer_email, ''),
    p_rating,
    p_category,
    p_message,
    coalesce(p_order_id, '')
  );

  return jsonb_build_object('status', 'created');
end;
$$;

-- 6. Atomic Analytics Rate-Limiting RPC
create or replace function public.track_analytics_event_atomic(
  p_bucket_key text,
  p_event_type text,
  p_product_id text,
  p_table_code text,
  p_customer_sub text,
  p_source text,
  p_limit integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_win timestamptz := date_trunc('minute', now());
  v_count integer;
begin
  perform pg_advisory_xact_lock(hashtext('analytics:' || coalesce(p_bucket_key, '')));

  delete from public.rate_limit_buckets
  where window_start < now() - interval '15 minutes';

  insert into public.rate_limit_buckets (bucket_key, window_start, hit_count)
  values (p_bucket_key, v_win, 1)
  on conflict (bucket_key, window_start) do update
  set hit_count = public.rate_limit_buckets.hit_count + 1
  returning hit_count into v_count;

  if v_count > greatest(1, p_limit) then
    return jsonb_build_object('allowed', false, 'count', v_count);
  end if;

  insert into public.analytics_events (
    event_type,
    product_id,
    table_code,
    customer_sub,
    metadata
  )
  values (
    p_event_type,
    coalesce(p_product_id, ''),
    coalesce(p_table_code, ''),
    coalesce(p_customer_sub, ''),
    jsonb_build_object('source', coalesce(p_source, ''))
  );

  return jsonb_build_object('allowed', true, 'count', v_count);
end;
$$;
