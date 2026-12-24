-- Idempotent upgrade v11: In-Shop Dine-In & Counter Only, Guest Count & Serving Preference,
-- Customer Loyalty Card Settings, Birthday Opt-In Reminders, and Customizable Google Review QR.
-- Safe to run multiple times without wiping existing data.

-- 1. Loyalty, Google Review QR & tighter In-Shop Counter Radius settings
alter table public.bakery_settings
  add column if not exists loyalty_enabled boolean not null default false,
  add column if not exists loyalty_target_visits integer not null default 5,
  add column if not exists loyalty_reward_text text not null default 'Free Pastry of your choice at the Counter',
  add column if not exists google_review_url text not null default '',
  add column if not exists google_review_headline text not null default 'Loved our bakes at Indian Bakery? Scan to share an honest Google Review!';

-- Tighten default 5km delivery radius down to 0.5km in-shop counter check when still at untouched default,
-- and disable delivery cleanly.
update public.bakery_settings
set delivery_enabled = false,
    cod_radius_km = case when cod_radius_km = 5.0 then 0.5 else cod_radius_km end,
    hours_delivery = 'In-Shop Dine-In & At-Counter Only (No Delivery)'
where id = 1;

-- 2. Customer Birthday Reminder Opt-In
alter table public.customers
  add column if not exists birthday_mmdd text not null default '',
  add column if not exists birthday_opt_in boolean not null default false;

-- 3. Order Dine-In Details (How many people + Eat at Table vs Takeaway Parcel)
alter table public.orders
  add column if not exists guest_count integer not null default 1,
  add column if not exists dining_preference text not null default 'Eat at Table';

-- 4. Update create_order_atomic cleanly with p_guest_count & p_dining_preference (preserving all v10 caps/locks)
drop function if exists public.create_order_atomic(
  text, text, text, text, text, text, text, text, text, text,
  jsonb, integer, integer, text, text, text, text,
  double precision, double precision, double precision, text,
  boolean, text, text, text, boolean, integer, integer
);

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
  p_window_minutes integer default 30,
  p_guest_count integer default 1,
  p_dining_preference text default 'Eat at Table'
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
  v_unpaid_phone_count integer;
  v_total_qty integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('orders:' || coalesce(p_customer_sub, '')));
  perform pg_advisory_xact_lock(hashtext('phone:' || coalesce(p_customer_phone, '')));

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

  if coalesce(p_subtotal, 0) <= 0 or coalesce(p_subtotal, 0) > 15000 then
    return jsonb_build_object('status', 'value_cap_exceeded');
  end if;

  select coalesce(sum(greatest(0, coalesce((elem->>'qty')::integer, 0))), 0)
  into v_total_qty
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as elem;

  if v_total_qty > 40 then
    return jsonb_build_object('status', 'quantity_cap_exceeded');
  end if;

  select count(*) into v_unpaid_phone_count
  from public.orders
  where customer_phone = coalesce(p_customer_phone, '')
    and coalesce(p_customer_phone, '') <> ''
    and order_status <> 'cancelled'
    and payment_status in ('unpaid_cod', 'awaiting_upi_payment', 'pending_upi_verification');

  if v_unpaid_phone_count >= 2 then
    return jsonb_build_object('status', 'phone_unpaid_limit');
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
    id, customer_sub, customer_name, customer_email, customer_phone, order_mode,
    table_number, delivery_address, notes, items, subtotal, advance_due,
    payment_method, upi_utr, payment_status, order_status, idempotency_key,
    gps_lat, gps_lng, distance_km, location_zone, claimed_via_table_qr,
    location_claim, pickup_date, pickup_slot, is_eggless_order,
    guest_count, dining_preference
  )
  values (
    p_order_id, p_customer_sub, p_customer_name, p_customer_email, p_customer_phone, p_order_mode,
    coalesce(p_table_number, ''), coalesce(p_delivery_address, ''), coalesce(p_notes, ''),
    coalesce(p_items, '[]'::jsonb), p_subtotal, p_advance_due, p_payment_method,
    coalesce(p_upi_utr, ''), p_payment_status, 'new', coalesce(p_idempotency_key, ''),
    p_gps_lat, p_gps_lng, p_distance_km, p_location_zone, coalesce(p_claimed_via_table_qr, false),
    coalesce(p_location_claim, ''), coalesce(p_pickup_date, ''), coalesce(p_pickup_slot, ''),
    coalesce(p_is_eggless_order, false),
    greatest(1, least(25, coalesce(p_guest_count, 1))),
    left(coalesce(nullif(trim(p_dining_preference), ''), 'Eat at Table'), 40)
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

revoke all on function public.create_order_atomic(
  text, text, text, text, text, text, text, text, text, text,
  jsonb, integer, integer, text, text, text, text,
  double precision, double precision, double precision, text,
  boolean, text, text, text, boolean, integer, integer, integer, text
) from public, anon, authenticated;

grant execute on function public.create_order_atomic(
  text, text, text, text, text, text, text, text, text, text,
  jsonb, integer, integer, text, text, text, text,
  double precision, double precision, double precision, text,
  boolean, text, text, text, boolean, integer, integer, integer, text
) to service_role;
