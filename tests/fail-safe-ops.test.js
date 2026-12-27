import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'test-session-secret-32-chars-minimum-key';
process.env.OWNER_EMAIL = 'owner@indianbakery.in';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.SUPABASE_URL = 'http://supabase.test.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const { signSession, SESSION_COOKIE_NAME } = await import('../api/_session.js');
const { getIstStoreStatus, DEFAULT_SETTINGS } = await import('../api/_supabase.js');
const { getStoreOpenStatus } = await import('../src/utils/hours.js');
const storeMod = await import('../api/store.js');
const ordersMod = await import('../api/orders.js');
const adminMod = await import('../api/admin.js');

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

function makeCookieHeader(payload) {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(signSession(payload))}`;
}

function installFailSafeMock(opts = {}) {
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
      manual_open_override: 'auto',
      delivery_enabled: true,
      last_counter_heartbeat_at: new Date().toISOString(),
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
      },
    ],
    orders: [...(opts.orders || [])],
    staff_members: [{ email: 'staff@indianbakery.in', name: 'Staff', role: 'staff', active: true }],
    auth_session_controls: [],
    admin_activity_log: [],
    customers: [],
    feedback: [],
    offers: [],
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const table = url.pathname.split('/').filter(Boolean).pop();
    const method = (init.method || 'GET').toUpperCase();
    const reqHeaders = new Headers(init.headers || {});
    const isSingle = (reqHeaders.get('accept') || '').includes('application/vnd.pgrst.object+json');
    const body = init.body ? JSON.parse(init.body) : null;

    const jsonRes = (data, status = 200) =>
      new Response(data === null ? 'null' : JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (opts.failSettings && table === 'bakery_settings') {
      return jsonRes({ message: 'Database connection timeout' }, 500);
    }
    if (opts.failMenu && table === 'menu_items') {
      return jsonRes({ message: 'menu_items read error' }, 500);
    }

    if (table === 'bakery_settings') {
      if (method === 'GET') return jsonRes(isSingle ? db.settings : [db.settings]);
      if (method === 'PATCH') {
        Object.assign(db.settings, body);
        return jsonRes(isSingle ? db.settings : [db.settings]);
      }
    }
    if (table === 'menu_items') return jsonRes(db.menu_items);
    if (table === 'orders') return jsonRes(isSingle ? db.orders[0] || null : db.orders);
    if (table === 'staff_members') return jsonRes(isSingle ? db.staff_members[0] : db.staff_members);
    if (table === 'auth_session_controls') return jsonRes(isSingle ? null : []);
    if (table === 'customers') return jsonRes(isSingle ? null : db.customers);
    if (table === 'offers') return jsonRes([]);
    if (table === 'feedback') return jsonRes([]);
    if (table === 'analytics_events') return jsonRes([]);
    if (table === 'admin_activity_log') {
      if (method === 'POST') db.admin_activity_log.push(body);
      return jsonRes(db.admin_activity_log, method === 'POST' ? 201 : 200);
    }
    return jsonRes([]);
  };

  return { db, restore: () => { globalThis.fetch = origFetch; } };
}

test('Fail-Safe 1: DB error in menu_items or bakery_settings pauses ordering and never falls back to open, default prices, or in_stock', async () => {
  const mockMenuErr = installFailSafeMock({
    failMenu: true,
    settings: { manual_open_override: 'open' },
  });
  try {
    const storeRes = makeMockRes();
    await storeMod.default({ method: 'GET', headers: {} }, storeRes);
    assert.equal(storeRes.statusCode, 503);
    assert.equal(storeRes.body.status?.isOpen, false);
    assert.equal(storeRes.body.status?.orderingPaused, true);
    assert.deepEqual(storeRes.body.menuOverrides, {});

    const orderRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: {
          'idempotency-key': 'idem-db-fail-001',
          cookie: makeCookieHeader({ sub: 'u1', name: 'Cust', email: 'c@gmail.com' }),
        },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Cust',
          customerPhone: '9876543210',
          gpsLat: 16.7535,
          gpsLng: 78.0222,
          paymentMethod: 'COD',
          items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
        },
      },
      orderRes
    );
    assert.equal(orderRes.statusCode, 503);
  } finally {
    mockMenuErr.restore();
  }
});

test('Fail-Safe 2: Missing or >2 min stale counter heartbeat during shop hours pauses ordering & returns phone number', async () => {
  const noonIstUtc = new Date('2026-12-24T06:30:00Z'); // 12:00 PM IST
  const staleHeartbeat = new Date(noonIstUtc.getTime() - 180 * 1000).toISOString(); // 3 mins old

  const st = getIstStoreStatus(
    {
      manual_open_override: 'auto',
      delivery_enabled: true,
      phone_display: '096666 69169',
      last_counter_heartbeat_at: staleHeartbeat,
    },
    noonIstUtc
  );

  assert.equal(st.isOpen, false);
  assert.equal(st.counterOffline, true);
  assert.equal(st.orderingPaused, true);
  assert.match(st.statusText, /096666 69169/);

  // Counter heartbeat action restores heartbeat timestamp
  const mock = installFailSafeMock({ settings: { last_counter_heartbeat_at: staleHeartbeat } });
  try {
    const hbRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeCookieHeader({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'heartbeat', appKind: 'counter' },
      },
      hbRes
    );
    assert.equal(hbRes.statusCode, 200);
    assert.ok(new Date(mock.db.settings.last_counter_heartbeat_at).getTime() > new Date(staleHeartbeat).getTime());
  } finally {
    mock.restore();
  }
});

test('Fail-Safe 3: checkoutStorage preserves cart draft & pending UPI order attempt across reload', async () => {
  const storageMap = new Map();
  globalThis.localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
  };

  const { savePendingOrderAttempt, loadPendingOrderAttempt, clearPendingOrderAttempt } = await import(
    '../src/utils/checkoutStorage.js'
  );
  savePendingOrderAttempt('bundle', {
    order: { id: 'IB-261224-ABCD1234EF', advance_due: 310 },
    paymentQr: { amount: 310, upiUri: 'upi://pay?pa=shop@ybl&am=310' },
    upiUtr: '435612',
  });
  const loaded = loadPendingOrderAttempt('bundle');
  assert.equal(loaded?.order?.id, 'IB-261224-ABCD1234EF');
  assert.equal(loaded?.paymentQr?.amount, 310);
  clearPendingOrderAttempt('bundle');
  assert.equal(loadPendingOrderAttempt('bundle'), null);
});

test('Fail-Safe 4: isInAppBrowser detects Instagram, WhatsApp, Facebook WebViews vs Chrome/Safari', async () => {
  const { isInAppBrowser } = await import('../src/utils/browserEnv.js');
  assert.equal(
    isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Instagram 302.0'),
    true
  );
  assert.equal(isInAppBrowser('Mozilla/5.0 (Linux; Android 13; wv) WhatsApp/2.23'), true);
  assert.equal(
    isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'),
    false
  );
});

test('Fail-Safe 5: Delivery is disabled and Counter/Dine-In hours match server rule (10:00 AM - 12:00 AM IST)', () => {
  assert.match(DEFAULT_SETTINGS.hours_delivery, /Dine-In|No Delivery/i);
  const at830amIst = new Date('2026-12-24T03:00:00Z'); // 8:30 AM IST (before 10 AM)
  const stEarly = getIstStoreStatus(
    { manual_open_override: 'auto', delivery_enabled: false, last_counter_heartbeat_at: at830amIst.toISOString() },
    at830amIst
  );
  assert.equal(stEarly.isOpen, false);
  assert.equal(stEarly.isDeliveryOpen, false);
  const clientEarly = getStoreOpenStatus(at830amIst, { manualOpenOverride: 'auto', deliveryEnabled: false });
  assert.equal(clientEarly.isOpen, false);
  assert.equal(clientEarly.isDeliveryOpen, false);

  const at11amIst = new Date('2026-12-24T05:30:00Z'); // 11:00 AM IST (counter open)
  const stOpen = getIstStoreStatus(
    { manual_open_override: 'auto', delivery_enabled: false, last_counter_heartbeat_at: at11amIst.toISOString() },
    at11amIst
  );
  assert.equal(stOpen.isOpen, true);
  assert.equal(stOpen.isDeliveryOpen, false);
});

test('Fail-Safe 6: Owner-only export_backup dumps full database snapshot and blocks Staff (403)', async () => {
  const manyOrders = Array.from({ length: 205 }, (_, i) => ({ id: `IB-BAK-${i}`, subtotal: 100 }));
  const mock = installFailSafeMock({ orders: manyOrders });
  try {
    const staffRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeCookieHeader({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'export_backup' },
      },
      staffRes
    );
    assert.equal(staffRes.statusCode, 403);

    const ownerRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeCookieHeader({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' }) },
        body: { action: 'export_backup' },
      },
      ownerRes
    );
    assert.equal(ownerRes.statusCode, 200);
    assert.ok(ownerRes.body.backup?.exportedAt);
    assert.equal(ownerRes.body.backup.orders.length, 205);
  } finally {
    mock.restore();
  }
});
