import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'test-session-secret-32-chars-minimum-key';
process.env.OWNER_EMAIL = 'owner@indianbakery.in';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.SUPABASE_URL = 'http://supabase.test.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const { signSession, SESSION_COOKIE_NAME } = await import('../api/_session.js');
const adminMod = await import('../api/admin.js');
const meMod = await import('../api/auth/me.js');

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

function makeCookieHeader(payload, customIatSec = null) {
  const token = signSession(payload, customIatSec ? { iat: customIatSec } : undefined);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

function installRoleMock(opts = {}) {
  const db = {
    settings: {
      id: 1,
      shop_name: 'INDIAN BAKERY',
      upi_id: 'oldshop@ybl',
      upi_name: 'INDIAN BAKERY',
      cod_radius_km: 5,
      prepay_radius_km: 15,
      manual_open_override: 'open',
      delivery_enabled: true,
      last_counter_heartbeat_at: new Date().toISOString(),
      ...(opts.settings || {}),
    },
    staff_members: [
      {
        email: 'staff@indianbakery.in',
        name: 'Counter Staff',
        role: 'staff',
        active: true,
        added_by: 'owner@indianbakery.in',
        created_at: new Date().toISOString(),
      },
      ...(opts.staff_members || []),
    ],
    auth_session_controls: [...(opts.auth_session_controls || [])],
    owner_alerts: [...(opts.owner_alerts || [])],
    admin_activity_log: [...(opts.admin_activity_log || [])],
    customers: [...(opts.customers || [])],
    orders: [...(opts.orders || [])],
    feedback: [...(opts.feedback || [])],
    offers: [...(opts.offers || [])],
    analytics_events: [...(opts.analytics_events || [])],
    menu_items: [
      {
        id: 'pineapple-pastry',
        name: 'Classic Pineapple Pastry',
        category: 'Pastries & Jars',
        group_name: 'Pastries & Jars',
        price: 25,
        veg: true,
        eggless_option: true,
        bestseller: true,
        in_stock: true,
        is_featured: true,
        is_hidden: false,
        is_deleted: false,
      },
      ...(opts.menu_items || []),
    ],
  };

  const origFetch = globalThis.fetch;

  function applyQueryFilters(rows, searchParams) {
    let out = [...rows];
    for (const [k, rawVal] of searchParams.entries()) {
      if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
      if (k === 'or') {
        // Parse Supabase .or('order_status.in.(new,accepted,preparing,ready),payment_status.in.(awaiting_upi_payment,pending_upi_verification,refund_due)')
        const inner = rawVal.replace(/^\(|\)$/g, '');
        const clauses = inner.match(/[a-z_]+\.(?:in\.\([^)]+\)|eq\.[^,]+)/g) || [];
        out = out.filter((row) =>
          clauses.some((cl) => {
            const mIn = /^([a-z_]+)\.in\.\(([^)]+)\)$/.exec(cl);
            if (mIn) {
              const allowed = mIn[2].split(',').map((s) => s.trim());
              return allowed.includes(String(row[mIn[1]] ?? ''));
            }
            const mEq = /^([a-z_]+)\.eq\.(.+)$/.exec(cl);
            if (mEq) {
              return String(row[mEq[1]] ?? '') === mEq[2];
            }
            return false;
          })
        );
        continue;
      }
      if (rawVal.startsWith('eq.')) {
        const val = rawVal.slice(3);
        out = out.filter((r) => String(r[k] ?? '') === val);
      } else if (rawVal.startsWith('gte.')) {
        const val = rawVal.slice(4);
        out = out.filter((r) => String(r[k] ?? '') >= val);
      } else if (rawVal.startsWith('neq.')) {
        const val = rawVal.slice(4);
        out = out.filter((r) => String(r[k] ?? '') !== val);
      } else if (rawVal.startsWith('in.(')) {
        const allowed = rawVal.slice(4, -1).split(',');
        out = out.filter((r) => allowed.includes(String(r[k] ?? '')));
      }
    }
    const orderParam = searchParams.get('order');
    if (orderParam) {
      const [col, dir] = orderParam.split('.');
      out.sort((a, b) => {
        const av = a[col] ?? '';
        const bv = b[col] ?? '';
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return dir === 'desc' ? -cmp : cmp;
      });
    }
    const limitParam = Number(searchParams.get('limit'));
    if (Number.isInteger(limitParam) && limitParam > 0) {
      out = out.slice(0, limitParam);
    }
    return out;
  }

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const table = url.pathname.split('/').filter(Boolean).pop();
    const method = (init.method || 'GET').toUpperCase();
    const reqHeaders = new Headers(init.headers || {});
    const accept = reqHeaders.get('accept') || '';
    const isSingle = accept.includes('application/vnd.pgrst.object+json');
    const body = init.body ? JSON.parse(init.body) : null;

    const jsonRes = (data, status = 200) =>
      new Response(data === null ? 'null' : JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (url.pathname.includes('/rest/v1/rpc/')) {
      if (table === 'record_cash_payment_atomic') {
        const order = db.orders.find((o) => o.id === body.p_order_id);
        if (!order) return jsonRes({ status: 'error', code: 404, error: 'Order not found.' });
        const cur = order.payment_status === 'paid' ? Number(order.verified_amount || order.advance_due || order.subtotal) : 0;
        const expectedRem = Math.max(0, Number(order.subtotal) - cur);
        if (Number(body.p_entered_amount) !== expectedRem) {
          return jsonRes({ status: 'error', code: 400, error: 'Cash amount mismatch.' });
        }
        order.payment_status = 'paid';
        order.verified_amount = cur + Number(body.p_entered_amount);
        order.order_status = order.order_status === 'new' ? 'accepted' : order.order_status;
        return jsonRes({ status: 'ok', order });
      }
      if (table === 'cancel_order_atomic') {
        const order = db.orders.find((o) => o.id === body.p_order_id);
        if (!order) return jsonRes({ status: 'error', code: 404, error: 'Order not found.' });
        const needsRefund =
          ['paid', 'pending_upi_verification', 'refund_due'].includes(order.payment_status) ||
          Number(order.verified_amount || 0) > 0 ||
          Boolean(order.upi_utr);
        order.order_status = 'cancelled';
        order.payment_status = needsRefund ? 'refund_due' : order.payment_status;
        order.reject_reason = body.p_reject_reason;
        return jsonRes({ status: 'ok', order, refundReviewFlagged: needsRefund });
      }
      if (table === 'verify_upi_payment_atomic') {
        const order = db.orders.find((o) => o.id === body.p_order_id);
        if (!order) return jsonRes({ status: 'error', code: 404, error: 'Order not found.' });
        order.payment_status = 'paid';
        order.verified_amount = body.p_entered_amount;
        order.verified_utr = body.p_entered_utr;
        order.order_status = order.order_status === 'new' ? 'accepted' : order.order_status;
        return jsonRes({ status: 'ok', order, soldOutRefundDue: false });
      }
    }

    const handleTable = (arr, pk = 'id') => {
      if (method === 'GET') {
        const filtered = applyQueryFilters(arr, url.searchParams);
        return jsonRes(isSingle ? filtered[0] || null : filtered);
      }
      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body];
        const inserted = [];
        for (const r of rows) {
          const item = { created_at: new Date().toISOString(), ...r };
          if (item[pk] !== undefined) {
            const idx = arr.findIndex((x) => x[pk] === item[pk]);
            if (idx >= 0) arr[idx] = { ...arr[idx], ...item };
            else arr.push(item);
          } else {
            item[pk] = arr.length + 1;
            arr.push(item);
          }
          inserted.push(item);
        }
        return jsonRes(isSingle ? inserted[0] : inserted, 201);
      }
      if (method === 'PATCH') {
        const filtered = applyQueryFilters(arr, url.searchParams);
        const updated = [];
        for (const f of filtered) {
          Object.assign(f, body);
          updated.push(f);
        }
        return jsonRes(isSingle ? updated[0] || null : updated);
      }
      if (method === 'DELETE') {
        const toDel = new Set(applyQueryFilters(arr, url.searchParams));
        for (let i = arr.length - 1; i >= 0; i--) {
          if (toDel.has(arr[i])) arr.splice(i, 1);
        }
        return jsonRes([]);
      }
      return jsonRes([]);
    };

    if (table === 'bakery_settings') {
      if (method === 'GET') return jsonRes(isSingle ? db.settings : [db.settings]);
      if (method === 'PATCH') {
        Object.assign(db.settings, body);
        return jsonRes(isSingle ? db.settings : [db.settings]);
      }
    }
    if (table === 'staff_members') return handleTable(db.staff_members, 'email');
    if (table === 'auth_session_controls') return handleTable(db.auth_session_controls, 'email');
    if (table === 'owner_alerts') return handleTable(db.owner_alerts, 'id');
    if (table === 'admin_activity_log') return handleTable(db.admin_activity_log, 'id');
    if (table === 'menu_items') return handleTable(db.menu_items, 'id');
    if (table === 'offers') return handleTable(db.offers, 'id');
    if (table === 'customers') return handleTable(db.customers, 'sub');
    if (table === 'orders') return handleTable(db.orders, 'id');
    if (table === 'feedback') return handleTable(db.feedback, 'id');
    if (table === 'analytics_events') return handleTable(db.analytics_events, 'id');

    return jsonRes([]);
  };

  return {
    db,
    restore() {
      globalThis.fetch = origFetch;
    },
  };
}

test('Role RBAC: Staff can see orders, update valid status, record payment, mark sold out; Staff blocked from prices, UPI ID, settings, offers, roles', async () => {
  const mock = installRoleMock({
    orders: [
      {
        id: 'IB-ORD-1',
        customer_sub: 'c1',
        customer_name: 'Sita',
        order_mode: 'Dine-In',
        subtotal: 80,
        advance_due: 0,
        payment_method: 'COD',
        payment_status: 'unpaid_cod',
        order_status: 'new',
        created_at: new Date().toISOString(),
      },
    ],
  });
  try {
    const staffCookie = makeCookieHeader({
      sub: 'staff-1',
      name: 'Staff One',
      email: 'staff@indianbakery.in',
      tokenVersion: 1,
    });

    // Staff CAN view dashboard
    const snapRes = makeMockRes();
    await adminMod.default({ method: 'GET', headers: { cookie: staffCookie } }, snapRes);
    assert.equal(snapRes.statusCode, 200);
    assert.equal(snapRes.body.role, 'staff');

    // Staff CAN confirm order & mark sold out
    const acceptRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staffCookie },
        body: { action: 'update_order', orderId: 'IB-ORD-1', orderStatus: 'accepted' },
      },
      acceptRes
    );
    assert.equal(acceptRes.statusCode, 200);

    const stockRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staffCookie },
        body: { action: 'update_menu_item', itemId: 'pineapple-pastry', inStock: false },
      },
      stockRes
    );
    assert.equal(stockRes.statusCode, 200);
    assert.equal(mock.db.menu_items[0].in_stock, false);

    // Staff BLOCKED (403) from changing price, settings/UPI, offers, or staff roles
    for (const [label, body] of [
      ['change price', { action: 'update_menu_item', itemId: 'pineapple-pastry', price: 99 }],
      ['create item', { action: 'create_menu_item', name: 'New Dish', price: 50 }],
      ['update_settings', { action: 'update_settings', shopName: 'Hacked' }],
      ['change UPI ID', { action: 'update_settings', upiId: 'thief@ybl' }],
      ['save_offer', { action: 'save_offer', kind: 'banner', title: 'Free Cake' }],
      ['add_staff', { action: 'add_staff', email: 'friend@gmail.com', name: 'Friend' }],
    ]) {
      const blocked = makeMockRes();
      await adminMod.default(
        { method: 'POST', headers: { cookie: staffCookie }, body },
        blocked
      );
      assert.equal(blocked.statusCode, 403, `Expected 403 for staff trying: ${label}`);
    }
  } finally {
    mock.restore();
  }
});

test('Order steps & payment gates: valid step transitions only, cash/payment required before complete, rejected payment blocked from kitchen', async () => {
  const mock = installRoleMock({
    orders: [
      {
        id: 'IB-COD-1',
        customer_sub: 'c1',
        order_mode: 'Counter Pickup',
        subtotal: 120,
        advance_due: 0,
        payment_method: 'COD',
        payment_status: 'unpaid_cod',
        order_status: 'new',
        created_at: new Date().toISOString(),
      },
      {
        id: 'IB-COD-FAST',
        customer_sub: 'c1',
        order_mode: 'Counter Pickup',
        subtotal: 1,
        advance_due: 0,
        payment_method: 'COD',
        payment_status: 'unpaid_cod',
        order_status: 'accepted',
        created_at: new Date().toISOString(),
      },
      {
        id: 'IB-REJ-1',
        customer_sub: 'c2',
        order_mode: '5km Delivery',
        subtotal: 300,
        advance_due: 300,
        payment_method: 'UPI_UTR',
        upi_utr: '123456789012',
        payment_status: 'rejected',
        order_status: 'new',
        created_at: new Date().toISOString(),
      },
    ],
  });
  try {
    const ownerCookie = makeCookieHeader({
      sub: 'owner-1',
      name: 'Owner',
      email: 'owner@indianbakery.in',
      tokenVersion: 1,
    });

    // Cannot skip new -> completed
    const skipRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-COD-1', orderStatus: 'completed' },
      },
      skipRes
    );
    assert.equal(skipRes.statusCode, 400);

    // Rejected payment cannot enter accepted or preparing
    const rejRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-REJ-1', orderStatus: 'accepted' },
      },
      rejRes
    );
    assert.equal(rejRes.statusCode, 400);

    // Counter grab-and-go Ready button: accepted -> ready directly
    const fastReady = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-COD-FAST', orderStatus: 'ready' },
      },
      fastReady
    );
    assert.equal(fastReady.statusCode, 200);

    // Advance COD cleanly: new -> accepted -> preparing -> ready
    for (const st of ['accepted', 'preparing', 'ready']) {
      const r = makeMockRes();
      await adminMod.default(
        {
          method: 'POST',
          headers: { cookie: ownerCookie },
          body: { action: 'update_order', orderId: 'IB-COD-1', orderStatus: st },
        },
        r
      );
      assert.equal(r.statusCode, 200);
    }

    // Cannot complete while unpaid_cod
    const unpaidComplete = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-COD-1', orderStatus: 'completed' },
      },
      unpaidComplete
    );
    assert.equal(unpaidComplete.statusCode, 400);

    // Record cash payment, then complete succeeds
    const cashRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'record_cash_payment', orderId: 'IB-COD-1', enteredAmount: 120 },
      },
      cashRes
    );
    assert.equal(cashRes.statusCode, 200);
    assert.equal(mock.db.orders[0].payment_status, 'paid');

    const okComplete = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-COD-1', orderStatus: 'completed' },
      },
      okComplete
    );
    assert.equal(okComplete.statusCode, 200);
  } finally {
    mock.restore();
  }
});

test('Cancellation requires reason, and cancelling a paid order marks payment_status = refund_due', async () => {
  const mock = installRoleMock({
    orders: [
      {
        id: 'IB-PAID-1',
        customer_sub: 'c1',
        order_mode: '5km Delivery',
        subtotal: 400,
        advance_due: 400,
        verified_amount: 400,
        payment_method: 'UPI_UTR',
        payment_status: 'paid',
        order_status: 'accepted',
        created_at: new Date().toISOString(),
      },
    ],
  });
  try {
    const ownerCookie = makeCookieHeader({
      sub: 'owner-1',
      name: 'Owner',
      email: 'owner@indianbakery.in',
      tokenVersion: 1,
    });

    // Empty reason must fail
    const noReasonRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-PAID-1', orderStatus: 'cancelled', rejectReason: '  ' },
      },
      noReasonRes
    );
    assert.equal(noReasonRes.statusCode, 400);

    // Valid reason cancels and marks refund_due
    const okCancel = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: {
          action: 'update_order',
          orderId: 'IB-PAID-1',
          orderStatus: 'cancelled',
          rejectReason: 'Oven maintenance — full refund queued',
        },
      },
      okCancel
    );
    assert.equal(okCancel.statusCode, 200);
    assert.equal(mock.db.orders[0].order_status, 'cancelled');
    assert.equal(mock.db.orders[0].payment_status, 'refund_due');
  } finally {
    mock.restore();
  }
});

test('Changing UPI ID requires fresh owner sign-in (<5 min), creates an owner alert, and logs old/new values', async () => {
  const mock = installRoleMock();
  try {
    const staleIat = Math.floor(Date.now() / 1000) - 60 * 15; // 15 mins old
    const staleCookie = makeCookieHeader(
      { sub: 'owner-1', name: 'Owner', email: 'owner@indianbakery.in', tokenVersion: 1 },
      staleIat
    );

    const staleRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: staleCookie },
        body: { action: 'update_settings', upiId: 'newowner@ybl' },
      },
      staleRes
    );
    assert.equal(staleRes.statusCode, 401);
    assert.equal(staleRes.body.requiresFreshAuth, true);
    assert.equal(mock.db.settings.upi_id, 'oldshop@ybl');

    // Fresh sign-in works, creates owner_alert, and records old_values / new_values
    const freshCookie = makeCookieHeader({
      sub: 'owner-1',
      name: 'Owner',
      email: 'owner@indianbakery.in',
      tokenVersion: 1,
    });
    const freshRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: freshCookie },
        body: { action: 'update_settings', upiId: 'newowner@ybl' },
      },
      freshRes
    );
    assert.equal(freshRes.statusCode, 200);
    assert.equal(mock.db.settings.upi_id, 'newowner@ybl');
    assert.equal(mock.db.owner_alerts.length, 1);
    assert.equal(mock.db.owner_alerts[0].alert_type, 'upi_id_changed');
    assert.equal(mock.db.admin_activity_log.length, 1);
    assert.equal(mock.db.admin_activity_log[0].actor_role, 'owner');
    assert.equal(mock.db.admin_activity_log[0].old_values.upi_id, 'oldshop@ybl');
    assert.equal(mock.db.admin_activity_log[0].new_values.upi_id, 'newowner@ybl');
  } finally {
    mock.restore();
  }
});

test('Revenue counts ONLY received paid money, and pending orders beyond 200 recent completed orders are never hidden', async () => {
  const nowIso = new Date().toISOString();
  const olderPendingIso = new Date(Date.now() - 86400000 * 3).toISOString();

  // 205 newer completed & paid orders
  const manyRecent = Array.from({ length: 205 }, (_, i) => ({
    id: `IB-RECENT-${String(i).padStart(3, '0')}`,
    customer_sub: 'c1',
    subtotal: 100,
    advance_due: 0,
    verified_amount: 100,
    payment_method: 'COD',
    payment_status: 'paid',
    order_status: 'completed',
    created_at: new Date(Date.now() - i * 1000).toISOString(),
  }));

  const mock = installRoleMock({
    orders: [
      ...manyRecent,
      // 206th older order that is still pending!
      {
        id: 'IB-OLD-PENDING-CAKE',
        customer_sub: 'c2',
        order_mode: 'Custom Cake',
        subtotal: 700,
        advance_due: 350,
        verified_amount: 350,
        payment_method: 'UPI_UTR',
        payment_status: 'paid',
        order_status: 'new',
        created_at: olderPendingIso,
      },
      // Today unpaid & pending orders that MUST NOT count toward todayRevenue
      {
        id: 'IB-TODAY-UNPAID-COD',
        customer_sub: 'c3',
        subtotal: 400,
        advance_due: 0,
        payment_method: 'COD',
        payment_status: 'unpaid_cod',
        order_status: 'accepted',
        created_at: nowIso,
      },
      {
        id: 'IB-TODAY-UNVERIFIED-UPI',
        customer_sub: 'c4',
        subtotal: 500,
        advance_due: 500,
        payment_method: 'UPI_UTR',
        payment_status: 'pending_upi_verification',
        order_status: 'new',
        created_at: nowIso,
      },
    ],
  });
  try {
    const ownerCookie = makeCookieHeader({
      sub: 'owner-1',
      name: 'Owner',
      email: 'owner@indianbakery.in',
      tokenVersion: 1,
    });
    const res = makeMockRes();
    await adminMod.default({ method: 'GET', headers: { cookie: ownerCookie } }, res);

    assert.equal(res.statusCode, 200);
    // 205 recent orders * ₹100 = ₹20,500 (unpaid ₹400 and unverified ₹500 excluded!)
    assert.equal(res.body.telemetry.todayRevenue, 20500);

    // The 206th older pending order must still be visible in orders list!
    const foundOld = res.body.orders.find((o) => o.id === 'IB-OLD-PENDING-CAKE');
    assert.ok(foundOld, 'Expected old pending order past 200 limit to still be returned');
  } finally {
    mock.restore();
  }
});

test('Removing staff or revoking lost phone immediately invalidates existing active cookies', async () => {
  const mock = installRoleMock();
  try {
    const ownerCookie = makeCookieHeader({
      sub: 'owner-1',
      name: 'Owner',
      email: 'owner@indianbakery.in',
      tokenVersion: 1,
    });
    const staffCookie = makeCookieHeader({
      sub: 'staff-1',
      name: 'Staff',
      email: 'staff@indianbakery.in',
      tokenVersion: 1,
    });

    // Staff cookie works initially
    const beforeRemove = makeMockRes();
    await adminMod.default({ method: 'GET', headers: { cookie: staffCookie } }, beforeRemove);
    assert.equal(beforeRemove.statusCode, 200);

    // Owner removes staff immediately
    const remRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'remove_staff', email: 'staff@indianbakery.in' },
      },
      remRes
    );
    assert.equal(remRes.statusCode, 200);

    // Staff cookie fails immediately on admin AND /api/auth/me
    const afterRemove = makeMockRes();
    await adminMod.default({ method: 'GET', headers: { cookie: staffCookie } }, afterRemove);
    assert.ok([401, 403].includes(afterRemove.statusCode));

    // Owner revokes all sessions for a lost phone (bumps token_version & revoked_before)
    const lostPhoneIat = Math.floor(Date.now() / 1000) - 5;
    const lostPhoneCookie = makeCookieHeader(
      { sub: 'owner-1', name: 'Owner', email: 'owner@indianbakery.in', tokenVersion: 1 },
      lostPhoneIat
    );
    const revokeRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'revoke_sessions', email: 'owner@indianbakery.in' },
      },
      revokeRes
    );
    assert.equal(revokeRes.statusCode, 200);

    const lostPhoneTry = makeMockRes();
    await adminMod.default({ method: 'GET', headers: { cookie: lostPhoneCookie } }, lostPhoneTry);
    assert.equal(lostPhoneTry.statusCode, 401);

    const meRes = makeMockRes();
    await meMod.default({ method: 'GET', headers: { cookie: lostPhoneCookie } }, meRes);
    assert.equal(meRes.body.user, null);
  } finally {
    mock.restore();
  }
});
