# INDIAN BAKERY — Daily Data Backup & Written Restore Guide

This guide explains how the bakery owner should download daily backups from the Owner Console and how to restore data safely in Supabase if anything ever breaks or needs recovery.

---

## 1. Daily Data Backup (Takes 10 Seconds)

Do this every night at closing (or before running any changes):

1. Sign in as the **Owner** at `/admin`.
2. Open the **Shop & GPS** tab (`Settings`), scroll to **7. Daily Data Backup & Restore Guide**.
3. Tap **Download Daily Backup (JSON)**.
4. Save the file (`indian-bakery-backup-YYYY-MM-DD.json`) to Google Drive, iCloud, or a safe folder outside the counter phone.

Each JSON backup includes:
- `storeSettings` (shop name, address, UPI ID, hours, phone, GPS pin, radius rules)
- `staffMembers` (authorized staff Gmail list)
- `menuItems` (all prices, sold-out flags, descriptions, images)
- `offers` (active/scheduled banners and combos)
- `customers` (verified customer list, notes, block status, totals)
- `orders` (every order including pending, active, completed, and refund-due)
- `feedback` (customer private notes & resolution status)
- `activityLog` & `ownerAlerts` (audit history)

---

## 2. Written Restore Steps (In Emergency or New Project)

### Step A — Recreate Database Tables (Safe to Run Twice)
If restoring into a fresh Supabase project, open **Supabase Dashboard → SQL Editor → New Query** and run these SQL files **one at a time in exact order**:
1. `supabase_schema.sql`
2. `supabase_upgrade_v2.sql`
3. `supabase_upgrade_v3.sql`
4. `supabase_upgrade_v4.sql`
5. `supabase_upgrade_v5.sql`
6. `supabase_upgrade_v6.sql`

> All 6 SQL files are idempotent (`create table if not exists`, `add column if not exists`) and will never wipe existing data if run twice.

### Step B — Verify Environment Variables in Vercel
Make sure these environment variables are set under **Vercel → Project Settings → Environment Variables** before opening the site:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GOOGLE_CLIENT_ID`
- `VITE_GOOGLE_CLIENT_ID`
- `SESSION_SECRET` (random 32+ character secret)
- `OWNER_EMAIL` (owner's Google Gmail address)

### Step C — Restore Data From Your Daily JSON File
Open the backup file (`indian-bakery-backup-YYYY-MM-DD.json`) and restore tables in **dependency order** via Supabase Table Editor CSV/JSON import or SQL `jsonb_populate_recordset`:
1. **`bakery_settings`** (`id = 1`) — restores shop name, WhatsApp number, phone, UPI ID, and radius rules.
2. **`staff_members`** — restores staff logins cleanly (all lost-phone sessions start fresh).
3. **`menu_items`** — restores custom items, prices, and sold-out flags.
4. **`offers`** — restores banners and combos.
5. **`customers`** — restores customer records (`sub` must exist before `orders`).
6. **`orders`** — restores order history, UTRs, and statuses.
7. **`feedback`**, **`admin_activity_log`**, **`owner_alerts`** — restores inbox notes and audit trail.

#### Example SQL Snippet for Restoring Customers & Orders From JSON
Paste the JSON array for a table into Supabase SQL Editor:
```sql
insert into public.customers
select * from jsonb_populate_recordset(null::public.customers, '<PASTE_CUSTOMERS_JSON_ARRAY>'::jsonb)
on conflict (sub) do update
set name = excluded.name,
    phone = excluded.phone,
    is_blocked = excluded.is_blocked,
    owner_note = excluded.owner_note,
    orders_count = excluded.orders_count,
    total_spent = excluded.total_spent;

insert into public.orders
select * from jsonb_populate_recordset(null::public.orders, '<PASTE_ORDERS_JSON_ARRAY>'::jsonb)
on conflict (id) do nothing;
```

### Step D — Re-Check Shop UPI ID & Counter Heartbeat After Restore
1. Sign in fresh as **Owner** at `/admin`.
2. Check **Shop & GPS** → verify your **UPI ID** (`shop@ybl`) and **WhatsApp Number**.
3. Leave `/admin` open on the counter phone/tablet so its automatic heartbeat unpauses online ordering within seconds.
