import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.SESSION_SECRET = 'test-session-secret-32-chars-minimum-key';
process.env.OWNER_EMAIL = 'owner@indianbakery.in';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.SUPABASE_URL = 'http://supabase.test.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
process.env.VAPID_PUBLIC_KEY = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8';
process.env.VAPID_PRIVATE_KEY = 'test-vapid-private-key-placeholder-for-mock';
process.env.VAPID_SUBJECT = 'mailto:owner@indianbakery.in';

const rootDir = process.cwd();
const { signSession, SESSION_COOKIE_NAME } = await import('../api/_session.js');
const adminMod = await import('../api/admin.js');
const ordersMod = await import('../api/orders.js');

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

function installPwaMock(opts = {}) {
  const todayIso = new Date().toISOString();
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
      last_counter_heartbeat_at: todayIso,
      last_closing_summary_date: '',
      last_closing_summary_sent_at: null,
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
    orders: opts.orders ? [...opts.orders] : [],
    push_subscriptions: opts.pushSubscriptions ? [...opts.pushSubscriptions] : [],
    staff_members: [{ email: 'staff@indianbakery.in', name: 'Counter Staff', role: 'staff', active: true }],
    auth_session_controls: [],
    customers: [{ sub: 'cust-1', name: 'Aarav', email: 'cust@gmail.com', is_blocked: false }],
    feedback: [],
    offers: [],
    analytics_events: [],
    admin_activity_log: [],
    owner_alerts: [],
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const urlStr = typeof input === 'string' ? input : input.url;
    if (!urlStr.startsWith('http://supabase.test.local')) {
      return new Response('ok', { status: 200 });
    }
    const url = new URL(urlStr);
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

    if (url.pathname.includes('/rpc/create_order_atomic')) {
      const order = {
        id: `IB-20261224-ABCD${db.orders.length + 1}`,
        customer_sub: body.p_customer_sub,
        customer_name: body.p_customer_name,
        customer_phone: body.p_customer_phone,
        order_mode: body.p_order_mode,
        items: body.p_items,
        subtotal: body.p_subtotal,
        advance_due: body.p_advance_due,
        payment_method: body.p_payment_method,
        payment_status: body.p_payment_status,
        order_status: 'new',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      db.orders.unshift(order);
      return jsonRes({ status: 'created', order });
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
    if (table === 'staff_members') {
      const emailFilter = url.searchParams.get('email');
      if (emailFilter && emailFilter.startsWith('eq.')) {
        const target = emailFilter.slice(3).toLowerCase();
        const found = db.staff_members.find((s) => s.email.toLowerCase() === target) || null;
        return jsonRes(isSingle ? found : found ? [found] : []);
      }
      return jsonRes(isSingle ? db.staff_members[0] || null : db.staff_members);
    }
    if (table === 'auth_session_controls') return jsonRes(isSingle ? null : []);
    if (table === 'customers') return jsonRes(isSingle ? db.customers[0] : db.customers);
    if (table === 'push_subscriptions') {
      if (method === 'GET') return jsonRes(db.push_subscriptions);
      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body];
        for (const r of rows) {
          const idx = db.push_subscriptions.findIndex((s) => s.endpoint === r.endpoint);
          if (idx >= 0) db.push_subscriptions[idx] = { ...db.push_subscriptions[idx], ...r };
          else db.push_subscriptions.push(r);
        }
        return jsonRes(isSingle ? rows[0] : rows, 201);
      }
      if (method === 'PATCH') {
        for (const s of db.push_subscriptions) {
          Object.assign(s, body);
        }
        return jsonRes(db.push_subscriptions);
      }
    }
    if (table === 'admin_activity_log') {
      if (method === 'POST') db.admin_activity_log.push(body);
      return jsonRes(db.admin_activity_log, method === 'POST' ? 201 : 200);
    }
    return jsonRes([]);
  };

  return { db, restore: () => { globalThis.fetch = origFetch; } };
}

test('PWA 1: Separate /owner and /counter manifests, icons, HTML entrypoints, and Vercel rewrites exist', () => {
  const ownerManifestPath = path.join(rootDir, 'public', 'manifest-owner.json');
  const counterManifestPath = path.join(rootDir, 'public', 'manifest-counter.json');
  const ownerHtmlPath = path.join(rootDir, 'owner.html');
  const counterHtmlPath = path.join(rootDir, 'counter.html');
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));

  assert.equal(fs.existsSync(ownerManifestPath), true, 'manifest-owner.json missing');
  assert.equal(fs.existsSync(counterManifestPath), true, 'manifest-counter.json missing');
  assert.equal(fs.existsSync(ownerHtmlPath), true, 'owner.html missing');
  assert.equal(fs.existsSync(counterHtmlPath), true, 'counter.html missing');

  const ownerManifest = JSON.parse(fs.readFileSync(ownerManifestPath, 'utf8'));
  const counterManifest = JSON.parse(fs.readFileSync(counterManifestPath, 'utf8'));

  assert.equal(ownerManifest.start_url, '/owner');
  assert.equal(ownerManifest.scope, '/owner');
  assert.equal(counterManifest.start_url, '/counter');
  assert.equal(counterManifest.scope, '/counter');
  assert.notEqual(ownerManifest.short_name, counterManifest.short_name);
  assert.notEqual(ownerManifest.icons[0].src, counterManifest.icons[0].src);

  const ownerIcon = fs.readFileSync(path.join(rootDir, 'public', 'icons', 'owner-192.png'));
  const counterIcon = fs.readFileSync(path.join(rootDir, 'public', 'icons', 'counter-192.png'));
  assert.equal(ownerIcon.length > 100, true);
  assert.equal(counterIcon.length > 100, true);
  assert.equal(Buffer.compare(ownerIcon, counterIcon) !== 0, true);

  const rewriteDestinations = (vercelCfg.rewrites || []).map((r) => r.destination);
  assert.equal(rewriteDestinations.includes('/owner.html'), true);
  assert.equal(rewriteDestinations.includes('/counter.html'), true);
});

test('PWA 2: Both service workers enforce network no-store and never cache /api/ orders or payments', () => {
  const ownerSw = fs.readFileSync(path.join(rootDir, 'public', 'owner-sw.js'), 'utf8');
  const counterSw = fs.readFileSync(path.join(rootDir, 'public', 'counter-sw.js'), 'utf8');
  assert.match(ownerSw, /\/api\//);
  assert.match(ownerSw, /no-store/);
  assert.match(counterSw, /\/api\//);
  assert.match(counterSw, /no-store/);
});

test('PWA 3: Closing summary sends once per IST day with real money received and blocks Staff (403)', async () => {
  const nowIso = new Date().toISOString();
  const mock = installPwaMock({
    orders: [
      { id: 'O1', subtotal: 500, verified_amount: 500, payment_status: 'paid', order_status: 'completed', payment_method: 'COD', created_at: nowIso },
      { id: 'O2', subtotal: 300, verified_amount: 300, payment_status: 'paid', order_status: 'ready', payment_method: 'UPI_UTR', created_at: nowIso },
      { id: 'O3', subtotal: 250, payment_status: 'pending_upi_verification', order_status: 'new', payment_method: 'UPI_UTR', created_at: nowIso },
      { id: 'O4', subtotal: 180, payment_status: 'refund_due', order_status: 'cancelled', payment_method: 'UPI_UTR', created_at: nowIso },
    ],
  });

  try {
    const staffRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeCookieHeader({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: { action: 'send_closing_summary' },
      },
      staffRes
    );
    assert.equal(staffRes.statusCode, 403);

    const ownerRes1 = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeCookieHeader({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' }) },
        body: { action: 'send_closing_summary' },
      },
      ownerRes1
    );
    assert.equal(ownerRes1.statusCode, 200);
    assert.equal(ownerRes1.body.alreadySentToday, false);
    assert.equal(ownerRes1.body.summary.moneyReceivedToday, 800);
    assert.equal(ownerRes1.body.summary.refundDueCount, 1);

    // Second call on same IST day must report alreadySentToday without duplicating
    const ownerRes2 = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeCookieHeader({ sub: 'o1', name: 'Owner', email: 'owner@indianbakery.in' }) },
        body: { action: 'send_closing_summary' },
      },
      ownerRes2
    );
    assert.equal(ownerRes2.statusCode, 200);
    assert.equal(ownerRes2.body.alreadySentToday, true);
  } finally {
    mock.restore();
  }
});

test('PWA 4: Push subscription checks role and new order triggers push notifications to Counter subscriptions', async () => {
  const pushMod = await import('../api/_push.js');
  const sentPayloads = [];
  pushMod.setPushSenderForTests(async (sub, payload) => {
    sentPayloads.push({ sub, payload: JSON.parse(payload) });
  });

  const mock = installPwaMock();
  try {
    // Customer denied
    const custRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeCookieHeader({ sub: 'c1', name: 'Cust', email: 'cust@gmail.com' }) },
        body: {
          action: 'subscribe_push',
          appKind: 'counter',
          subscription: { endpoint: 'https://push.test/1', keys: { p256dh: 'k1', auth: 'a1' } },
        },
      },
      custRes
    );
    assert.equal(custRes.statusCode, 403);

    // Staff cannot register owner push channel; forced to counter or rejected
    const staffSubRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: makeCookieHeader({ sub: 's1', name: 'Staff', email: 'staff@indianbakery.in' }) },
        body: {
          action: 'subscribe_push',
          appKind: 'counter',
          subscription: { endpoint: 'https://push.test/counter-1', keys: { p256dh: 'pk1', auth: 'ak1' } },
        },
      },
      staffSubRes
    );
    assert.equal(staffSubRes.statusCode, 200);
    assert.equal(mock.db.push_subscriptions[0].actor_role, 'staff');
    assert.equal(mock.db.push_subscriptions[0].app_kind, 'counter');

    // Customer creates new order -> dispatches push notification to counter device
    const orderRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: {
          'idempotency-key': 'idem-push-order-1',
          cookie: makeCookieHeader({ sub: 'cust-1', name: 'Aarav', email: 'cust@gmail.com' }),
        },
        body: {
          orderMode: 'Counter Pickup',
          customerName: 'Aarav',
          customerPhone: '9876543210',
          gpsLat: 16.7535,
          gpsLng: 78.0222,
          paymentMethod: 'COD',
          items: [{ id: 'chicken-tikka-roll', qty: 2, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
        },
      },
      orderRes
    );
    assert.equal(orderRes.statusCode, 201);
    assert.equal(sentPayloads.length, 1);
    assert.match(sentPayloads[0].payload.title, /New Order/i);
  } finally {
    pushMod.setPushSenderForTests(null);
    mock.restore();
  }
});

test('PWA 5: Counter alarm rings only while unaccepted confirmable new orders exist', async () => {
  const { getConfirmableNewOrders, shouldAlarmRingForOrders } = await import('../src/utils/counterAlerts.js');

  assert.equal(
    shouldAlarmRingForOrders([
      { id: '1', order_status: 'new', payment_status: 'awaiting_upi_payment' },
      { id: '2', order_status: 'preparing', payment_status: 'paid' },
    ]),
    false
  );

  const ringOrders = [
    { id: '3', order_status: 'new', payment_status: 'pay_at_counter' },
    { id: '4', order_status: 'ready', payment_status: 'paid' },
  ];
  assert.equal(getConfirmableNewOrders(ringOrders).length, 1);
  assert.equal(shouldAlarmRingForOrders(ringOrders), true);

  assert.equal(
    shouldAlarmRingForOrders([{ id: '3', order_status: 'accepted', payment_status: 'pay_at_counter' }]),
    false
  );
});
