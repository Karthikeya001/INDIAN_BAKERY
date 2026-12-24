-- Idempotent upgrade v9: Allow ₹1+ Menu Items & Add chocolate - melody (₹1)
-- Safe to run multiple times without losing existing data.

alter table public.menu_items
  drop constraint if exists menu_items_price_check;

alter table public.menu_items
  add constraint menu_items_price_check check (price >= 1);

insert into public.menu_items (
  id, name, category, group_name, description, badge, image_url,
  price, swiggy_price, veg, eggless_option, bestseller, in_stock, is_featured, is_hidden, is_deleted
)
values (
  'chocolate-melody',
  'chocolate - melody',
  'Pastries & Jars',
  'Pastries & Jars',
  'Classic caramel-coated chocolate melody bite for quick counter & UPI orders.',
  '₹1 Sweet',
  '/assets/scenes/fudge-chocolate-brownie.webp',
  1,
  1,
  true,
  true,
  false,
  true,
  true,
  false,
  false
)
on conflict (id) do update
set name = excluded.name,
    price = excluded.price,
    in_stock = true,
    is_hidden = false,
    is_deleted = false,
    updated_at = now();
