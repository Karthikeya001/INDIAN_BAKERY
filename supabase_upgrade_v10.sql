-- Idempotent upgrade v10: Hardened Function Privileges, Atomic Row-Locked Cancel/Verify/Cash RPCs,
-- UTR Resubmission Limits, Refund Review Alerts & Per-Phone Unpaid Order Caps.
-- Safe to run multiple times without wiping existing data.

-- 1. Track per-order UTR submission attempts (limit retries/resubmissions)
alter table public.orders
  add column if not exists utr_submit_count integer not null default 0;

-- 2. Replace create_order_atomic with subtotal cap (<= 15000), total unit cap (<= 40),
-- and atomic per-phone unpaid active orders cap (<= 2)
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
    location_claim, pickup_date, pickup_slot, is_eggless_order
  )
  values (
    p_order_id, p_customer_sub, p_customer_name, p_customer_email, p_customer_phone, p_order_mode,
    coalesce(p_table_number, ''), coalesce(p_delivery_address, ''), coalesce(p_notes, ''),
    coalesce(p_items, '[]'::jsonb), p_subtotal, p_advance_due, p_payment_method,
    coalesce(p_upi_utr, ''), p_payment_status, 'new', coalesce(p_idempotency_key, ''),
    p_gps_lat, p_gps_lng, p_distance_km, p_location_zone, coalesce(p_claimed_via_table_qr, false),
    coalesce(p_location_claim, ''), coalesce(p_pickup_date, ''), coalesce(p_pickup_slot, ''),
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

-- 3. Atomic Row-Locked Order Cancellation (FOR UPDATE)
-- Flags refund_due and creates an Owner Alert if ANY money was received or a UTR was submitted.
create or replace function public.cancel_order_atomic(
  p_order_id text,
  p_reject_reason text,
  p_actor_email text,
  p_actor_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_updated public.orders%rowtype;
  v_reason text := left(trim(coalesce(p_reject_reason, '')), 160);
  v_needs_refund boolean;
  v_next_pay text;
begin
  if length(v_reason) < 3 then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Cancelling an order requires a clear reason.');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'code', 404, 'error', 'Order not found.');
  end if;

  if v_order.order_status in ('completed', 'cancelled') then
    return jsonb_build_object(
      'status', 'conflict',
      'code', 409,
      'error', 'Order is already ' || v_order.order_status || ' and cannot be cancelled again.'
    );
  end if;

  v_needs_refund :=
    v_order.payment_status in ('paid', 'pending_upi_verification', 'refund_due')
    or coalesce(v_order.verified_amount, 0) > 0
    or coalesce(v_order.upi_utr, '') <> ''
    or coalesce(v_order.verified_utr, '') <> '';

  v_next_pay := case when v_needs_refund then 'refund_due' else v_order.payment_status end;

  update public.orders
  set order_status = 'cancelled',
      payment_status = v_next_pay,
      reject_reason = v_reason,
      updated_at = now()
  where id = p_order_id
  returning * into v_updated;

  update public.customers
  set orders_count = (
        select count(*) from public.orders
        where customer_sub = v_order.customer_sub and order_status <> 'cancelled'
      ),
      total_spent = (
        select coalesce(sum(subtotal), 0) from public.orders
        where customer_sub = v_order.customer_sub and order_status <> 'cancelled'
      )
  where sub = v_order.customer_sub;

  if v_needs_refund then
    insert into public.owner_alerts (
      alert_type, severity, title, detail, actor_email, old_value, new_value, acknowledged
    )
    values (
      'refund_review_needed',
      'high',
      'Refund Review Needed · ' || v_order.id,
      left('Order ' || v_order.id || ' cancelled by ' || coalesce(p_actor_email, 'staff') || ' with payment/UTR on file (₹' || coalesce(v_order.verified_amount, v_order.subtotal) || ', UTR: ' || coalesce(nullif(v_order.upi_utr, ''), 'none') || '). Reason: ' || v_reason, 300),
      left(coalesce(p_actor_email, ''), 120),
      left(v_order.payment_status, 160),
      'refund_due',
      false
    );
  end if;

  insert into public.admin_activity_log (
    actor_email, actor_role, action_type, target_id, old_values, new_values, summary
  )
  values (
    left(coalesce(p_actor_email, 'staff'), 120),
    left(coalesce(p_actor_role, 'staff'), 20),
    'cancel_order_atomic',
    v_order.id,
    jsonb_build_object('order_status', v_order.order_status, 'payment_status', v_order.payment_status),
    jsonb_build_object('order_status', 'cancelled', 'payment_status', v_next_pay, 'reject_reason', v_reason),
    left('Cancelled ' || v_order.id || ' (' || v_reason || ')', 240)
  );

  return jsonb_build_object('status', 'ok', 'order', to_jsonb(v_updated), 'refundReviewFlagged', v_needs_refund);
end;
$$;

-- 4. Atomic Row-Locked Bank UPI Verification (FOR UPDATE)
create or replace function public.verify_upi_payment_atomic(
  p_order_id text,
  p_entered_amount integer,
  p_entered_utr text,
  p_actor_email text,
  p_actor_role text,
  p_sold_out_items text[] default '{}'::text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_updated public.orders%rowtype;
  v_submitted_utr text;
  v_clean_utr text;
  v_expected integer;
  v_has_sold_out boolean := coalesce(cardinality(p_sold_out_items), 0) > 0;
  v_next_status text;
  v_next_pay text;
  v_reason text := '';
begin
  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'code', 404, 'error', 'Order not found.');
  end if;

  if v_order.payment_method <> 'UPI_UTR' then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Only UPI orders require bank-app UTR verification.');
  end if;

  if v_order.payment_status in ('paid', 'refund_due', 'refunded') then
    return jsonb_build_object('status', 'conflict', 'code', 409, 'error', 'This UPI payment was already verified by another tap.');
  end if;

  if v_order.order_status = 'cancelled' then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Cannot verify payment on a cancelled order.');
  end if;

  v_submitted_utr := upper(regexp_replace(coalesce(v_order.upi_utr, ''), '[^A-Za-z0-9]', '', 'g'));
  v_clean_utr := upper(regexp_replace(coalesce(p_entered_utr, ''), '[^A-Za-z0-9]', '', 'g'));

  if length(v_clean_utr) < 10 or length(v_clean_utr) > 22 then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Enter the full 10-22 character UTR shown in your bank/UPI app.');
  end if;

  if v_submitted_utr = '' then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Customer has not submitted a UTR yet.');
  end if;

  if v_clean_utr <> v_submitted_utr then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Bank UTR mismatch: entered ' || v_clean_utr || ' does not match customer UTR ' || v_submitted_utr || '.');
  end if;

  v_expected := case when coalesce(v_order.advance_due, 0) > 0 then v_order.advance_due else greatest(0, v_order.subtotal) end;
  if coalesce(p_entered_amount, 0) <= 0 or p_entered_amount <> v_expected then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Amount mismatch: bank app ₹' || coalesce(p_entered_amount, 0) || ' does not match expected ₹' || v_expected || '.');
  end if;

  if v_has_sold_out then
    v_next_status := 'cancelled';
    v_next_pay := 'refund_due';
    v_reason := left('Sold out during payment: ' || array_to_string(p_sold_out_items, ', '), 160);
  else
    v_next_status := case when v_order.order_status = 'new' then 'accepted' else v_order.order_status end;
    v_next_pay := 'paid';
    v_reason := '';
  end if;

  update public.orders
  set payment_status = v_next_pay,
      order_status = v_next_status,
      verified_amount = p_entered_amount,
      verified_utr = v_clean_utr,
      verification_source = 'manual_staff',
      verified_by = left(coalesce(p_actor_email, 'owner'), 120),
      verified_at = now(),
      reject_reason = v_reason,
      updated_at = now()
  where id = p_order_id
  returning * into v_updated;

  if v_has_sold_out then
    insert into public.owner_alerts (
      alert_type, severity, title, detail, actor_email, old_value, new_value, acknowledged
    )
    values (
      'payment_sold_out_conflict',
      'high',
      'Sold Out During Payment · ' || v_order.id,
      left('Verified ₹' || p_entered_amount || ' (UTR ' || v_clean_utr || ') but sold out: ' || array_to_string(p_sold_out_items, ', ') || '. Marked refund_due.', 300),
      left(coalesce(p_actor_email, 'staff'), 120),
      'pending_upi_verification',
      'refund_due',
      false
    );
  end if;

  insert into public.admin_activity_log (
    actor_email, actor_role, action_type, target_id, old_values, new_values, summary
  )
  values (
    left(coalesce(p_actor_email, 'staff'), 120),
    left(coalesce(p_actor_role, 'staff'), 20),
    case when v_has_sold_out then 'sold_out_refund_due' else 'verify_upi_payment' end,
    v_order.id,
    jsonb_build_object('payment_status', v_order.payment_status, 'verified_amount', coalesce(v_order.verified_amount, 0)),
    jsonb_build_object('payment_status', v_next_pay, 'verified_amount', p_entered_amount, 'verified_utr', v_clean_utr),
    left(case when v_has_sold_out then 'Sold out during payment on ' || v_order.id || ': ₹' || p_entered_amount || ' marked refund_due' else 'Verified ₹' || p_entered_amount || ' UPI (UTR ' || v_clean_utr || ') for ' || v_order.id end, 240)
  );

  return jsonb_build_object('status', 'ok', 'order', to_jsonb(v_updated), 'soldOutRefundDue', v_has_sold_out);
end;
$$;

-- 5. Atomic Row-Locked Counter Cash Collection (FOR UPDATE)
create or replace function public.record_cash_payment_atomic(
  p_order_id text,
  p_entered_amount integer,
  p_actor_email text,
  p_actor_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_updated public.orders%rowtype;
  v_collected integer;
  v_expected_remaining integer;
  v_new_total integer;
begin
  if coalesce(p_entered_amount, 0) <= 0 then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Enter the exact integer ₹ cash amount received.');
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('status', 'error', 'code', 404, 'error', 'Order not found.');
  end if;

  if v_order.order_status = 'cancelled' then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Cannot record cash on a cancelled order.');
  end if;

  if v_order.payment_status = 'rejected' then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Cannot record cash on a rejected payment order.');
  end if;

  v_collected := case
    when v_order.payment_status = 'paid' then coalesce(v_order.verified_amount, v_order.advance_due, v_order.subtotal)
    else 0
  end;

  if v_order.payment_status = 'paid' and v_collected >= v_order.subtotal then
    return jsonb_build_object('status', 'conflict', 'code', 409, 'error', 'Full payment for this order is already recorded.');
  end if;

  v_expected_remaining := greatest(0, v_order.subtotal - v_collected);
  if p_entered_amount <> v_expected_remaining then
    return jsonb_build_object('status', 'error', 'code', 400, 'error', 'Cash amount mismatch: expected ₹' || v_expected_remaining || ' remaining (entered ₹' || p_entered_amount || ').');
  end if;

  v_new_total := v_collected + p_entered_amount;

  update public.orders
  set payment_status = 'paid',
      verified_amount = v_new_total,
      verification_source = case when v_collected > 0 then 'upi_plus_cash' else 'cash_counter' end,
      verified_by = left(coalesce(p_actor_email, 'staff'), 120),
      verified_at = now(),
      updated_at = now()
  where id = p_order_id
  returning * into v_updated;

  insert into public.admin_activity_log (
    actor_email, actor_role, action_type, target_id, old_values, new_values, summary
  )
  values (
    left(coalesce(p_actor_email, 'staff'), 120),
    left(coalesce(p_actor_role, 'staff'), 20),
    'record_cash_payment',
    v_order.id,
    jsonb_build_object('payment_status', v_order.payment_status, 'verified_amount', coalesce(v_order.verified_amount, 0)),
    jsonb_build_object('payment_status', 'paid', 'verified_amount', v_new_total),
    left('Recorded ₹' || p_entered_amount || ' cash received for ' || v_order.id, 240)
  );

  return jsonb_build_object('status', 'ok', 'order', to_jsonb(v_updated));
end;
$$;

-- 6. Strictly REVOKE all security-definer RPCs from public, anon, and authenticated (grant ONLY to service_role)
revoke all on function public.create_order_atomic(
  text, text, text, text, text, text, text, text, text, text,
  jsonb, integer, integer, text, text, text, text,
  double precision, double precision, double precision, text,
  boolean, text, text, text, boolean, integer, integer
) from public, anon, authenticated;

revoke all on function public.submit_feedback_atomic(
  text, text, text, integer, text, text, text, integer
) from public, anon, authenticated;

revoke all on function public.track_analytics_event_atomic(
  text, text, text, text, text, text, integer
) from public, anon, authenticated;

revoke all on function public.cancel_order_atomic(
  text, text, text, text
) from public, anon, authenticated;

revoke all on function public.verify_upi_payment_atomic(
  text, integer, text, text, text, text[]
) from public, anon, authenticated;

revoke all on function public.record_cash_payment_atomic(
  text, integer, text, text
) from public, anon, authenticated;

grant execute on function public.create_order_atomic(
  text, text, text, text, text, text, text, text, text, text,
  jsonb, integer, integer, text, text, text, text,
  double precision, double precision, double precision, text,
  boolean, text, text, text, boolean, integer, integer
) to service_role;

grant execute on function public.submit_feedback_atomic(
  text, text, text, integer, text, text, text, integer
) to service_role;

grant execute on function public.track_analytics_event_atomic(
  text, text, text, text, text, text, integer
) to service_role;

grant execute on function public.cancel_order_atomic(
  text, text, text, text
) to service_role;

grant execute on function public.verify_upi_payment_atomic(
  text, integer, text, text, text, text[]
) to service_role;

grant execute on function public.record_cash_payment_atomic(
  text, integer, text, text
) to service_role;
