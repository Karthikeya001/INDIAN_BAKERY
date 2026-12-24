-- Idempotent upgrade v8: Prevent Concurrent / Reused Active UPI UTR Collisions
-- Safe to run multiple times without losing existing data.

create unique index if not exists idx_orders_unique_active_upi_utr
  on public.orders (upi_utr)
  where upi_utr <> '' and order_status <> 'cancelled';
