import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.SESSION_SECRET = 'test-session-secret-32-chars-minimum-key';
process.env.OWNER_EMAIL = 'owner@indianbakery.in';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.SUPABASE_URL = 'http://supabase.test.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const { signSession, SESSION_COOKIE_NAME } = await import('../api/_session.js');
const { saveCheckoutDraft, loadCheckoutDraft, savePendingOrderAttempt, loadPendingOrderAttempt } =
  await import('../src/utils/checkoutStorage.js');
const { getStoreOpenStatus } = await import('../src/utils/hours.js');
const storeMod = await import('../api/store.js');
const ordersMod = await import('../api/orders.js');
const adminMod = await import('../api/admin.js');
const pushMod = await import('../api/_push.js');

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

function makeCookie(payload) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(signSession(payload))}`;
}

/**
 * Faithful in-memory PostgREST + PostgreSQL advisory lock + constraint test DB simulator.
 */
function installAdversarialTestDb(opts = {}) {
  const nowIso = new Date().toISOString();
  const db = {
    settings: {
      id: 1,
      shop_name: 'INDIAN BAKERY',
      phone_display: '096666 69169',
      whatsapp_number: '919666669169',
      shop_lat: 16.753488,
      shop_lng: 78.022172,
      cod_radius_km: 5,
      prepay_radius_km: 15,
      upi_id: 'shop@ybl',
      upi_name: 'INDIAN BAKERY',
      manual_open_override: 'open',
      delivery_enabled: true,
      custom_cake_advance_pct: 50,
      last_counter_heartbeat_at: nowIso,
      ...(opts.settings || {}),
    },
    menu_items: [
      {
        id: 'chicken-tikka-roll',
        name: 'Chicken Tikka Roll',
        category: 'Rolls & Cafe Bites',
        group_name: 'Rolls & Cafe Bites',
        price: 40,
        veg: false,
        in_stock: true,
        is_hidden: false,
        is_deleted: false,
        size_prices: { 'Classic Roll': 40, 'Double Roll': 75 },
      },
      {
        id: 'fresh-fruit-cake',
        name: 'Exotic Fresh Fruit Cake',
        category: 'Celebration Cakes',
        group_name: 'Celebration Cakes',
        price: 450,
        veg: true,
        in_stock: true,
        is_hidden: false,
        is_deleted: false,
        size_prices: { '½ Kg': 450, '1 Kg': 800, '1.5 Kg Party': 1150 },
      },
    ],
    orders: opts.orders ? [...opts.orders] : [],
    customers: [{ sub: 'cust-1', name: 'Dishonest Cust', email: 'c@gmail.com', is_blocked: false }],
    staff_members: [
      { email: 'staff@indianbakery.in', name: 'Careless Staff', role: 'staff', active: true },
    ],
    auth_session_controls: [],
    push_subscriptions: opts.pushSubscriptions ? [...opts.pushSubscriptions] : [],
    owner_alerts: [],
    admin_activity_log: [],
    analytics_events: [],
    feedback: [],
    offers: [],
  };

  let rpcLock = false;
  let dbDown = Boolean(opts.dbDown);
  const origFetch = globalThis.fetch;

  const filterRows = (rows, params) => {
    let out = [...rows];
    for (const [k, raw] of params.entries()) {
      if (['select', 'order', 'limit'].includes(k)) continue;
      if (k === 'or') {
        // Basic support for or=(upi_utr.eq.X,verified_utr.eq.X)
        const inner = raw.replace(/^\(|\)$/g, '');
        const clauses = inner.split(',');
        out = out.filter((row) =>
          clauses.some((cl) => {
            const [col, op, val] = cl.split('.');
            if (op === 'eq') return String(row[col] ?? '') === val;
            return false;
          })
        );
        continue;
      }
      if (raw.startsWith('eq.')) {
        const val = raw.slice(3);
        out = out.filter((r) => String(r[k] ?? '') === val);
      } else if (raw.startsWith('neq.')) {
        const val = raw.slice(4);
        out = out.filter((r) => String(r[k] ?? '') !== val);
      } else if (raw.startsWith('gte.')) {
        const val = raw.slice(4);
        out = out.filter((r) => String(r[k] ?? '') >= val);
      }
    }
    return out;
  };

  globalThis.fetch = async (input, init = {}) => {
    const urlStr = typeof input === 'string' ? input : input.url;
    if (!urlStr.startsWith('http://supabase.test.local')) {
      return new Response('ok', { status: 200 });
    }
    const url = new URL(urlStr);
    const isRpc = url.pathname.includes('/rpc/');
    const table = url.pathname.split('/').filter(Boolean).pop();
    const method = (init.method || 'GET').toUpperCase();
    const headers = new Headers(init.headers || {});
    const isSingle = (headers.get('accept') || '').includes('application/vnd.pgrst.object+json');
    const body = init.body ? JSON.parse(init.body) : null;

    const jsonRes = (data, status = 200) =>
      new Response(data === null ? 'null' : JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (dbDown) {
      return jsonRes({ message: 'PostgreSQL connection refused / unavailable' }, 500);
    }

    if (isRpc && table === 'create_order_atomic') {
      while (rpcLock) await new Promise((r) => setTimeout(r, 2));
      rpcLock = true;
      try {
        if (body.p_idempotency_key) {
          const existing = db.orders.find(
            (o) =>
              o.customer_sub === body.p_customer_sub && o.idempotency_key === body.p_idempotency_key
          );
          if (existing) {
            return jsonRes({ status: 'deduplicated', order: existing });
          }
        }
        const sinceMs = Date.now() - body.p_window_minutes * 60 * 1000;
        const recentCount = db.orders.filter(
          (o) => o.customer_sub === body.p_customer_sub && new Date(o.created_at).getTime() >= sinceMs
        ).length;
        if (recentCount >= body.p_max_per_window) {
          return jsonRes({ status: 'rate_limited' });
        }
        const order = {
          id: body.p_order_id,
          customer_sub: body.p_customer_sub,
          customer_name: body.p_customer_name,
          customer_email: body.p_customer_email,
          customer_phone: body.p_customer_phone,
          order_mode: body.p_order_mode,
          table_number: body.p_table_number || '',
          delivery_address: body.p_delivery_address || '',
          notes: body.p_notes || '',
          items: body.p_items,
          subtotal: body.p_subtotal,
          advance_due: body.p_advance_due,
          payment_method: body.p_payment_method,
          upi_utr: body.p_upi_utr || '',
          utr_submit_count: 0,
          verified_utr: '',
          verified_amount: null,
          payment_status: body.p_payment_status,
          order_status: 'new',
          idempotency_key: body.p_idempotency_key,
          claimed_via_table_qr: Boolean(body.p_claimed_via_table_qr),
          location_zone: body.p_location_zone,
          distance_km: body.p_distance_km,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        db.orders.unshift(order);
        return jsonRes({ status: 'created', order });
      } finally {
        rpcLock = false;
      }
    }

    if (isRpc && table === 'verify_upi_payment_atomic') {
      while (rpcLock) await new Promise((r) => setTimeout(r, 2));
      rpcLock = true;
      try {
        const order = db.orders.find((o) => o.id === body.p_order_id);
        if (!order) return jsonRes({ status: 'error', code: 404, error: 'Order not found.' });
        if (order.payment_method !== 'UPI_UTR') {
          return jsonRes({ status: 'error', code: 400, error: 'Only UPI orders require verification.' });
        }
        if (['paid', 'refund_due', 'refunded'].includes(order.payment_status)) {
          return jsonRes({ status: 'conflict', code: 409, error: 'This UPI payment was already verified.' });
        }
        if (order.order_status === 'cancelled') {
          return jsonRes({ status: 'error', code: 400, error: 'Cannot verify payment on cancelled order.' });
        }
        const subUtr = String(order.upi_utr || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        const entUtr = String(body.p_entered_utr || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        if (!subUtr || entUtr !== subUtr) {
          return jsonRes({ status: 'error', code: 400, error: 'Bank UTR mismatch.' });
        }
        const expected = order.advance_due > 0 ? order.advance_due : order.subtotal;
        if (Number(body.p_entered_amount) !== Number(expected)) {
          return jsonRes({ status: 'error', code: 400, error: 'Amount mismatch.' });
        }
        const soldOut = Array.isArray(body.p_sold_out_items) ? body.p_sold_out_items : [];
        const hasSoldOut = soldOut.length > 0;
        order.payment_status = hasSoldOut ? 'refund_due' : 'paid';
        order.order_status = hasSoldOut ? 'cancelled' : order.order_status === 'new' ? 'accepted' : order.order_status;
        order.verified_amount = body.p_entered_amount;
        order.verified_utr = entUtr;
        if (hasSoldOut) {
          order.reject_reason = `Sold out during payment: ${soldOut.join(', ')}`;
          db.owner_alerts.unshift({
            id: db.owner_alerts.length + 1,
            alert_type: 'payment_sold_out_conflict',
            severity: 'high',
            title: `Sold Out During Payment · ${order.id}`,
            acknowledged: false,
            created_at: new Date().toISOString(),
          });
        }
        return jsonRes({ status: 'ok', order, soldOutRefundDue: hasSoldOut });
      } finally {
        rpcLock = false;
      }
    }

    if (isRpc && table === 'cancel_order_atomic') {
      while (rpcLock) await new Promise((r) => setTimeout(r, 2));
      rpcLock = true;
      try {
        const order = db.orders.find((o) => o.id === body.p_order_id);
        if (!order) return jsonRes({ status: 'error', code: 404, error: 'Order not found.' });
        if (['completed', 'cancelled'].includes(order.order_status)) {
          return jsonRes({ status: 'conflict', code: 409, error: 'Already finalized.' });
        }
        const needsRefund =
          ['paid', 'pending_upi_verification', 'refund_due'].includes(order.payment_status) ||
          Number(order.verified_amount || 0) > 0 ||
          Boolean(order.upi_utr);
        order.order_status = 'cancelled';
        order.payment_status = needsRefund ? 'refund_due' : order.payment_status;
        order.reject_reason = body.p_reject_reason;
        return jsonRes({ status: 'ok', order, refundReviewFlagged: needsRefund });
      } finally {
        rpcLock = false;
      }
    }

    if (table === 'bakery_settings') {
      if (method === 'GET') return jsonRes(isSingle ? db.settings : [db.settings]);
      if (method === 'PATCH') {
        Object.assign(db.settings, body);
        return jsonRes(isSingle ? db.settings : [db.settings]);
      }
    }

    if (table === 'menu_items') {
      if (method === 'GET') return jsonRes(db.menu_items);
      if (method === 'PATCH') {
        const matched = filterRows(db.menu_items, url.searchParams);
        for (const row of matched) Object.assign(row, body);
        return jsonRes(isSingle ? matched[0] || null : matched);
      }
    }

    if (table === 'orders') {
      const matched = filterRows(db.orders, url.searchParams);
      if (method === 'GET') return jsonRes(isSingle ? matched[0] || null : matched);
      if (method === 'PATCH') {
        if (matched.length === 0) {
          return jsonRes({ code: 'PGRST116', message: '0 rows updated' }, isSingle ? 406 : 200);
        }
        // Check unique UTR constraint if upi_utr is being updated
        if (body.upi_utr) {
          const conflict = db.orders.find(
            (o) =>
              o.id !== matched[0].id &&
              o.order_status !== 'cancelled' &&
              o.upi_utr === body.upi_utr
          );
          if (conflict) {
            return jsonRes({ code: '23505', message: 'duplicate key value violates unique index' }, 409);
          }
        }
        for (const r of matched) Object.assign(r, body);
        return jsonRes(isSingle ? matched[0] : matched);
      }
    }

    if (table === 'customers') {
      const matched = filterRows(db.customers, url.searchParams);
      if (method === 'GET') return jsonRes(isSingle ? matched[0] || null : matched);
      return jsonRes(matched);
    }

    if (table === 'staff_members') {
      const matched = filterRows(db.staff_members, url.searchParams);
      return jsonRes(isSingle ? matched[0] || null : matched);
    }

    if (table === 'auth_session_controls') {
      const matched = filterRows(db.auth_session_controls, url.searchParams);
      return jsonRes(isSingle ? matched[0] || null : matched);
    }

    if (table === 'owner_alerts') {
      if (method === 'POST') {
        const row = { id: db.owner_alerts.length + 1, ...body, created_at: new Date().toISOString() };
        db.owner_alerts.unshift(row);
        return jsonRes(row, 201);
      }
      return jsonRes(db.owner_alerts);
    }

    if (table === 'admin_activity_log') {
      if (method === 'POST') {
        db.admin_activity_log.unshift(body);
        return jsonRes(body, 201);
      }
      return jsonRes(db.admin_activity_log);
    }

    if (table === 'push_subscriptions') {
      return jsonRes(db.push_subscriptions);
    }

    return jsonRes([]);
  };

  return {
    db,
    setDbDown: (val) => {
      dbDown = val;
    },
    restore: () => {
      globalThis.fetch = origFetch;
    },
  };
}

test('Attack 1: Fake (000000000000 / junk) and Reused UTR + Staff Bank Mismatch rejected', async () => {
  const mock = installAdversarialTestDb({
    orders: [
      {
        id: 'IB-EXISTING-PAID',
        customer_sub: 'other-user',
        order_mode: '5km Delivery',
        payment_method: 'UPI_UTR',
        payment_status: 'paid',
        order_status: 'completed',
        upi_utr: '435678912345',
        verified_utr: '435678912345',
        subtotal: 310,
        advance_due: 310,
        items: [{ id: 'chicken-tikka-roll', qty: 1 }],
        created_at: new Date().toISOString(),
      },
      {
        id: 'IB-CUST-ORDER',
        customer_sub: 'cust-1',
        customer_name: 'Dishonest Cust',
        customer_phone: '9876543210',
        order_mode: '5km Delivery',
        payment_method: 'UPI_UTR',
        payment_status: 'awaiting_upi_payment',
        order_status: 'new',
        upi_utr: '',
        utr_submit_count: 0,
        subtotal: 80,
        advance_due: 80,
        items: [{ id: 'chicken-tikka-roll', name: 'Chicken Tikka Roll', qty: 2 }],
        created_at: new Date().toISOString(),
      },
    ],
  });

  try {
    const custCookie = makeCookie({ sub: 'cust-1', name: 'Dishonest', email: 'c@gmail.com' });
    const staffCookie = makeCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' });

    // 1a. Dishonest customer enters obvious dummy fake UTR '000000000000' -> must reject 400
    const fakeRepeatRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'PATCH',
        headers: { cookie: custCookie },
        body: { action: 'submit_utr', orderId: 'IB-CUST-ORDER', upiUtr: '000000000000' },
      },
      fakeRepeatRes
    );
    assert.equal(fakeRepeatRes.statusCode, 400, 'Repeated zero dummy UTR must be rejected');

    // 1b. Dishonest customer tries to reuse another customer's UTR '435678912345' -> must reject 400
    const reuseRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'PATCH',
        headers: { cookie: custCookie },
        body: { action: 'submit_utr', orderId: 'IB-CUST-ORDER', upiUtr: '435678912345' },
      },
      reuseRes
    );
    assert.equal(reuseRes.statusCode, 400, 'Reused UTR from earlier order must be rejected');

    // 1c. Customer submits valid format UTR, then careless staff enters wrong amount ₹50 instead of ₹80
    const realUtrRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'PATCH',
        headers: { cookie: custCookie },
        body: { action: 'submit_utr', orderId: 'IB-CUST-ORDER', upiUtr: '998877665544' },
      },
      realUtrRes
    );
    assert.equal(realUtrRes.statusCode, 200);

    const mismatchRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staffCookie },
        body: {
          action: 'verify_upi_payment',
          orderId: 'IB-CUST-ORDER',
          enteredAmount: 50,
          enteredUtr: '998877665544',
        },
      },
      mismatchRes
    );
    assert.equal(mismatchRes.statusCode, 400);
    assert.equal(mock.db.orders[1].payment_status, 'pending_upi_verification');
  } finally {
    mock.restore();
  }
});

test('Attack 2 & 3: Changed Price + Odd Size/Variant rejected/overridden by server catalog', async () => {
  const mock = installAdversarialTestDb();
  try {
    const custCookie = makeCookie({ sub: 'cust-1', name: 'Dishonest', email: 'c@gmail.com' });

    // Tamper subtotal & unitPrice to ₹1
    const priceRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-tamper-price-1' },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Dishonest Cust',
          customerPhone: '9876543210',
          paymentMethod: 'COD',
          subtotal: 1,
          advanceDue: 1,
          items: [
            {
              id: 'chicken-tikka-roll',
              qty: 2,
              unitPrice: 1,
              price: 1,
              selectedSize: 'Classic Roll',
              selectedVariant: 'Chicken',
            },
          ],
        },
      },
      priceRes
    );
    assert.equal(priceRes.statusCode, 201);
    assert.equal(priceRes.body.order.subtotal, 80); // 2 × ₹40, NOT ₹1

    // Odd size & odd variant rejected
    const oddSizeRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-odd-size-1' },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Dishonest Cust',
          customerPhone: '9876543210',
          paymentMethod: 'COD',
          items: [
            {
              id: 'chicken-tikka-roll',
              qty: 1,
              selectedSize: 'Mega Free Slice',
              selectedVariant: 'Classic',
            },
          ],
        },
      },
      oddSizeRes
    );
    assert.equal(oddSizeRes.statusCode, 400);

    const oddVarRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-odd-var-1' },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Dishonest Cust',
          customerPhone: '9876543210',
          paymentMethod: 'COD',
          items: [
            {
              id: 'chicken-tikka-roll',
              qty: 1,
              selectedSize: 'Classic Roll',
              selectedVariant: 'Gold Plated',
            },
          ],
        },
      },
      oddVarRes
    );
    assert.equal(oddVarRes.statusCode, 400);
  } finally {
    mock.restore();
  }
});

test('Attack 4: Fake GPS (0,0 / out-of-area Hyderabad / missing) and Forged Table QR blocked', async () => {
  const mock = installAdversarialTestDb();
  try {
    const custCookie = makeCookie({ sub: 'cust-1', name: 'Dishonest', email: 'c@gmail.com' });

    // Forged Table QR signature -> treated as unverified claim (location_zone must NOT be trusted as 'table_qr')
    const tableRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-fake-table-1' },
        body: {
          orderMode: 'Dine-In',
          customerName: 'Dishonest Cust',
          customerPhone: '9876543210',
          tableNumber: 'Table 4',
          viaTableQr: true,
          tableSig: 'forged_sig_1234567890abcdef',
          paymentMethod: 'COD',
          items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
        },
      },
      tableRes
    );
    assert.equal(tableRes.statusCode, 201);
    assert.notEqual(tableRes.body.order.location_zone, 'table_qr');

    // Fake GPS (0, 0) & Hyderabad (~95 km away) blocked for delivery
    for (const [label, coords] of [
      ['null_island', { gpsLat: 0, gpsLng: 0 }],
      ['hyderabad_far', { gpsLat: 17.385, gpsLng: 78.4867 }],
      ['nan_string', { gpsLat: 'NaN', gpsLng: 'NaN' }],
    ]) {
      const gpsRes = makeMockRes();
      await ordersMod.default(
        {
          method: 'POST',
          headers: { cookie: custCookie, 'idempotency-key': `idem-gps-${label}` },
          body: {
            orderMode: '5km Delivery',
            deliveryAddress: 'Some fake distant address road',
            customerName: 'Dishonest Cust',
            customerPhone: '9876543210',
            paymentMethod: 'UPI_UTR',
            ...coords,
            items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
          },
        },
        gpsRes
      );
      assert.equal(gpsRes.statusCode, 400, `Fake GPS (${label}) must be rejected`);
    }
  } finally {
    mock.restore();
  }
});

test('Attack 5: 30 orders at once capped atomically at 5 per 30 mins (25 rejected with 429)', async () => {
  const mock = installAdversarialTestDb();
  try {
    const custCookie = makeCookie({ sub: 'cust-1', name: 'Spammer', email: 'c@gmail.com' });
    const responses = await Promise.all(
      Array.from({ length: 30 }, (_, i) => {
        const res = makeMockRes();
        return ordersMod
          .default(
            {
              method: 'POST',
              headers: { cookie: custCookie, 'idempotency-key': `idem-burst-${i}` },
              body: {
                orderMode: 'Counter Pickup',
                customerName: 'Spammer',
                customerPhone: '9876543210',
                paymentMethod: 'COD',
                items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
              },
            },
            res
          )
          .then(() => res);
      })
    );

    const created = responses.filter((r) => r.statusCode === 201);
    const limited = responses.filter((r) => r.statusCode === 429);
    assert.equal(created.length, 5);
    assert.equal(limited.length, 25);
    assert.equal(mock.db.orders.length, 5);
  } finally {
    mock.restore();
  }
});

test('Attack 6 & 7: Double Tap (Customer & Parallel Staff Verification) + Lost Reply Recovery', async () => {
  const mock = installAdversarialTestDb();
  try {
    const custCookie = makeCookie({ sub: 'cust-1', name: 'Customer', email: 'c@gmail.com' });
    const staffCookie = makeCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' });

    // Customer double-tap & lost-reply retry with exact same Idempotency-Key
    const first = makeMockRes();
    const retryAfterLostReply = makeMockRes();
    await Promise.all([
      ordersMod.default(
        {
          method: 'POST',
          headers: { cookie: custCookie, 'idempotency-key': 'idem-lost-reply-42' },
          body: {
            orderMode: '5km Delivery',
            deliveryAddress: 'Padmavathi Colony, Mahbubnagar',
            gpsLat: 16.754,
            gpsLng: 78.023,
            customerName: 'Customer',
            customerPhone: '9876543210',
            paymentMethod: 'UPI_UTR',
            items: [{ id: 'chicken-tikka-roll', qty: 2, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
          },
        },
        first
      ),
      ordersMod.default(
        {
          method: 'POST',
          headers: { cookie: custCookie, 'idempotency-key': 'idem-lost-reply-42' },
          body: {
            orderMode: '5km Delivery',
            deliveryAddress: 'Padmavathi Colony, Mahbubnagar',
            gpsLat: 16.754,
            gpsLng: 78.023,
            customerName: 'Customer',
            customerPhone: '9876543210',
            paymentMethod: 'UPI_UTR',
            items: [{ id: 'chicken-tikka-roll', qty: 2, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
          },
        },
        retryAfterLostReply
      ),
    ]);

    assert.equal(mock.db.orders.length, 1);
    const createdId = mock.db.orders[0].id;
    assert.equal(first.body.order.id, createdId);
    assert.equal(retryAfterLostReply.body.order.id, createdId);
    assert.equal(retryAfterLostReply.body.paymentQr.amount, 80);

    // Customer attaches UTR
    await ordersMod.default(
      {
        method: 'PATCH',
        headers: { cookie: custCookie },
        body: { action: 'submit_utr', orderId: createdId, upiUtr: '554433221100' },
      },
      makeMockRes()
    );

    // Two staff devices / double-tap click Verify UPI simultaneously -> only ONE must succeed, second gets 409!
    const tap1 = makeMockRes();
    const tap2 = makeMockRes();
    await Promise.all([
      adminMod.default(
        {
          method: 'POST',
          headers: { cookie: staffCookie },
          body: { action: 'verify_upi_payment', orderId: createdId, enteredAmount: 80, enteredUtr: '554433221100' },
        },
        tap1
      ),
      adminMod.default(
        {
          method: 'POST',
          headers: { cookie: staffCookie },
          body: { action: 'verify_upi_payment', orderId: createdId, enteredAmount: 80, enteredUtr: '554433221100' },
        },
        tap2
      ),
    ]);

    const codes = [tap1.statusCode, tap2.statusCode].sort();
    assert.deepEqual(codes, [200, 409], 'Parallel double-tap verify_upi_payment must yield one 200 and one 409');
  } finally {
    mock.restore();
  }
});

test('Attack 8: Sold out during payment prevents cooking sold-out items and protects refund_due', async () => {
  const pushSent = [];
  pushMod.setPushSenderForTests(async (_sub, payload) => pushSent.push(JSON.parse(payload)));

  const mock = installAdversarialTestDb({
    pushSubscriptions: [
      { endpoint: 'https://push.test/c1', p256dh: 'p1', auth: 'a1', app_kind: 'counter', active: true },
    ],
  });

  try {
    const custCookie = makeCookie({ sub: 'cust-1', name: 'Customer', email: 'c@gmail.com' });
    const staffCookie = makeCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' });

    // 1. Customer creates UPI order while Chicken Tikka Roll is in stock
    const createRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-soldout-during-pay' },
        body: {
          orderMode: '5km Delivery',
          deliveryAddress: 'Padmavathi Colony, Mahbubnagar',
          gpsLat: 16.754,
          gpsLng: 78.023,
          customerName: 'Customer',
          customerPhone: '9876543210',
          paymentMethod: 'UPI_UTR',
          items: [{ id: 'chicken-tikka-roll', qty: 2, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
        },
      },
      createRes
    );
    assert.equal(createRes.statusCode, 201);
    const orderId = createRes.body.order.id;

    // 2. While customer is paying on GPay, staff marks Chicken Tikka Roll SOLD OUT
    const soldOutRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staffCookie },
        body: { action: 'update_menu_item', itemId: 'chicken-tikka-roll', inStock: false },
      },
      soldOutRes
    );
    assert.equal(soldOutRes.statusCode, 200);
    assert.equal(mock.db.menu_items[0].in_stock, false);

    // 3. Customer returns and submits UTR
    const utrRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'PATCH',
        headers: { cookie: custCookie },
        body: { action: 'submit_utr', orderId, upiUtr: '776655443322' },
      },
      utrRes
    );
    assert.equal(utrRes.statusCode, 200);
    assert.equal(utrRes.body.soldOutConflict, true, 'UTR response must flag soldOutConflict');
    assert.deepEqual(utrRes.body.soldOutItems, ['Chicken Tikka Roll']);

    // 4a. Careless staff tries Confirm / Kitchen accept directly -> blocked 409 Conflict!
    const acceptSoldOutRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staffCookie },
        body: { action: 'update_order', orderId, orderStatus: 'accepted' },
      },
      acceptSoldOutRes
    );
    assert.equal(acceptSoldOutRes.statusCode, 409);

    // 4b. Staff verifies bank UPI -> records verified money, cancels sold-out order & sets refund_due
    const verifyRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staffCookie },
        body: { action: 'verify_upi_payment', orderId, enteredAmount: 80, enteredUtr: '776655443322' },
      },
      verifyRes
    );
    assert.equal(verifyRes.statusCode, 200);
    assert.equal(verifyRes.body.soldOutRefundDue, true);
    assert.equal(verifyRes.body.order.order_status, 'cancelled');
    assert.equal(verifyRes.body.order.payment_status, 'refund_due');
    assert.equal(mock.db.owner_alerts.length >= 1, true);
  } finally {
    pushMod.setPushSenderForTests(null);
    mock.restore();
  }
});

test('Attack 9 & 10: Staff changing UPI rejected (403) + Completing unpaid order rejected (400)', async () => {
  const mock = installAdversarialTestDb({
    orders: [
      {
        id: 'IB-UNPAID-COD',
        customer_sub: 'cust-1',
        order_mode: 'Counter Pickup',
        payment_method: 'COD',
        payment_status: 'unpaid_cod',
        order_status: 'ready',
        subtotal: 80,
        items: [],
        created_at: new Date().toISOString(),
      },
    ],
  });
  try {
    const staffCookie = makeCookie({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' });

    const upiRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staffCookie },
        body: { action: 'update_settings', upiId: 'thief@ybl' },
      },
      upiRes
    );
    assert.equal(upiRes.statusCode, 403);
    assert.equal(mock.db.settings.upi_id, 'shop@ybl');

    const compRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staffCookie },
        body: { action: 'update_order', orderId: 'IB-UNPAID-COD', orderStatus: 'completed' },
      },
      compRes
    );
    assert.equal(compRes.statusCode, 400);
    assert.equal(mock.db.orders[0].order_status, 'ready');
  } finally {
    mock.restore();
  }
});

test('Attack 11: Database Down returns 503 fail-closed across /api/store, /api/orders (POST & PATCH), and /api/admin', async () => {
  const mock = installAdversarialTestDb({ dbDown: true });
  try {
    const custCookie = makeCookie({ sub: 'cust-1', name: 'Cust', email: 'c@gmail.com' });
    const ownerCookie = makeCookie({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' });

    const storeRes = makeMockRes();
    await storeMod.default({ method: 'GET', headers: {} }, storeRes);
    assert.equal(storeRes.statusCode, 503);
    assert.equal(storeRes.body.status?.isOpen, false);

    const postOrderRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-db-down' },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Cust',
          customerPhone: '9876543210',
          paymentMethod: 'COD',
          items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
        },
      },
      postOrderRes
    );
    assert.equal(postOrderRes.statusCode, 503);

    const patchOrderRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'PATCH',
        headers: { cookie: custCookie },
        body: { action: 'submit_utr', orderId: 'IB-ANY', upiUtr: '998877665544' },
      },
      patchOrderRes
    );
    assert.equal(patchOrderRes.statusCode, 503);

    const adminGetRes = makeMockRes();
    await adminMod.default({ method: 'GET', headers: { cookie: ownerCookie } }, adminGetRes);
    assert.equal(adminGetRes.statusCode, 503);

    const adminPostRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-ANY', orderStatus: 'accepted' },
      },
      adminPostRes
    );
    assert.equal(adminPostRes.statusCode, 503);
  } finally {
    mock.restore();
  }
});

test('Attack 12: Phone Offline pauses ordering safely, preserves pending UPI draft, and Counter/Owner UI displays Offline warning', () => {
  // Verify fail-closed offline fallback when no settings loaded
  const status = getStoreOpenStatus(new Date(), null);
  assert.equal(status.isOpen, false);
  assert.equal(status.orderingPaused, true);

  // Verify localStorage draft + pending UPI QR persist during phone offline/reload
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  saveCheckoutDraft('tray', { customerName: 'Offline User', customerPhone: '9876543210', orderMode: '5km Delivery' });
  savePendingOrderAttempt('tray', { order: { id: 'IB-OFFLINE-1', subtotal: 310 }, upiUtr: '887766554433' });
  assert.equal(loadCheckoutDraft('tray').customerName, 'Offline User');
  assert.equal(loadPendingOrderAttempt('tray').order.id, 'IB-OFFLINE-1');

  // Verify CounterPwa, OwnerPwa, and AdminDashboard contain visible Offline banner
  for (const rel of ['src/components/CounterPwa.jsx', 'src/components/OwnerPwa.jsx', 'src/components/AdminDashboard.jsx']) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.match(src, /Offline/i);
    assert.match(src, /lastSyncAt/);
  }
});

test('₹1 Menu Item: chocolate - melody is priced accurately at ₹1 with exact ₹1 UPI QR', async () => {
  const mock = installAdversarialTestDb();
  try {
    const custCookie = makeCookie({ sub: 'cust-1', name: 'Owner Tester', email: 'c@gmail.com' });
    const res = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie: custCookie, 'idempotency-key': 'idem-melody-1rs' },
        body: {
          orderMode: '5km Delivery',
          deliveryAddress: 'Padmavathi Colony, Mahbubnagar',
          gpsLat: 16.754,
          gpsLng: 78.023,
          customerName: 'Owner Tester',
          customerPhone: '9876543210',
          paymentMethod: 'UPI_UTR',
          items: [
            {
              id: 'chocolate-melody',
              qty: 1,
              selectedSize: '1 Piece',
              selectedVariant: 'Classic',
            },
          ],
        },
      },
      res
    );
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.order.items[0].name, 'chocolate - melody');
    assert.equal(res.body.order.subtotal, 1);
    assert.equal(res.body.order.advance_due, 1);
    assert.equal(res.body.paymentQr.amount, 1);
    assert.match(res.body.paymentQr.upiUri, /am=1&/);
  } finally {
    mock.restore();
  }
});
