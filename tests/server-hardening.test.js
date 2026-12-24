import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'test-session-secret-32-chars-minimum-key';
process.env.OWNER_EMAIL = 'owner@indianbakery.in';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.SUPABASE_URL = 'http://supabase.test.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const { signSession, signTableToken, SESSION_COOKIE_NAME } = await import('../api/_session.js');
const { evaluateZoneRules } = await import('../api/_supabase.js');
const { resolveServerCartItems } = await import('../api/_menuCatalog.js');
const ordersMod = await import('../api/orders.js');
const adminMod = await import('../api/admin.js');
const feedbackMod = await import('../api/feedback.js');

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
  const token = signSession(payload);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

function installSupabaseFetchMock(opts = {}) {
  const db = {
    settings: {
      id: 1,
      shop_name: 'INDIAN BAKERY',
      shop_lat: 16.753488,
      shop_lng: 78.022172,
      cod_radius_km: 5,
      prepay_radius_km: 15,
      upi_id: '9666669169@ybl',
      upi_name: 'INDIAN BAKERY',
      fssai_number: '13624011000123',
      manual_open_override: 'open',
      delivery_enabled: true,
      custom_cake_advance_pct: 50,
      last_counter_heartbeat_at: new Date().toISOString(),
      ...(opts.settings || {}),
    },
    customers: [...(opts.customers || [])],
    orders: [...(opts.orders || [])],
    feedback: [...(opts.feedback || [])],
    menu_items: [
      {
        id: 'chicken-tikka-roll',
        name: 'Chicken Tikka Roll',
        category: 'Rolls & Cafe Bites',
        group_name: 'Rolls & Cafe Bites',
        price: 40,
        veg: false,
        eggless_option: false,
        bestseller: true,
        in_stock: true,
        is_featured: true,
        is_hidden: false,
        is_deleted: false,
      },
      ...(opts.menu_items || []),
    ],
  };

  const calls = [];
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const isRpc = parts.includes('rpc');
    const table = parts[parts.length - 1];
    const method = (init.method || 'GET').toUpperCase();
    const reqHeaders = new Headers(init.headers || {});
    const accept = reqHeaders.get('accept') || '';
    const isSingle = accept.includes('application/vnd.pgrst.object+json');
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ table, method, query: url.search, body });

    const jsonRes = (data, status = 200, extraHeaders = {}) =>
      new Response(data === null ? 'null' : JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...extraHeaders },
      });

    if (isRpc && table === 'create_order_atomic') {
      if (opts.failOrderInsert) {
        return jsonRes({ message: 'Simulated DB insert error' }, 500);
      }
      const newOrder = {
        id: body.p_order_id,
        customer_sub: body.p_customer_sub,
        customer_name: body.p_customer_name,
        customer_email: body.p_customer_email,
        customer_phone: body.p_customer_phone,
        order_mode: body.p_order_mode,
        table_number: body.p_table_number || '',
        delivery_address: body.p_delivery_address || '',
        notes: body.p_notes || '',
        items: body.p_items || [],
        subtotal: body.p_subtotal,
        advance_due: body.p_advance_due,
        payment_method: body.p_payment_method,
        upi_utr: body.p_upi_utr || '',
        payment_status: body.p_payment_status,
        order_status: 'new',
        idempotency_key: body.p_idempotency_key || '',
        location_zone: body.p_location_zone,
        claimed_via_table_qr: Boolean(body.p_claimed_via_table_qr),
        location_claim: body.p_location_claim || '',
        created_at: new Date().toISOString(),
      };
      db.orders.push(newOrder);
      return jsonRes({ status: 'created', order: newOrder });
    }

    if (isRpc && table === 'submit_feedback_atomic') {
      if ((opts.recentFeedbackCount ?? 0) >= 5) {
        return jsonRes({ status: 'rate_limited' });
      }
      db.feedback.push({
        customer_sub: body.p_customer_sub,
        message: body.p_message,
        rating: body.p_rating,
      });
      return jsonRes({ status: 'created' });
    }

    if (isRpc && table === 'cancel_order_atomic') {
      const order = db.orders.find((o) => o.id === body.p_order_id);
      if (!order) return jsonRes({ status: 'error', code: 404, error: 'Order not found.' });
      order.order_status = 'cancelled';
      order.reject_reason = body.p_reject_reason;
      const cust = db.customers.find((c) => c.sub === order.customer_sub);
      if (cust) {
        const active = db.orders.filter((o) => o.customer_sub === cust.sub && o.order_status !== 'cancelled');
        cust.orders_count = active.length;
        cust.total_spent = active.reduce((s, o) => s + Number(o.subtotal || 0), 0);
      }
      return jsonRes({ status: 'ok', order, refundReviewFlagged: false });
    }

    if (table === 'bakery_settings') {
      if (method === 'GET') return jsonRes(isSingle ? db.settings : [db.settings]);
      if (method === 'PATCH') {
        Object.assign(db.settings, body);
        return jsonRes(isSingle ? db.settings : [db.settings]);
      }
    }

    if (table === 'menu_items') {
      return jsonRes(db.menu_items);
    }

    if (table === 'offers') {
      return jsonRes([]);
    }

    if (table === 'customers') {
      if (method === 'GET') {
        const subParam = url.searchParams.get('sub')?.replace(/^eq\./, '');
        const found = db.customers.find((c) => c.sub === subParam) || null;
        return jsonRes(isSingle ? found : found ? [found] : []);
      }
      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body];
        for (const r of rows) {
          const idx = db.customers.findIndex((c) => c.sub === r.sub);
          if (idx >= 0) db.customers[idx] = { ...db.customers[idx], ...r };
          else db.customers.push(r);
        }
        return jsonRes(isSingle ? rows[0] : rows, 201);
      }
      if (method === 'PATCH') {
        const subParam = url.searchParams.get('sub')?.replace(/^eq\./, '');
        const idx = db.customers.findIndex((c) => c.sub === subParam);
        if (idx >= 0) {
          db.customers[idx] = { ...db.customers[idx], ...body };
          return jsonRes(isSingle ? db.customers[idx] : [db.customers[idx]]);
        }
        return jsonRes(isSingle ? null : []);
      }
    }

    if (table === 'orders') {
      if (method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: { 'content-range': `0-0/${opts.recentOrderCount ?? 0}` },
        });
      }
      if (method === 'GET') {
        const idParam = url.searchParams.get('id')?.replace(/^eq\./, '');
        const subParam = url.searchParams.get('customer_sub')?.replace(/^eq\./, '');
        let filtered = db.orders;
        if (idParam) filtered = filtered.filter((o) => o.id === idParam);
        if (subParam) filtered = filtered.filter((o) => o.customer_sub === subParam);
        return jsonRes(isSingle ? filtered[0] || null : filtered);
      }
      if (method === 'POST') {
        if (opts.failOrderInsert) {
          return jsonRes({ message: 'Simulated DB insert error' }, 500);
        }
        const rows = Array.isArray(body) ? body : [body];
        db.orders.push(...rows);
        return jsonRes(isSingle ? rows[0] : rows, 201);
      }
      if (method === 'PATCH') {
        const idParam = url.searchParams.get('id')?.replace(/^eq\./, '');
        const idx = db.orders.findIndex((o) => o.id === idParam);
        if (idx < 0) return jsonRes({ message: 'Not found' }, 406);
        db.orders[idx] = { ...db.orders[idx], ...body };
        return jsonRes(isSingle ? db.orders[idx] : [db.orders[idx]]);
      }
    }

    if (table === 'feedback') {
      if (method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: { 'content-range': `0-0/${opts.recentFeedbackCount ?? 0}` },
        });
      }
      if (method === 'POST') {
        db.feedback.push(body);
        return jsonRes(body, 201);
      }
    }

    if (table === 'analytics_events' || table === 'admin_activity_log') {
      return jsonRes(body || {}, 201);
    }

    return jsonRes([]);
  };

  return {
    db,
    calls,
    restore() {
      globalThis.fetch = origFetch;
    },
  };
}

test('Bug 1a: evaluateZoneRules denies delivery when delivery_enabled is false even with gps_denied', () => {
  const res = evaluateZoneRules({
    orderMode: '5km Delivery',
    viaTableQr: false,
    gpsLat: null,
    gpsLng: null,
    settings: {
      shop_lat: 16.753488,
      shop_lng: 78.022172,
      cod_radius_km: 5,
      prepay_radius_km: 15,
      delivery_enabled: false,
    },
  });
  assert.equal(res.deliveryAllowed, false);
});

test('Bug 1b: 5km Delivery with gps_denied (null coords) must be rejected (cannot bypass 15 km geofence)', async () => {
  const mock = installSupabaseFetchMock();
  try {
    const req = {
      method: 'POST',
      headers: {
        cookie: makeCookieHeader({
          sub: 'cust-1',
          name: 'Test Customer',
          email: 'cust@gmail.com',
          isOwner: false,
        }),
      },
      body: {
        orderMode: '5km Delivery',
        customerName: 'Test Customer',
        customerPhone: '9876543210',
        deliveryAddress: 'Some far address outside Mahbubnagar city',
        paymentMethod: 'UPI_UTR',
        upiUtr: '435612980012',
        gpsLat: null,
        gpsLng: null,
        items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
      },
    };
    const res = makeMockRes();
    await ordersMod.default(req, res);
    assert.equal(res.statusCode, 400);
  } finally {
    mock.restore();
  }
});

test('Bug 2: Forged viaTableQr=true without server signature sets tableSignatureValid=false (claim only)', () => {
  const res = evaluateZoneRules({
    orderMode: 'Dine-In',
    viaTableQr: true,
    tableVerified: false,
    gpsLat: null,
    gpsLng: null,
    settings: {
      shop_lat: 16.753488,
      shop_lng: 78.022172,
      cod_radius_km: 5,
      prepay_radius_km: 15,
    },
  });
  assert.equal(res.tableSignatureValid, false);
  assert.match(res.label, /Claim/i);
});

test('Bug 3: ₹15 menu item is priced at ₹15 (not ₹20 floor) and tampered variants are rejected', () => {
  const liveMap = new Map([
    [
      'samosa-bite',
      {
        id: 'samosa-bite',
        name: 'Crispy Samosa',
        price: 15,
        veg: true,
        in_stock: true,
        is_hidden: false,
        is_deleted: false,
        sizes: [{ id: 'std', label: 'Regular', price: 15 }],
        variants: ['Eggless', 'Classic'],
      },
    ],
  ]);

  const validOut = resolveServerCartItems(
    [{ id: 'samosa-bite', qty: 2, selectedSize: 'Regular', selectedVariant: 'Eggless' }],
    liveMap
  );
  assert.equal(validOut.error, undefined);
  assert.equal(validOut.subtotal, 30);
  assert.equal(validOut.verifiedItems[0].unitPrice, 15);

  const badOut = resolveServerCartItems(
    [{ id: 'samosa-bite', qty: 2, selectedSize: 'Regular', selectedVariant: 'FREE_ITEM_HACK' }],
    liveMap
  );
  assert.ok(badOut.error);
});

test('Bug 4: Partial update_settings rejects codRadiusKm > existing prepayRadiusKm', async () => {
  const mock = installSupabaseFetchMock({
    settings: { cod_radius_km: 5, prepay_radius_km: 15 },
  });
  try {
    const req = {
      method: 'POST',
      headers: {
        cookie: makeCookieHeader({
          sub: 'owner-1',
          name: 'Owner',
          email: 'owner@indianbakery.in',
          isOwner: true,
        }),
      },
      body: {
        action: 'update_settings',
        codRadiusKm: 22,
      },
    };
    const res = makeMockRes();
    await adminMod.default(req, res);
    assert.equal(res.statusCode, 400);
  } finally {
    mock.restore();
  }
});

test('Bug 5: Failed order insert must NOT increment customers orders_count or total_spent', async () => {
  const mock = installSupabaseFetchMock({
    failOrderInsert: true,
    customers: [
      {
        sub: 'cust-3',
        email: 'cust3@gmail.com',
        name: 'Cust 3',
        orders_count: 1,
        total_spent: 100,
      },
    ],
  });
  try {
    const req = {
      method: 'POST',
      headers: {
        'idempotency-key': 'idem-bug5-fail-001',
        cookie: makeCookieHeader({
          sub: 'cust-3',
          name: 'Cust 3',
          email: 'cust3@gmail.com',
          isOwner: false,
        }),
      },
      body: {
        orderMode: 'Counter Pickup',
        customerName: 'Cust 3',
        customerPhone: '9876543210',
        paymentMethod: 'COD',
        gpsLat: 16.7535,
        gpsLng: 78.0222,
        items: [{ id: 'chicken-tikka-roll', qty: 2, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
      },
    };
    const res = makeMockRes();
    await ordersMod.default(req, res);
    assert.equal(res.statusCode, 500);
    assert.equal(mock.db.customers[0].orders_count, 1);
    assert.equal(mock.db.customers[0].total_spent, 100);
  } finally {
    mock.restore();
  }
});

test('Bug 6a: Empty orderId rejected with 400 in update_order', async () => {
  const mock = installSupabaseFetchMock();
  try {
    const adminReq = {
      method: 'POST',
      headers: {
        cookie: makeCookieHeader({
          sub: 'owner-1',
          name: 'Owner',
          email: 'owner@indianbakery.in',
          isOwner: true,
        }),
      },
      body: {
        action: 'update_order',
        orderId: '   ',
        orderStatus: 'completed',
      },
    };
    const adminRes = makeMockRes();
    await adminMod.default(adminReq, adminRes);
    assert.equal(adminRes.statusCode, 400);
  } finally {
    mock.restore();
  }
});

test('Bug 6b: Unauthenticated or blocked feedback is rejected (401/403)', async () => {
  const mock = installSupabaseFetchMock();
  try {
    const fbReq = {
      method: 'POST',
      headers: {},
      body: { rating: 1, message: 'Anonymous spam flood message', category: 'General' },
    };
    const fbRes = makeMockRes();
    await feedbackMod.default(fbReq, fbRes);
    assert.equal(fbRes.statusCode, 401);
  } finally {
    mock.restore();
  }
});

test('Hardening 7: Admin sign_table_qr generates valid HMAC signature unlocking COD table_qr checkout', async () => {
  const mock = installSupabaseFetchMock();
  try {
    const adminReq = {
      method: 'POST',
      headers: {
        cookie: makeCookieHeader({
          sub: 'owner-1',
          name: 'Owner',
          email: 'owner@indianbakery.in',
          isOwner: true,
        }),
      },
      body: {
        action: 'sign_table_qr',
        tableCode: '4',
      },
    };
    const adminRes = makeMockRes();
    await adminMod.default(adminReq, adminRes);
    assert.equal(adminRes.statusCode, 200);
    assert.ok(adminRes.body.sig);
    assert.equal(adminRes.body.url, `/?table=4&sig=${encodeURIComponent(adminRes.body.sig)}`);

    const orderReq = {
      method: 'POST',
      headers: {
        'idempotency-key': 'idem-hardening7-qr-001',
        cookie: makeCookieHeader({
          sub: 'cust-qr',
          name: 'Table Guest',
          email: 'guest@gmail.com',
          isOwner: false,
        }),
      },
      body: {
        orderMode: 'Dine-In',
        tableNumber: 'Table 4',
        viaTableQr: true,
        tableSig: adminRes.body.sig,
        customerName: 'Table Guest',
        customerPhone: '9876543210',
        paymentMethod: 'COD',
        gpsLat: null,
        gpsLng: null,
        items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
      },
    };
    const orderRes = makeMockRes();
    await ordersMod.default(orderReq, orderRes);
    assert.equal(orderRes.statusCode, 201);
    assert.equal(orderRes.body.order.location_zone, 'table_qr');
  } finally {
    mock.restore();
  }
});

test('Hardening 8: Empty/boolean GPS values coerce to null (never 0,0) and deny delivery', async () => {
  const mock = installSupabaseFetchMock();
  try {
    const req = {
      method: 'POST',
      headers: {
        'idempotency-key': 'idem-hardening8-gps-001',
        cookie: makeCookieHeader({
          sub: 'cust-4',
          name: 'Blank GPS',
          email: 'blank@gmail.com',
          isOwner: false,
        }),
      },
      body: {
        orderMode: '5km Delivery',
        customerName: 'Blank GPS',
        customerPhone: '9876543210',
        deliveryAddress: 'Station Road, Mahbubnagar',
        paymentMethod: 'UPI_UTR',
        upiUtr: '998877665544',
        gpsLat: '',
        gpsLng: false,
        items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
      },
    };
    const res = makeMockRes();
    await ordersMod.default(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /share your GPS location/i);
  } finally {
    mock.restore();
  }
});

test('Hardening 9: Feedback hourly rate-limit returns 429 after 5 submissions', async () => {
  const mock = installSupabaseFetchMock({ recentFeedbackCount: 5 });
  try {
    const req = {
      method: 'POST',
      headers: {
        cookie: makeCookieHeader({
          sub: 'cust-spam',
          name: 'Spammer',
          email: 'spam@gmail.com',
          isOwner: false,
        }),
      },
      body: { rating: 2, message: 'Repeated feedback flood attempt', category: 'General' },
    };
    const res = makeMockRes();
    await feedbackMod.default(req, res);
    assert.equal(res.statusCode, 429);
  } finally {
    mock.restore();
  }
});

test('Hardening 10: Cancelling an order recalculates customer orders_count and total_spent', async () => {
  const mock = installSupabaseFetchMock({
    customers: [
      {
        sub: 'cust-calc',
        email: 'calc@gmail.com',
        name: 'Calc User',
        orders_count: 2,
        total_spent: 160,
      },
    ],
    orders: [
      { id: 'ORD-KEEP', customer_sub: 'cust-calc', subtotal: 40, order_status: 'completed' },
      { id: 'ORD-DROP', customer_sub: 'cust-calc', subtotal: 120, order_status: 'new' },
    ],
  });
  try {
    const req = {
      method: 'POST',
      headers: {
        cookie: makeCookieHeader({
          sub: 'owner-1',
          name: 'Owner',
          email: 'owner@indianbakery.in',
          isOwner: true,
        }),
      },
      body: {
        action: 'update_order',
        orderId: 'ORD-DROP',
        orderStatus: 'cancelled',
        rejectReason: 'Customer called to cancel',
      },
    };
    const res = makeMockRes();
    await adminMod.default(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(mock.db.customers[0].orders_count, 1);
    assert.equal(mock.db.customers[0].total_spent, 40);
  } finally {
    mock.restore();
  }
});
