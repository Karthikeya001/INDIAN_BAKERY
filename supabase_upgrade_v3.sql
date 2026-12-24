-- Idempotent upgrade v3 (Safe to run multiple times without wiping data)

-- Allow re-submission of a cancelled order's UTR while blocking duplicates across active/completed orders
drop index if exists public.idx_orders_unique_utr;
create unique index if not exists idx_orders_unique_utr
  on public.orders (upi_utr)
  where upi_utr <> '' and order_status <> 'cancelled';

-- Speed up per-customer feedback rate limiting
create index if not exists idx_feedback_customer_sub_created_at
  on public.feedback (customer_sub, created_at desc);
