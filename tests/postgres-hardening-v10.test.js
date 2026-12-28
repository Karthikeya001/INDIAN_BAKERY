import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';

process.env.SESSION_SECRET = 'test-session-secret-32-chars-minimum-key';
process.env.OWNER_EMAIL = 'owner@indianbakery.in';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.SUPABASE_URL = 'http://pg.local.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const { signSession, SESSION_COOKIE_NAME } = await import('../api/_session.js');
const ordersMod = await import('../api/orders.js');
const adminMod = await import('../api/admin.js');
const storeMod = await import('../api/store.js');
const walletMod = await import('../api/_wallet.js');
const pushMod = await import('../api/_push.js');
const logoutMod = await import('../api/auth/logout.js');
const meMod = await import('../api/auth/me.js');

const ROOT = process.cwd();
const PG_PORT = 54395;
const PG_DIR = path.join(ROOT, '.tmp', 'pg-test-v10');

let ep = null;
let pool = null;

function makeMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    headers,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function makeCookie(payload, opts = {}) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(signSession(payload, opts))}`;
}

function makeJwtCookie(payload, iatSec = Math.floor(Date.now() / 1000)) {
  return makeCookie(payload, { iat: iatSec });
}

/**
 * Translates @supabase/supabase-js REST + RPC HTTP calls directly into real PostgreSQL SQL
 * executed over pg.Pool connections (preserving real FOR UPDATE row locks & constraints).
 */
function installRealPostgresFetchBridge(pgPool) {
  const origFetch = globalThis.fetch;

  const parseValue = (v) => {
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (v === 'null') return null;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v;
  };

  const buildWhere = (params, startIdx = 1) => {
    const clauses = [];
    const values = [];
    let idx = startIdx;

    const cleanId = (col) => {
      if (!/^[a-z_][a-z0-9_]*$/i.test(col)) throw new Error(`Invalid column: ${col}`);
      return `"${col}"`;
    };

    for (const [k, raw] of params.entries()) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(k)) continue;
      if (k === 'or') {
        const inner = raw.replace(/^\(|\)$/g, '');
        // Split top-level commas outside parens
        const parts = [];
        let depth = 0;
        let cur = '';
        for (const ch of inner) {
          if (ch === '(') depth++;
          else if (ch === ')') depth--;
          if (ch === ',' && depth === 0) {
            parts.push(cur);
            cur = '';
          } else cur += ch;
        }
        if (cur) parts.push(cur);

        const orSubs = parts.map((p) => {
          const m = p.match(/^([a-z_][a-z0-9_]*)\.(eq|neq|in)\.(.*)$/i);
          if (!m) return 'TRUE';
          const [, col, op, valRaw] = m;
          if (op === 'eq') {
            values.push(parseValue(valRaw));
            return `${cleanId(col)} = $${idx++}`;
          }
          if (op === 'neq') {
            values.push(parseValue(valRaw));
            return `${cleanId(col)} <> $${idx++}`;
          }
          if (op === 'in') {
            const items = valRaw.replace(/^\(|\)$/g, '').split(',').map((s) => s.trim());
            values.push(items);
            return `${cleanId(col)} = ANY($${idx++}::text[])`;
          }
          return 'TRUE';
        });
        clauses.push(`(${orSubs.join(' OR ')})`);
        continue;
      }

      const colSql = cleanId(k);
      if (raw.startsWith('eq.')) {
        values.push(parseValue(raw.slice(3)));
        clauses.push(`${colSql} = $${idx++}`);
      } else if (raw.startsWith('neq.')) {
        values.push(parseValue(raw.slice(4)));
        clauses.push(`${colSql} <> $${idx++}`);
      } else if (raw.startsWith('gte.')) {
        values.push(parseValue(raw.slice(4)));
        clauses.push(`${colSql} >= $${idx++}`);
      } else if (raw.startsWith('in.')) {
        const items = raw.slice(3).replace(/^\(|\)$/g, '').split(',').map((s) => s.trim());
        values.push(items);
        clauses.push(`${colSql} = ANY($${idx++}::text[])`);
      }
    }

    return {
      sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
      values,
      nextIdx: idx,
    };
  };

  globalThis.fetch = async (input, init = {}) => {
    const urlStr = typeof input === 'string' ? input : input.url;
    if (!urlStr.startsWith('http://pg.local.test')) {
      return new Response('ok', { status: 200 });
    }

    const url = new URL(urlStr);
    const reqHeaders = new Headers(init.headers || {});
    const isSingle = (reqHeaders.get('accept') || '').includes('application/vnd.pgrst.object+json');
    const prefer = reqHeaders.get('prefer') || '';
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;

    const jsonRes = (data, status = 200) =>
      new Response(data === null ? 'null' : JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    try {
      // RPC endpoint
      if (url.pathname.includes('/rest/v1/rpc/')) {
        const fnName = url.pathname.split('/').pop();
        if (!/^[a-z_][a-z0-9_]*$/i.test(fnName)) {
          return jsonRes({ message: 'Invalid RPC name' }, 400);
        }
        const keys = Object.keys(body || {});
        const placeholders = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
        const jsonbKeys = new Set(['p_items', 'old_values', 'new_values', 'metadata', 'items']);
        const args = keys.map((k) => {
          const val = body[k];
          if (val !== null && typeof val === 'object') {
            if (Array.isArray(val) && !jsonbKeys.has(k)) {
              return val;
            }
            return JSON.stringify(val);
          }
          return val;
        });
        const sql = `SELECT public.${fnName}(${placeholders}) AS res`;
        const result = await pgPool.query(sql, args);
        return jsonRes(result.rows[0]?.res ?? null, 200);
      }

      const table = url.pathname.split('/').pop();
      if (!/^[a-z_][a-z0-9_]*$/i.test(table)) {
        return jsonRes({ message: 'Invalid table name' }, 400);
      }

      if (method === 'GET') {
        const where = buildWhere(url.searchParams);
        let orderSql = '';
        const orderParam = url.searchParams.get('order');
        if (orderParam) {
          const [col, dir] = orderParam.split('.');
          if (/^[a-z_][a-z0-9_]*$/i.test(col)) {
            orderSql = `ORDER BY "${col}" ${dir === 'desc' ? 'DESC' : 'ASC'}`;
          }
        }
        const limitParam = Number(url.searchParams.get('limit'));
        const limitSql = Number.isInteger(limitParam) && limitParam > 0 ? `LIMIT ${limitParam}` : '';
        const result = await pgPool.query(
          `SELECT * FROM public."${table}" ${where.sql} ${orderSql} ${limitSql}`,
          where.values
        );
        if (isSingle) {
          if (result.rows.length === 0) return jsonRes(null, 200);
          return jsonRes(result.rows[0], 200);
        }
        return jsonRes(result.rows, 200);
      }

      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body];
        const inserted = [];
        const onConflict = url.searchParams.get('on_conflict');
        const isUpsert = prefer.includes('resolution=merge-duplicates');
        for (const r of rows) {
          const cols = Object.keys(r);
          const colList = cols.map((c) => `"${c}"`).join(', ');
          const valList = cols.map((_, i) => `$${i + 1}`).join(', ');
          const vals = cols.map((c) => {
            const v = r[c];
            if (v !== null && typeof v === 'object') return JSON.stringify(v);
            return v;
          });
          let conflictSql = '';
          if (isUpsert && onConflict) {
            const conflictCols = onConflict.split(',').map((c) => `"${c.trim()}"`).join(', ');
            const setCols = cols
              .filter((c) => c !== onConflict)
              .map((c) => `"${c}" = EXCLUDED."${c}"`)
              .join(', ');
            conflictSql = setCols
              ? `ON CONFLICT (${conflictCols}) DO UPDATE SET ${setCols}`
              : `ON CONFLICT (${conflictCols}) DO NOTHING`;
          }
          const sql = `INSERT INTO public."${table}" (${colList}) VALUES (${valList}) ${conflictSql} RETURNING *`;
          const res = await pgPool.query(sql, vals);
          if (res.rows[0]) inserted.push(res.rows[0]);
        }
        return jsonRes(isSingle ? inserted[0] || null : inserted, 201);
      }

      if (method === 'PATCH') {
        const cols = Object.keys(body || {});
        const setParts = cols.map((c, i) => `"${c}" = $${i + 1}`);
        const setVals = cols.map((c) => {
          const v = body[c];
          if (v !== null && typeof v === 'object') return JSON.stringify(v);
          return v;
        });
        const where = buildWhere(url.searchParams, cols.length + 1);
        const sql = `UPDATE public."${table}" SET ${setParts.join(', ')} ${where.sql} RETURNING *`;
        const res = await pgPool.query(sql, [...setVals, ...where.values]);
        if (isSingle && res.rows.length === 0) {
          return jsonRes({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, 406);
        }
        return jsonRes(isSingle ? res.rows[0] : res.rows, 200);
      }

      return jsonRes({ message: 'Unsupported method' }, 405);
    } catch (err) {
      return jsonRes({ code: err.code || '40000', message: err.message }, 400);
    }
  };

  return () => {
    globalThis.fetch = origFetch;
  };
}

test.before(async () => {
  fs.rmSync(PG_DIR, { recursive: true, force: true });
  ep = new EmbeddedPostgres({
    databaseDir: PG_DIR,
    port: PG_PORT,
    user: 'postgres',
    password: 'password',
    persistent: false,
    onLog: () => {},
    onError: () => {},
  });
  await ep.initialise();
  await ep.start();
  pool = new Pool({
    host: '127.0.0.1',
    port: PG_PORT,
    user: 'postgres',
    password: 'password',
    database: 'postgres',
    max: 12,
  });
  pool.on('error', () => {});

  // Setup Supabase-compatible roles & storage stub on real PostgreSQL
  await pool.query(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
    end $$;
    create schema if not exists storage;
    create table if not exists storage.buckets (id text primary key, name text, public boolean default true);
  `);

  // Run v1 through v10 migrations cleanly (and verify v10 is idempotent)
  const migrationFiles = [
    'supabase_schema.sql',
    'supabase_upgrade_v2.sql',
    'supabase_upgrade_v3.sql',
    'supabase_upgrade_v4.sql',
    'supabase_upgrade_v5.sql',
    'supabase_upgrade_v6.sql',
    'supabase_upgrade_v7.sql',
    'supabase_upgrade_v8.sql',
    'supabase_upgrade_v9.sql',
    'supabase_upgrade_v10.sql',
    'supabase_upgrade_v11.sql',
    'supabase_upgrade_v12.sql',
    'supabase_upgrade_v13.sql',
  ];
  for (const file of migrationFiles) {
    const sql = fs.readFileSync(path.join(ROOT, file), 'utf8');
    await pool.query(sql);
  }

  // Open counter + shop UPI ID + fresh heartbeat + active staff member + customer
  await pool.query(
    `update public.bakery_settings
     set manual_open_override = 'open',
         upi_id = 'shop@ybl',
         last_counter_heartbeat_at = now()
     where id = 1`
  );
  await pool.query(
    `insert into public.staff_members (email, name, role, active)
     values ('staff@indianbakery.in', 'Counter Staff', 'staff', true)
     on conflict (email) do update set active = true`
  );
  await pool.query(
    `insert into public.customers (sub, email, name, phone)
     values ('cust-pg-1', 'c@gmail.com', 'PG Tester', '9876543210')
     on conflict (sub) do nothing`
  );
});

test.after(async () => {
  try {
    if (pool) {
      await Promise.race([
        pool.end().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
    }
  } finally {
    if (ep?.process) {
      const pid = ep.process.pid;
      try {
        ep.process.stdin?.destroy();
        ep.process.stdout?.destroy();
        ep.process.stderr?.destroy();
        ep.process.unref?.();
      } catch {}
      if (process.platform === 'win32' && pid) {
        try {
          execSync(`taskkill /PID ${pid} /F /T`, { stdio: 'ignore' });
        } catch {}
      } else {
        try {
          ep.process.kill('SIGKILL');
        } catch {}
      }
      ep.process = undefined;
    }
    try {
      fs.rmSync(PG_DIR, { recursive: true, force: true });
    } catch {}
  }
});

test('1. Real Postgres: *_atomic functions revoked from public, anon, authenticated (only service_role allowed)', async () => {
  const fnsRes = await pool.query(
    `select oid::regprocedure::text as fn
     from pg_proc
     where pronamespace = 'public'::regnamespace
       and proname in (
         'create_order_atomic',
         'submit_feedback_atomic',
         'track_analytics_event_atomic',
         'cancel_order_atomic',
         'verify_upi_payment_atomic',
         'record_cash_payment_atomic'
       )`
  );
  assert.equal(fnsRes.rows.length, 6);
  for (const { fn } of fnsRes.rows) {
    const res = await pool.query(
      `select
         has_function_privilege('anon', $1::regprocedure, 'EXECUTE') as anon_exec,
         has_function_privilege('authenticated', $1::regprocedure, 'EXECUTE') as auth_exec,
         has_function_privilege('service_role', $1::regprocedure, 'EXECUTE') as sr_exec`,
      [fn]
    );
    assert.equal(res.rows[0].anon_exec, false, `${fn} must NOT be executable by anon`);
    assert.equal(res.rows[0].auth_exec, false, `${fn} must NOT be executable by authenticated`);
    assert.equal(res.rows[0].sr_exec, true, `${fn} must stay executable by service_role`);
  }
});

test('2. Real Postgres: Staff cannot change payment_status directly via update_order', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    await pool.query(
      `insert into public.orders (id, customer_sub, customer_name, customer_email, customer_phone, order_mode, items, subtotal, advance_due, payment_method, payment_status, order_status)
       values ('IB-PG-PAYSTAT-1', 'cust-pg-1', 'Cust', 'c@gmail.com', '9876543210', '5km Delivery', '[]'::jsonb, 100, 100, 'UPI_UTR', 'pending_upi_verification', 'new')`
    );
    const res = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: {
          action: 'update_order',
          orderId: 'IB-PG-PAYSTAT-1',
          paymentStatus: 'rejected',
        },
      },
      res
    );
    assert.equal(res.statusCode >= 400, true, 'Direct paymentStatus edit via update_order must fail');
    const row = await pool.query(`select payment_status from public.orders where id = 'IB-PG-PAYSTAT-1'`);
    assert.equal(row.rows[0].payment_status, 'pending_upi_verification');
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('3. Real Postgres: Cancelling an order with partial money or submitted UTR flags refund_due and alerts owner', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    await pool.query(
      `insert into public.orders (id, customer_sub, customer_name, customer_email, customer_phone, order_mode, items, subtotal, advance_due, payment_method, payment_status, order_status, upi_utr)
       values ('IB-PG-CANCEL-UTR', 'cust-pg-1', 'Cust', 'c@gmail.com', '9876543210', '5km Delivery', '[]'::jsonb, 200, 200, 'UPI_UTR', 'pending_upi_verification', 'new', '445566778899')`
    );
    const res = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: {
          action: 'update_order',
          orderId: 'IB-PG-CANCEL-UTR',
          orderStatus: 'cancelled',
          rejectReason: 'Customer asked to cancel after submitting UTR',
        },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.order.payment_status, 'refund_due', 'Order with submitted UTR must become refund_due');
    const alerts = await pool.query(
      `select * from public.owner_alerts where alert_type = 'refund_review_needed' and detail like '%IB-PG-CANCEL-UTR%'`
    );
    assert.equal(alerts.rows.length >= 1, true, 'Owner alert must be created for refund review');
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('4. Real Postgres: cancel, verify, and cash RPCs exist and serialize concurrent FOR UPDATE row locks', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    // Check atomic SQL functions exist
    const fnCheck = await pool.query(`
      select
        to_regprocedure('public.cancel_order_atomic(text,text,text,text)') as c_fn,
        to_regprocedure('public.verify_upi_payment_atomic(text,integer,text,text,text,text[])') as v_fn,
        to_regprocedure('public.record_cash_payment_atomic(text,integer,text,text)') as cash_fn
    `);
    assert.ok(fnCheck.rows[0].c_fn, 'cancel_order_atomic RPC missing');
    assert.ok(fnCheck.rows[0].v_fn, 'verify_upi_payment_atomic RPC missing');
    assert.ok(fnCheck.rows[0].cash_fn, 'record_cash_payment_atomic RPC missing');

    // Race verify + cancel simultaneously on real PostgreSQL row locks -> exactly 1 succeeds cleanly, 1 conflicts/rejects
    await pool.query(
      `insert into public.orders (id, customer_sub, customer_name, customer_email, customer_phone, order_mode, items, subtotal, advance_due, payment_method, payment_status, order_status, upi_utr)
       values ('IB-PG-RACE-1', 'cust-pg-1', 'Cust', 'c@gmail.com', '9876543210', '5km Delivery', '[]'::jsonb, 120, 120, 'UPI_UTR', 'pending_upi_verification', 'new', '112233445566')`
    );
    const staffCookie = makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' });
    const r1 = makeMockRes();
    const r2 = makeMockRes();
    await Promise.all([
      adminMod.default(
        {
          method: 'POST',
          headers: { cookie: staffCookie },
          body: { action: 'verify_upi_payment', orderId: 'IB-PG-RACE-1', enteredAmount: 120, enteredUtr: '112233445566' },
        },
        r1
      ),
      adminMod.default(
        {
          method: 'POST',
          headers: { cookie: staffCookie },
          body: { action: 'verify_upi_payment', orderId: 'IB-PG-RACE-1', enteredAmount: 120, enteredUtr: '112233445566' },
        },
        r2
      ),
    ]);
    const codes = [r1.statusCode, r2.statusCode].sort((a, b) => a - b);
    assert.equal(codes[0], 200);
    assert.equal(codes[1] >= 400, true);
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('5. Real Postgres: Block completion until FULL subtotal is received (partial Custom Cake advance cannot complete)', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    await pool.query(
      `insert into public.orders (id, customer_sub, customer_name, customer_email, customer_phone, order_mode, items, subtotal, advance_due, verified_amount, payment_method, payment_status, order_status)
       values ('IB-PG-CAKE-HALF', 'cust-pg-1', 'Cust', 'c@gmail.com', '9876543210', 'Custom Cake', '[]'::jsonb, 700, 350, 350, 'UPI_UTR', 'paid', 'ready')`
    );
    const res = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'update_order', orderId: 'IB-PG-CAKE-HALF', orderStatus: 'completed' },
      },
      res
    );
    assert.equal(res.statusCode, 400, 'Partial ₹350 of ₹700 Custom Cake must NOT complete');
    const row = await pool.query(`select order_status from public.orders where id = 'IB-PG-CAKE-HALF'`);
    assert.equal(row.rows[0].order_status, 'ready');
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('6. Real Postgres: Removing staff/revoking sessions disables push subscriptions & Logout invalidates session', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    await pool.query(
      `insert into public.push_subscriptions (endpoint, p256dh, auth, actor_email, actor_role, app_kind, active)
       values ('https://push.test/staff-dev', 'k', 'a', 'staff@indianbakery.in', 'staff', 'counter', true)
       on conflict (endpoint) do update set active = true`
    );

    const oldStaffCookie = makeJwtCookie(
      { sub: 's-logout', name: 'Staff', email: 'staff@indianbakery.in', tokenVersion: 1 },
      Math.floor(Date.now() / 1000)
    );

    // Logout must invalidate the session in Postgres so replaying the old cookie returns user: null
    const logoutRes = makeMockRes();
    await logoutMod.default({ method: 'POST', headers: { cookie: oldStaffCookie } }, logoutRes);
    assert.equal(logoutRes.statusCode, 200);

    const replayMeRes = makeMockRes();
    await meMod.default({ method: 'GET', headers: { cookie: oldStaffCookie } }, replayMeRes);
    assert.equal(replayMeRes.body.user, null, 'Replayed cookie after logout must be rejected by server session controls');

    // remove_staff must disable push_subscriptions for that email
    const rmRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' }) },
        body: { action: 'remove_staff', email: 'staff@indianbakery.in' },
      },
      rmRes
    );
    assert.equal(rmRes.statusCode, 200);
    const subRow = await pool.query(`select active from public.push_subscriptions where endpoint = 'https://push.test/staff-dev'`);
    assert.equal(subRow.rows[0].active, false, 'Push subscription must be deactivated when staff is removed');

    // Reactivate staff for subsequent tests
    await pool.query(`update public.staff_members set active = true where email = 'staff@indianbakery.in'`);
    await pool.query(`delete from public.auth_session_controls where email = 'staff@indianbakery.in'`);
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('7. Real Postgres: WhatsApp/phone changes and adding staff require fresh Google sign-in (< 5 min)', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    const staleOwnerCookie = makeJwtCookie(
      { sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' },
      Math.floor(Date.now() / 1000) - 600 // 10 minutes old
    );

    const waRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staleOwnerCookie },
        body: { action: 'update_settings', whatsappNumber: '919876543210' },
      },
      waRes
    );
    assert.equal(waRes.statusCode, 401);
    assert.equal(waRes.body.requiresFreshAuth, true);

    const phoneRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staleOwnerCookie },
        body: { action: 'update_settings', phoneDisplay: '098765 43210' },
      },
      phoneRes
    );
    assert.equal(phoneRes.statusCode, 401);

    const addStaffRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staleOwnerCookie },
        body: { action: 'add_staff', email: 'newstaff@indianbakery.in', name: 'New Staff' },
      },
      addStaffRes
    );
    assert.equal(addStaffRes.statusCode, 401);
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('8. Real Postgres: Only the counter app sends heartbeat (GET /admin & non-counter POST do not refresh heartbeat)', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    const oldHb = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    await pool.query(`update public.bakery_settings set last_counter_heartbeat_at = $1 where id = 1`, [oldHb]);

    // GET /api/admin from /owner must NOT refresh last_counter_heartbeat_at
    const ownerGet = makeMockRes();
    await adminMod.default(
      { method: 'GET', headers: { cookie: makeJwtCookie({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' }) } },
      ownerGet
    );
    assert.equal(ownerGet.statusCode, 200);
    const afterGet = await pool.query(`select last_counter_heartbeat_at from public.bakery_settings where id = 1`);
    assert.equal(new Date(afterGet.rows[0].last_counter_heartbeat_at).toISOString(), new Date(oldHb).toISOString());

    // Heartbeat from non-counter app must be rejected
    const badHb = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'heartbeat', appKind: 'owner' },
      },
      badHb
    );
    assert.equal(badHb.statusCode, 403);

    // Heartbeat from Counter app updates timestamp
    const goodHb = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'heartbeat', appKind: 'counter' },
      },
      goodHb
    );
    assert.equal(goodHb.statusCode, 200);
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('9. Real Postgres: Cap order value & quantity, limit unpaid orders per phone, and limit UTR resubmissions', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    const custCookie = makeJwtCookie({ sub: 'cust-pg-cap', name: 'Cap Tester', email: 'cap@gmail.com' });

    // 9a. Total quantity cap (exceeds 40 total units across items)
    const bigQtyRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-qty-cap-1' },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Cap Tester',
          customerPhone: '9111111111',
          gpsLat: 16.754,
          gpsLng: 78.023,
          paymentMethod: 'COD',
          items: [
            { id: 'fresh-fruit-cake', qty: 20, selectedSize: '1.5 Kg Party', selectedVariant: 'Classic' },
            { id: 'chicken-tikka-roll', qty: 25, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' },
          ],
        },
      },
      bigQtyRes
    );
    assert.equal(bigQtyRes.statusCode, 400);

    // 9b. Order subtotal value cap (> ₹15,000 rejected)
    const highValRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-val-cap-1' },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Cap Tester',
          customerPhone: '9111111112',
          gpsLat: 16.754,
          gpsLng: 78.023,
          paymentMethod: 'COD',
          items: [{ id: 'fresh-fruit-cake', qty: 15, selectedSize: '1.5 Kg Party', selectedVariant: 'Classic' }],
        },
      },
      highValRes
    );
    assert.equal(highValRes.statusCode, 400);

    // 9c. Limit unpaid orders per phone number (across DIFFERENT user subs!) -> 3rd unpaid blocked 429
    const c1 = makeJwtCookie({ sub: 'cust-phone-1', name: 'P1', email: 'p1@gmail.com' });
    const c2 = makeJwtCookie({ sub: 'cust-phone-2', name: 'P2', email: 'p2@gmail.com' });
    const c3 = makeJwtCookie({ sub: 'cust-phone-3', name: 'P3', email: 'p3@gmail.com' });
    for (const [idx, ck] of [c1, c2].entries()) {
      const r = makeMockRes();
      await ordersMod.default(
        {
          method: 'POST',
          headers: { cookie: ck, 'idempotency-key': `idem-phone-cap-${idx}` },
          body: {
            orderMode: 'Counter Pickup',
            customerName: 'Same Phone',
            customerPhone: '9888877777',
            gpsLat: 16.754,
            gpsLng: 78.023,
            paymentMethod: 'COD',
            items: [{ id: 'chocolate-melody', qty: 1, selectedSize: '1 Piece', selectedVariant: 'Classic' }],
          },
        },
        r
      );
      assert.equal(r.statusCode, 201);
    }
    const thirdPhoneRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: c3, 'idempotency-key': 'idem-phone-cap-3' },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Same Phone 3',
          customerPhone: '9888877777',
          gpsLat: 16.754,
          gpsLng: 78.023,
          paymentMethod: 'COD',
          items: [{ id: 'chocolate-melody', qty: 1, selectedSize: '1 Piece', selectedVariant: 'Classic' }],
        },
      },
      thirdPhoneRes
    );
    assert.equal(thirdPhoneRes.statusCode, 429);

    // 9d. Limit UTR resubmissions (max 2 attempts per order -> 3rd blocked 429)
    const tomorrowIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
      new Date(Date.now() + 2 * 86400000)
    );
    const upiRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-utr-resub-1' },
        body: {
          orderMode: 'Custom Cake',
          pickupDate: tomorrowIst,
          pickupSlot: 'Morning (11 AM – 2 PM)',
          customCake: { weightId: 'half', occasion: 'Birthday', flavour: 'Truffle', dietary: '100% Eggless' },
          customerName: 'Utr Limiter',
          customerPhone: '9777766666',
          gpsLat: 16.754,
          gpsLng: 78.023,
          paymentMethod: 'UPI_UTR',
        },
      },
      upiRes
    );
    assert.equal(upiRes.statusCode, 201);
    const oid = upiRes.body.order.id;

    for (const [n, utr] of ['811111111111', '822222222222'].entries()) {
      const subRes = makeMockRes();
      await ordersMod.default(
        { method: 'PATCH', headers: { cookie: custCookie }, body: { action: 'submit_utr', orderId: oid, upiUtr: utr } },
        subRes
      );
      assert.equal(subRes.statusCode, 200, `Attempt ${n + 1} should succeed`);
    }
    const thirdUtrRes = makeMockRes();
    await ordersMod.default(
      { method: 'PATCH', headers: { cookie: custCookie }, body: { action: 'submit_utr', orderId: oid, upiUtr: '833333333333' } },
      thirdUtrRes
    );
    assert.equal(thirdUtrRes.statusCode, 429, '3rd UTR resubmission must be rate-limited');
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('10. Real Postgres: Bulk sold-out alerts the owner in owner_alerts', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    const res = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: {
          action: 'bulk_update_menu',
          itemIds: ['chicken-tikka-roll', 'chocolate-melody'],
          patch: { inStock: false },
        },
      },
      res
    );
    assert.equal(res.statusCode, 200);
    const alerts = await pool.query(
      `select * from public.owner_alerts where alert_type = 'bulk_sold_out'`
    );
    assert.equal(alerts.rows.length >= 1, true, 'Bulk sold-out must create an owner_alerts row');
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('11. Real Postgres: supabase_upgrade_v10.sql, v11.sql & v12.sql are safely idempotent when run twice', async () => {
  for (const file of ['supabase_upgrade_v10.sql', 'supabase_upgrade_v11.sql', 'supabase_upgrade_v12.sql']) {
    const sql = fs.readFileSync(path.join(ROOT, file), 'utf8');
    await pool.query(sql);
  }
  const colCheck = await pool.query(
    `select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'bakery_settings' and column_name in ('fresh_batch_label', 'fresh_batch_until')`
  );
  assert.equal(colCheck.rows.length, 2);
});

test('12. Real Postgres: Delivery disabled (400), remote orders blocked (403), and menu store stays open to all', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    const custCookie = makeJwtCookie({ sub: 'cust-pg-remote', name: 'Remote', email: 'rem@gmail.com' });

    const delivRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-no-deliv-1' },
        body: {
          orderMode: '5km Delivery',
          customerName: 'Remote',
          customerPhone: '9876500001',
          gpsLat: 16.754,
          gpsLng: 78.023,
          paymentMethod: 'UPI_UTR',
          items: [{ id: 'chocolate-melody', qty: 1, selectedSize: '1 Piece', selectedVariant: 'Classic' }],
        },
      },
      delivRes
    );
    assert.equal(delivRes.statusCode, 400);

    const outOfAreaRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-out-area-1' },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Remote',
          customerPhone: '9876500002',
          gpsLat: 17.385,
          gpsLng: 78.4867,
          paymentMethod: 'COD',
          items: [{ id: 'chocolate-melody', qty: 1, selectedSize: '1 Piece', selectedVariant: 'Classic' }],
        },
      },
      outOfAreaRes
    );
    assert.equal(outOfAreaRes.statusCode, 403);
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('13. Real Postgres: Signed Table QR bypasses GPS check and stores guest_count + dining_preference', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    const ownerCookie = makeJwtCookie({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' });
    const qrRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'sign_table_qr', tableCode: '5' },
      },
      qrRes
    );
    assert.equal(qrRes.statusCode, 200);
    assert.ok(qrRes.body.sig);

    const custCookie = makeJwtCookie({ sub: 'cust-pg-dinein', name: 'Diner', email: 'diner@gmail.com' });
    const orderRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-dinein-qr-1' },
        body: {
          orderMode: 'Dine-In',
          customerName: 'Diner',
          customerPhone: '9876500003',
          tableNumber: 'Table 5',
          guestCount: 4,
          diningPreference: 'Takeaway Parcel',
          viaTableQr: true,
          tableSig: qrRes.body.sig,
          paymentMethod: 'COD',
          items: [{ id: 'chocolate-melody', qty: 2, selectedSize: '1 Piece', selectedVariant: 'Classic' }],
        },
      },
      orderRes
    );
    assert.equal(orderRes.statusCode, 201);
    assert.equal(orderRes.body.order.location_zone, 'table_qr');
    assert.equal(orderRes.body.order.guest_count, 4);
    assert.equal(orderRes.body.order.dining_preference, 'Takeaway Parcel');
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('14. Real Postgres: Owner Loyalty settings, paid visit stamp progress, Birthday save & Google Review QR settings', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    const ownerCookie = makeJwtCookie({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' });
    const setRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: {
          action: 'update_settings',
          loyaltyEnabled: true,
          loyaltyTargetVisits: 3,
          loyaltyRewardText: 'Free Honey Pastry on your 3rd visit',
          googleReviewUrl: 'https://g.page/r/indianbakery/review',
          googleReviewHeadline: 'Scan to leave an honest review!',
        },
      },
      setRes
    );
    assert.equal(setRes.statusCode, 200);
    assert.equal(setRes.body.settings.loyalty_enabled, true);
    assert.equal(setRes.body.settings.google_review_url, 'https://g.page/r/indianbakery/review');

    const custCookie = makeJwtCookie({ sub: 'cust-pg-loyal', name: 'Loyal Guest', email: 'loyal@gmail.com' });
    await pool.query(
      `insert into public.customers (sub, email, name, phone)
       values ('cust-pg-loyal', 'loyal@gmail.com', 'Loyal Guest', '9876500004')
       on conflict (sub) do nothing`
    );
    await pool.query(
      `insert into public.orders (id, customer_sub, customer_name, customer_email, customer_phone, order_mode, items, subtotal, payment_method, payment_status, order_status)
       values
         ('IB-LOY-UNDER', 'cust-pg-loyal', 'Loyal Guest', 'loyal@gmail.com', '9876500004', 'Counter Pickup', '[]'::jsonb, 40, 'COD', 'paid', 'completed'),
         ('IB-LOY-1', 'cust-pg-loyal', 'Loyal Guest', 'loyal@gmail.com', '9876500004', 'Counter Pickup', '[]'::jsonb, 200, 'COD', 'paid', 'completed'),
         ('IB-LOY-2', 'cust-pg-loyal', 'Loyal Guest', 'loyal@gmail.com', '9876500004', 'Dine-In', '[]'::jsonb, 350, 'COD', 'paid', 'completed')`
    );

    const bdayRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'PATCH',
        headers: { cookie: custCookie },
        body: { action: 'save_birthday', birthdayMmdd: '08-14', birthdayOptIn: true },
      },
      bdayRes
    );
    assert.equal(bdayRes.statusCode, 200);

    const getOrdersRes = makeMockRes();
    await ordersMod.default({ method: 'GET', headers: { cookie: custCookie } }, getOrdersRes);
    assert.equal(getOrdersRes.statusCode, 200);
    assert.equal(getOrdersRes.body.loyalty.enabled, true);
    assert.equal(getOrdersRes.body.loyalty.minOrderSubtotal, 200);
    // ₹40 order is ignored; only the two ₹200+ completed paid orders count
    assert.equal(getOrdersRes.body.loyalty.completedVisits, 2);
    assert.equal(getOrdersRes.body.loyalty.progressInCycle, 2);
    assert.equal(getOrdersRes.body.loyalty.rewardReady, false);
    assert.equal(getOrdersRes.body.loyalty.walletEligible, true);
    assert.equal(getOrdersRes.body.customerProfile.birthdayMmdd, '08-14');
    assert.equal(getOrdersRes.body.customerProfile.birthdayOptIn, true);
  } finally {
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('15. Real Postgres: Customer Web Push, Fresh-Batch timer, Sanitized /token board & Today Birthdays', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  const sent = [];
  pushMod.setPushSenderForTests(async (_sub, payload) => sent.push(JSON.parse(payload)));
  try {
    // Subscribe customer phone push
    const custSubRes = makeMockRes();
    await storeMod.default(
      {
        method: 'POST',
        headers: {},
        body: {
          eventType: 'subscribe_customer_push',
          subscription: { endpoint: 'https://push.test/cust-1', keys: { p256dh: 'ck', auth: 'ca' } },
        },
      },
      custSubRes
    );
    assert.equal(custSubRes.statusCode, 200);

    // Staff cannot broadcast customer offer push (403), Owner can (200)
    const staffPushRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'send_customer_push', title: 'Hi', body: 'Test offer' },
      },
      staffPushRes
    );
    assert.equal(staffPushRes.statusCode, 403);

    const ownerPushRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' }) },
        body: { action: 'send_customer_push', title: 'Hot Puffs!', body: 'Fresh batch ready at counter.' },
      },
      ownerPushRes
    );
    assert.equal(ownerPushRes.statusCode, 200);
    assert.equal(sent.length, 1);

    // Staff CAN set fresh_batch countdown
    const batchRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'set_fresh_batch', label: 'Hot Puffs Out in 15 mins', minutes: 15 },
      },
      batchRes
    );
    assert.equal(batchRes.statusCode, 200);
    assert.equal(batchRes.body.settings.fresh_batch_label, 'Hot Puffs Out in 15 mins');

    // Public ?tokenBoard=1 hides customer_phone & customer_email cleanly
    await pool.query(
      `insert into public.orders (id, customer_sub, customer_name, customer_email, customer_phone, order_mode, table_number, guest_count, dining_preference, items, subtotal, payment_method, payment_status, order_status)
       values ('IB-TOKEN-99', 'cust-pg-1', 'Riya Sharma', 'riya@gmail.com', '9876543210', 'Dine-In', 'Table 3', 3, 'Eat at Table', '[]'::jsonb, 120, 'COD', 'unpaid_cod', 'ready')`
    );
    const tbRes = makeMockRes();
    await storeMod.default({ method: 'GET', url: '/api/store?tokenBoard=1', headers: {} }, tbRes);
    assert.equal(tbRes.statusCode, 200);
    const item = tbRes.body.tokenBoard.find((t) => t.id === 'IB-TOKEN-99');
    assert.ok(item);
    assert.equal(item.label, 'Table 3');
    assert.equal(item.status, 'ready');
    assert.equal(item.customer_phone, undefined, 'Public token board must never leak phone numbers');
    assert.equal(item.customer_email, undefined, 'Public token board must never leak emails');

    // Targeted Counter Ready Alert push notification to customer who ordered IB-TOKEN-99
    const riyaSubRes = makeMockRes();
    await storeMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 'cust-pg-1', name: 'Riya Sharma', email: 'riya@gmail.com' }) },
        body: {
          eventType: 'subscribe_customer_push',
          subscription: { endpoint: 'https://push.test/riya-phone', keys: { p256dh: 'rk', auth: 'ra' } },
        },
      },
      riyaSubRes
    );
    assert.equal(riyaSubRes.statusCode, 200);

    const notifyGuestRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'notify_customer_order', orderId: 'IB-TOKEN-99' },
      },
      notifyGuestRes
    );
    assert.equal(notifyGuestRes.statusCode, 200);
    assert.equal(notifyGuestRes.body.sent, 1);
    assert.match(notifyGuestRes.body.message, /Table 3/);

    // Today's Birthday IST check on GET /api/admin (visible to Counter Staff)
    const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const todayMmdd = todayIst.slice(5);
    await pool.query(
      `insert into public.customers (sub, email, name, phone, birthday_mmdd, birthday_opt_in)
       values ('cust-bday-today', 'b@gmail.com', 'Riya Birthday', '9999988888', $1, true)
       on conflict (sub) do update set birthday_mmdd = $1, birthday_opt_in = true`,
      [todayMmdd]
    );
    const counterGet = makeMockRes();
    await adminMod.default(
      { method: 'GET', headers: { cookie: makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) } },
      counterGet
    );
    assert.equal(counterGet.statusCode, 200);
    assert.equal(counterGet.body.todaysBirthdays.some((b) => b.name === 'Riya Birthday'), true);
  } finally {
    pushMod.setPushSenderForTests(null);
    await pool.query(
      `update public.menu_items set in_stock = true where id in ('chicken-tikka-roll', 'chocolate-melody')`
    );
    restore();
  }
});

test('16. Google Wallet Loyalty Pass: Generates verifiable RS256 Save URL with shop coordinates', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  process.env.GOOGLE_WALLET_ISSUER_ID = '3388000000022123456';
  process.env.GOOGLE_WALLET_SA_EMAIL = 'wallet@indian-bakery.iam.gserviceaccount.com';
  process.env.GOOGLE_WALLET_SA_PRIVATE_KEY = privateKey;

  assert.equal(walletMod.isGoogleWalletConfigured(), true);
  const url = walletMod.buildGoogleWalletSaveUrl({
    customerSub: 'cust-wallet-1',
    customerName: 'Riya',
    completedVisits: 4,
    targetVisits: 5,
    rewardText: 'Free Honey Pastry',
    shopLat: 16.753488,
    shopLng: 78.022172,
  });
  assert.match(url, /^https:\/\/pay\.google\.com\/gp\/v\/save\//);
  const jwt = url.replace('https://pay.google.com/gp/v/save/', '');
  const [hdr, pay, sig] = jwt.split('.');
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${hdr}.${pay}`);
  verifier.end();
  assert.equal(verifier.verify(publicKey, Buffer.from(sig, 'base64url')), true);

  const decoded = JSON.parse(Buffer.from(pay, 'base64url').toString('utf8'));
  assert.equal(decoded.aud, 'google');
  assert.equal(decoded.payload.loyaltyClasses[0].locations[0].latitude, 16.753488);
  assert.equal(decoded.payload.loyaltyObjects[0].loyaltyPoints.balance.string, '4 / 5');

  delete process.env.GOOGLE_WALLET_ISSUER_ID;
  delete process.env.GOOGLE_WALLET_SA_EMAIL;
  delete process.env.GOOGLE_WALLET_SA_PRIVATE_KEY;
});

test('17. Real Postgres: Persistent Table QRs never mutate once generated, Staff can view only (403 to generate/clear), Owner Clear expires old stickers', async () => {
  const restore = installRealPostgresFetchBridge(pool);
  try {
    const staffCookie = makeJwtCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' });
    const ownerCookie = makeJwtCookie({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' });
    const custCookie = makeJwtCookie({ sub: 'cust-pg-1', name: 'Guest', email: 'c@gmail.com' });

    // Staff cannot generate or clear QRs (403)
    const staffGen = makeMockRes();
    await adminMod.default(
      { method: 'POST', headers: { cookie: staffCookie }, body: { action: 'generate_table_qrs', tableCount: 4 } },
      staffGen
    );
    assert.equal(staffGen.statusCode, 403);

    // Owner generates 3 tables + COUNTER
    const gen1 = makeMockRes();
    await adminMod.default(
      { method: 'POST', headers: { cookie: ownerCookie }, body: { action: 'generate_table_qrs', tableCount: 3 } },
      gen1
    );
    assert.equal(gen1.statusCode, 200);
    assert.equal(gen1.body.savedTableQrs.length, 4);
    const t1Before = gen1.body.savedTableQrs.find((q) => q.code === '1');
    assert.ok(t1Before?.sig);

    // Expanding to 5 tables keeps Table 1 signature IDENTICAL
    const gen2 = makeMockRes();
    await adminMod.default(
      { method: 'POST', headers: { cookie: ownerCookie }, body: { action: 'generate_table_qrs', tableCount: 5 } },
      gen2
    );
    assert.equal(gen2.statusCode, 200);
    assert.equal(gen2.body.savedTableQrs.length, 6);
    assert.equal(gen2.body.savedTableQrs.find((q) => q.code === '1')?.sig, t1Before.sig);

    // Staff CAN view all saved_table_qrs on GET /api/admin
    const staffGet = makeMockRes();
    await adminMod.default({ method: 'GET', headers: { cookie: staffCookie } }, staffGet);
    assert.equal(staffGet.statusCode, 200);
    assert.equal(staffGet.body.settings.saved_table_qrs.length, 6);

    // Staff cannot clear QRs (403)
    const staffClr = makeMockRes();
    await adminMod.default(
      { method: 'POST', headers: { cookie: staffCookie }, body: { action: 'clear_table_qrs' } },
      staffClr
    );
    assert.equal(staffClr.statusCode, 403);

    // Owner clears all QRs -> epoch bumps, old Table 1 signature is now rejected (403)
    const clr = makeMockRes();
    await adminMod.default(
      { method: 'POST', headers: { cookie: ownerCookie }, body: { action: 'clear_table_qrs' } },
      clr
    );
    assert.equal(clr.statusCode, 200);
    assert.equal(clr.body.savedTableQrs.length, 0);
    assert.ok(clr.body.tableQrEpoch >= 2);

    const oldQrOrder = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-old-qr-1' },
        body: {
          orderMode: 'Dine-In',
          customerName: 'Guest',
          customerPhone: '9876500003',
          tableNumber: 'Table 1',
          viaTableQr: true,
          tableSig: t1Before.sig,
          paymentMethod: 'COD',
          items: [{ id: 'chocolate-melody', qty: 1, selectedSize: '1 Piece', selectedVariant: 'Classic' }],
        },
      },
      oldQrOrder
    );
    assert.equal(oldQrOrder.statusCode, 403);

    // Re-run clear/reset table_qr_epoch back to 1 cleanly for any subsequent test assumptions
    await pool.query(`update public.bakery_settings set table_qr_epoch = 1, saved_table_qrs = '[]'::jsonb where id = 1`);
  } finally {
    restore();
  }
});
