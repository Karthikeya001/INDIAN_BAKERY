-- Idempotent upgrade v5: Owner & Staff Roles, Session Revocation (Lost Phone), Refund Due, Structured Audit Logs & Owner Alerts
-- Safe to run multiple times without wiping existing data.

-- 1. Staff Roster (managed exclusively by Owner; RLS blocks anonymous reads/writes)
create table if not exists public.staff_members (
  email text primary key,
  name text not null default '',
  role text not null default 'staff' check (role in ('staff')),
  active boolean not null default true,
  added_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.staff_members enable row level security;

-- 2. Immediate Session Revocation / Token Versioning (Lost Phone & Immediate Staff Removal)
create table if not exists public.auth_session_controls (
  email text primary key,
  token_version integer not null default 1 check (token_version >= 1),
  revoked_before timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.auth_session_controls enable row level security;

-- 3. Security Alerts for Owner (e.g. UPI ID changes, lost-phone revocations)
create table if not exists public.owner_alerts (
  id bigserial primary key,
  alert_type text not null,
  severity text not null default 'high' check (severity in ('info', 'medium', 'high', 'critical')),
  title text not null,
  detail text not null default '',
  actor_email text not null default '',
  old_value text not null default '',
  new_value text not null default '',
  acknowledged boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_owner_alerts_created_at on public.owner_alerts (created_at desc);

alter table public.owner_alerts enable row level security;

-- 4. Structured Old -> New Audit Columns on admin_activity_log
alter table public.admin_activity_log
  add column if not exists actor_role text not null default 'owner',
  add column if not exists target_id text not null default '',
  add column if not exists old_values jsonb,
  add column if not exists new_values jsonb;

-- 5. Expand Orders payment_status CHECK to support refund_due & refunded + refund metadata
alter table public.orders
  add column if not exists refund_marked_at timestamptz,
  add column if not exists refund_by text not null default '';

alter table public.orders
  drop constraint if exists orders_payment_status_check;

alter table public.orders
  add constraint orders_payment_status_check
  check (
    payment_status in (
      'unpaid_cod',
      'awaiting_upi_payment',
      'pending_upi_verification',
      'paid',
      'rejected',
      'refund_due',
      'refunded'
    )
  );

create index if not exists idx_orders_pending_status
  on public.orders (order_status, payment_status, created_at desc);
