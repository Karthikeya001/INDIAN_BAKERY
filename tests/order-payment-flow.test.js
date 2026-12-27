import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SESSION_SECRET = 'test-session-secret-32-chars-minimum-key';
process.env.OWNER_EMAIL = 'owner@indianbakery.in';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.SUPABASE_URL = 'http://supabase.test.local';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const { signSession, SESSION_COOKIE_NAME } = await import('../api/_session.js');
const { getLiveMenuMap, resolveServerCartItems } = await import('../api/_menuCatalog.js');
const ordersMod = await import('../api/orders.js');
const adminMod = await import('../api/admin.js');
const storeMod = await import('../api/store.js');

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

function installStatefulSupabaseMock(opts = {}) {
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
    analytics_events: [...(opts.analytics_events || [])],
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
      {
        id: 'rocher-crunch-cake',
        name: 'Rocher Wafer Crunch Cake',
        category: 'Celebration Cakes',
        group_name: 'Celebration Cakes',
        price: 600,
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

  let rpcLockHeld = false;
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const isRpc = parts.includes('rpc');
    const resource = parts[parts.length - 1];
    const method = (init.method || 'GET').toUpperCase();
    const reqHeaders = new Headers(init.headers || {});
    const accept = reqHeaders.get('accept') || '';
    const isSingle = accept.includes('application/vnd.pgrst.object+json');
    const body = init.body ? JSON.parse(init.body) : null;

    const jsonRes = (data, status = 200, extraHeaders = {}) =>
      new Response(data === null ? 'null' : JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', ...extraHeaders },
      });

    if (isRpc && resource === 'create_order_atomic') {
      // Simulate PostgreSQL advisory lock serialization across concurrent async requests
      while (rpcLockHeld) {
        await new Promise((r) => setTimeout(r, 2));
      }
      rpcLockHeld = true;
      try {
        // Idempotency match
        if (body.p_idempotency_key) {
          const existing = db.orders.find(
            (o) =>
              o.customer_sub === body.p_customer_sub &&
              o.idempotency_key === body.p_idempotency_key
          );
          if (existing) {
            return jsonRes({ status: 'deduplicated', order: existing });
          }
        }
        // Atomic 30-min order cap (5 per 30 mins)
        const sinceMs = Date.now() - 30 * 60 * 1000;
        const recent = db.orders.filter(
          (o) =>
            o.customer_sub === body.p_customer_sub &&
            new Date(o.created_at || Date.now()).getTime() >= sinceMs
        ).length;
        if (recent >= 5) {
          return jsonRes({ status: 'rate_limited' });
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
          utr_submit_count: 0,
          payment_status: body.p_payment_status,
          order_status: 'new',
          idempotency_key: body.p_idempotency_key || '',
          gps_lat: body.p_gps_lat ?? null,
          gps_lng: body.p_gps_lng ?? null,
          distance_km: body.p_distance_km ?? null,
          location_zone: body.p_location_zone,
          pickup_date: body.p_pickup_date || '',
          pickup_slot: body.p_pickup_slot || '',
          is_eggless_order: Boolean(body.p_is_eggless_order),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        db.orders.push(newOrder);
        return jsonRes({ status: 'created', order: newOrder });
      } finally {
        rpcLockHeld = false;
      }
    }

    if (isRpc && resource === 'verify_upi_payment_atomic') {
      const order = db.orders.find((o) => o.id === body.p_order_id);
      if (!order) return jsonRes({ status: 'error', code: 404, error: 'Order not found.' });
      if (['paid', 'refund_due', 'refunded'].includes(order.payment_status)) {
        return jsonRes({ status: 'conflict', code: 409, error: 'Already verified.' });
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
      order.payment_status = 'paid';
      order.order_status = order.order_status === 'new' ? 'accepted' : order.order_status;
      order.verified_amount = body.p_entered_amount;
      order.verified_utr = entUtr;
      return jsonRes({ status: 'ok', order, soldOutRefundDue: false });
    }

    if (isRpc && resource === 'track_analytics_event_atomic') {
      const sinceMs = Date.now() - 60 * 1000;
      const bucketCount = db.analytics_events.filter(
        (e) =>
          e.bucket_key === body.p_bucket_key &&
          new Date(e.created_at || Date.now()).getTime() >= sinceMs
      ).length;
      if (bucketCount >= (body.p_limit || 30)) {
        return jsonRes({ allowed: false });
      }
      db.analytics_events.push({
        event_type: body.p_event_type,
        product_id: body.p_product_id,
        table_code: body.p_table_code,
        customer_sub: body.p_customer_sub,
        bucket_key: body.p_bucket_key,
        created_at: new Date().toISOString(),
      });
      return jsonRes({ allowed: true });
    }

    if (resource === 'bakery_settings') {
      if (method === 'GET') return jsonRes(isSingle ? db.settings : [db.settings]);
      if (method === 'PATCH') {
        Object.assign(db.settings, body);
        return jsonRes(isSingle ? db.settings : [db.settings]);
      }
    }

    if (resource === 'menu_items') return jsonRes(db.menu_items);
    if (resource === 'offers') return jsonRes([]);

    if (resource === 'customers') {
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

    if (resource === 'orders') {
      if (method === 'HEAD') {
        const subParam = url.searchParams.get('customer_sub')?.replace(/^eq\./, '');
        const cnt = db.orders.filter((o) => !subParam || o.customer_sub === subParam).length;
        return new Response(null, { status: 200, headers: { 'content-range': `0-0/${cnt}` } });
      }
      if (method === 'GET') {
        const idParam = url.searchParams.get('id')?.replace(/^eq\./, '');
        const subParam = url.searchParams.get('customer_sub')?.replace(/^eq\./, '');
        const idemParam = url.searchParams.get('idempotency_key')?.replace(/^eq\./, '');
        let filtered = db.orders;
        if (idParam) filtered = filtered.filter((o) => o.id === idParam);
        if (subParam) filtered = filtered.filter((o) => o.customer_sub === subParam);
        if (idemParam) filtered = filtered.filter((o) => o.idempotency_key === idemParam);
        return jsonRes(isSingle ? filtered[0] || null : filtered);
      }
      if (method === 'POST') {
        const rows = Array.isArray(body) ? body : [body];
        // Yield slightly so race conditions on non-atomic count+insert fail clearly if unguarded
        await new Promise((r) => setTimeout(r, 10));
        for (const r of rows) {
          const dupIdem =
            r.idempotency_key &&
            db.orders.find(
              (o) => o.customer_sub === r.customer_sub && o.idempotency_key === r.idempotency_key
            );
          if (dupIdem) return jsonRes({ code: '23505', message: 'duplicate key' }, 409);
          db.orders.push({ created_at: new Date().toISOString(), ...r });
        }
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

    if (resource === 'analytics_events') {
      if (method === 'POST') {
        db.analytics_events.push({ ...(body || {}), created_at: new Date().toISOString() });
        return jsonRes(body || {}, 201);
      }
    }

    if (resource === 'admin_activity_log') return jsonRes(body || {}, 201);
    return jsonRes([]);
  };

  return {
    db,
    restore() {
      globalThis.fetch = origFetch;
    },
  };
}

test('Rule 1: Custom Cake order is created on server BEFORE UPI payment and returns server paymentQr advance', async () => {
  const mock = installStatefulSupabaseMock();
  const futureIstDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() + 2 * 86400000)
  );
  try {
    const req = {
      method: 'POST',
      headers: {
        'idempotency-key': 'idem-cake-before-pay-001',
        cookie: makeCookieHeader({ sub: 'u1', name: 'Customer', email: 'c@gmail.com', isOwner: false }),
      },
      body: {
        orderMode: 'Custom Cake',
        customerName: 'Customer One',
        customerPhone: '9876543210',
        pickupDate: futureIstDate,
        pickupSlot: 'Evening (5 PM – 8 PM)',
        paymentMethod: 'UPI_UTR',
        gpsLat: 16.7535,
        gpsLng: 78.0222,
        customCake: { occasion: 'Birthday', weightId: 'one', dietary: '100% Eggless', flavour: 'Red Velvet' },
      },
    };
    const res = makeMockRes();
    await ordersMod.default(req, res);

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.order.payment_status, 'awaiting_upi_payment');
    assert.equal(res.body.order.subtotal, 700);
    assert.equal(res.body.order.advance_due, 350);
    assert.equal(res.body.paymentQr?.amount, 350);
    assert.match(res.body.paymentQr?.upiUri || '', /am=350/);

    // Step 2: attach customer UTR to the existing server order
    const utrRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'PATCH',
        headers: { cookie: req.headers.cookie },
        body: { action: 'submit_utr', orderId: res.body.order.id, upiUtr: '435612980099' },
      },
      utrRes
    );
    assert.equal(utrRes.statusCode, 200);
    assert.equal(utrRes.body.order.payment_status, 'pending_upi_verification');
    assert.equal(utrRes.body.order.upi_utr, '435612980099');
  } finally {
    mock.restore();
  }
});

test('Rule 2a: Counter Pickup succeeds at counter (with GPS at shop) without UPI prepay and rejects remote unverified request', async () => {
  const mock = installStatefulSupabaseMock();
  try {
    const remoteReq = {
      method: 'POST',
      headers: {
        'idempotency-key': 'idem-pickup-remote-block',
        cookie: makeCookieHeader({ sub: 'u2', name: 'Remote User', email: 'r@gmail.com', isOwner: false }),
      },
      body: {
        orderMode: 'Counter Pickup',
        customerName: 'Remote User',
        customerPhone: '9876543210',
        paymentMethod: 'COD',
        gpsLat: null,
        gpsLng: null,
        items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
      },
    };
    const remoteRes = makeMockRes();
    await ordersMod.default(remoteReq, remoteRes);
    assert.equal(remoteRes.statusCode, 403);

    const req = {
      method: 'POST',
      headers: {
        'idempotency-key': 'idem-pickup-counter-001',
        cookie: makeCookieHeader({ sub: 'u2', name: 'Pickup User', email: 'p@gmail.com', isOwner: false }),
      },
      body: {
        orderMode: 'Counter Pickup',
        customerName: 'Pickup User',
        customerPhone: '9876543210',
        paymentMethod: 'COD',
        gpsLat: 16.7535,
        gpsLng: 78.0222,
        items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
      },
    };
    const res = makeMockRes();
    await ordersMod.default(req, res);
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.order.payment_method, 'COD');
  } finally {
    mock.restore();
  }
});

test('Rule 2b: 5km Delivery rejects COD even within 1 km of shop (advance required)', async () => {
  const mock = installStatefulSupabaseMock();
  try {
    const req = {
      method: 'POST',
      headers: {
        'idempotency-key': 'idem-delivery-cod-block-001',
        cookie: makeCookieHeader({ sub: 'u3', name: 'Local Buyer', email: 'l@gmail.com', isOwner: false }),
      },
      body: {
        orderMode: '5km Delivery',
        customerName: 'Local Buyer',
        customerPhone: '9876543210',
        deliveryAddress: 'Near Clock Tower, Mahbubnagar',
        paymentMethod: 'COD',
        gpsLat: 16.7535,
        gpsLng: 78.0222,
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

test('Rule 3: Staff cannot mark UPI order paid blindly or with mismatched bank-app amount/UTR', async () => {
  const mock = installStatefulSupabaseMock({
    orders: [
      {
        id: 'IB-261224-ABCDEF1234',
        customer_sub: 'u4',
        customer_name: 'Riya',
        subtotal: 450,
        advance_due: 450,
        payment_method: 'UPI_UTR',
        upi_utr: '435612980012',
        payment_status: 'pending_upi_verification',
        order_status: 'new',
      },
    ],
  });
  try {
    const ownerCookie = makeCookieHeader({ sub: 'owner-1', name: 'Owner', email: 'owner@indianbakery.in', isOwner: true });

    // Direct blind paid update must be blocked
    const blindRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-261224-ABCDEF1234', paymentStatus: 'paid' },
      },
      blindRes
    );
    assert.equal(blindRes.statusCode, 403);

    // Mismatched amount must fail and leave payment unverified
    const badAmtRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: {
          action: 'verify_upi_payment',
          orderId: 'IB-261224-ABCDEF1234',
          enteredAmount: 45,
          enteredUtr: '435612980012',
        },
      },
      badAmtRes
    );
    assert.equal(badAmtRes.statusCode, 400);
    assert.equal(mock.db.orders[0].payment_status, 'pending_upi_verification');

    // Exact match marks paid
    const okRes = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: {
          action: 'verify_upi_payment',
          orderId: 'IB-261224-ABCDEF1234',
          enteredAmount: 450,
          enteredUtr: '435612980012',
        },
      },
      okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(mock.db.orders[0].payment_status, 'paid');
  } finally {
    mock.restore();
  }
});

test('Rule 4: Listed sizes have fixed server prices (slice stays ₹120 when cake base drops) and invalid sizes/variants return error', async () => {
  const mock = installStatefulSupabaseMock({
    menu_items: [
      {
        id: 'rocher-crunch-cake',
        name: 'Rocher Wafer Crunch Cake',
        category: 'Celebration Cakes',
        group_name: 'Celebration Cakes',
        price: 400, // Lowered base price that previously made 400 - 480 = ₹10/₹20 floor!
        veg: true,
        eggless_option: true,
        bestseller: true,
        in_stock: true,
        is_featured: true,
        is_hidden: false,
        is_deleted: false,
      },
    ],
  });
  try {
    // Keep only the 400 override row for rocher-crunch-cake
    mock.db.menu_items = mock.db.menu_items.filter(
      (m) => m.id !== 'rocher-crunch-cake' || m.price === 400
    );
    const liveMap = await getLiveMenuMap({ from: () => ({ select: async () => ({ data: mock.db.menu_items, error: null }) }) });

    const sliceResolved = resolveServerCartItems(
      [{ id: 'rocher-crunch-cake', qty: 1, selectedSize: 'Single Slice', selectedVariant: 'Eggless' }],
      liveMap
    );
    assert.equal(sliceResolved.error, undefined);
    assert.equal(sliceResolved.verifiedItems[0].unitPrice, 120);

    const badSize = resolveServerCartItems(
      [{ id: 'rocher-crunch-cake', qty: 1, selectedSize: 'Secret 10Kg', selectedVariant: 'Eggless' }],
      liveMap
    );
    assert.ok(badSize.error);

    const badVariant = resolveServerCartItems(
      [{ id: 'rocher-crunch-cake', qty: 1, selectedSize: '½ Kg', selectedVariant: 'Tampered Variant' }],
      liveMap
    );
    assert.ok(badVariant.error);
  } finally {
    mock.restore();
  }
});

test('Rule 5: reconcileSavedCart refreshes stale localStorage cart prices from server catalog', async () => {
  const { reconcileSavedCart } = await import('../src/utils/cartSync.js');
  const staleCart = [
    {
      cartKey: 'rocher-crunch-cake-Single Slice-Eggless',
      id: 'rocher-crunch-cake',
      name: 'Old Name',
      qty: 2,
      unitPrice: 20,
      price: 20,
      selectedSize: 'Single Slice',
      selectedVariant: 'Eggless',
    },
    {
      cartKey: 'deleted-item-std-Classic',
      id: 'deleted-item',
      name: 'Removed Dish',
      qty: 1,
      unitPrice: 50,
      price: 50,
      selectedSize: 'Regular',
      selectedVariant: 'Classic',
    },
  ];
  const liveProducts = [
    {
      id: 'rocher-crunch-cake',
      name: 'Rocher Wafer Crunch Cake',
      price: 600,
      veg: true,
      inStock: true,
      sceneImage: '/assets/scenes/rocher-crunch-cake.webp',
      sizes: [
        { id: 'half-kg', label: '½ Kg', price: 600 },
        { id: 'slice', label: 'Single Slice', price: 120 },
      ],
      variants: ['Eggless', 'Classic'],
    },
  ];
  const { nextCart, changed } = reconcileSavedCart(staleCart, liveProducts, {});
  assert.equal(changed, true);
  assert.equal(nextCart.length, 1);
  assert.equal(nextCart[0].unitPrice, 120);
  assert.equal(nextCart[0].name, 'Rocher Wafer Crunch Cake');
});

test('Rule 6: Custom Cake allows valid future IST date/weight/slot (201) and rejects past date, invalid weight, and invalid slot', async () => {
  const mock = installStatefulSupabaseMock();
  const futureIstDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() + 2 * 86400000)
  );
  const pastIstDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() - 2 * 86400000)
  );
  try {
    const cookie = makeCookieHeader({ sub: 'u6', name: 'Cake Buyer', email: 'cake@gmail.com', isOwner: false });

    const validRes = makeMockRes();
    await ordersMod.default(
      {
        method: 'POST',
        headers: { cookie, 'idempotency-key': 'idem-cake-valid-001' },
        body: {
          orderMode: 'Custom Cake',
          customerName: 'Cake Buyer',
          customerPhone: '9876543210',
          gpsLat: 16.7535,
          gpsLng: 78.0222,
          pickupDate: futureIstDate,
          pickupSlot: 'Evening (5 PM – 8 PM)',
          paymentMethod: 'UPI_UTR',
          customCake: { occasion: 'Birthday', weightId: 'one', dietary: '100% Eggless', flavour: 'Red Velvet' },
        },
      },
      validRes
    );
    assert.equal(validRes.statusCode, 201);

    for (const [label, patch] of [
      ['past date', { pickupDate: pastIstDate }],
      ['invalid date', { pickupDate: '2026-02-30' }],
      ['invalid weight', { customCake: { occasion: 'Birthday', weightId: 'giant-50kg', dietary: '100% Eggless', flavour: 'Vanilla' } }],
      ['invalid slot', { pickupSlot: '3:00 AM Midnight' }],
    ]) {
      const res = makeMockRes();
      await ordersMod.default(
        {
          method: 'POST',
          headers: { cookie, 'idempotency-key': `idem-cake-${label.replace(/\s+/g, '-')}` },
          body: {
            orderMode: 'Custom Cake',
            customerName: 'Cake Buyer',
            customerPhone: '9876543210',
            gpsLat: 16.7535,
            gpsLng: 78.0222,
            pickupDate: futureIstDate,
            pickupSlot: 'Evening (5 PM – 8 PM)',
            paymentMethod: 'UPI_UTR',
            customCake: { occasion: 'Birthday', weightId: 'one', dietary: '100% Eggless', flavour: 'Red Velvet' },
            ...patch,
          },
        },
        res
      );
      assert.equal(res.statusCode, 400, `Expected 400 for ${label}`);
      assert.doesNotMatch(res.body?.error || '', /UTR/i);
    }
  } finally {
    mock.restore();
  }
});

test('Rule 7: Idempotency key deduplicates retried POST /api/orders into a single order', async () => {
  const mock = installStatefulSupabaseMock();
  try {
    const cookie = makeCookieHeader({ sub: 'u7', name: 'Retry User', email: 'r@gmail.com', isOwner: false });
    const reqPayload = {
      orderMode: 'Counter Pickup',
      customerName: 'Retry User',
      customerPhone: '9876543210',
      gpsLat: 16.7535,
      gpsLng: 78.0222,
      paymentMethod: 'COD',
      items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
    };

    const res1 = makeMockRes();
    const res2 = makeMockRes();
    await ordersMod.default(
      { method: 'POST', headers: { cookie, 'idempotency-key': 'idem-retry-key-123456' }, body: reqPayload },
      res1
    );
    await ordersMod.default(
      { method: 'POST', headers: { cookie, 'idempotency-key': 'idem-retry-key-123456' }, body: reqPayload },
      res2
    );

    assert.equal(res1.statusCode, 201);
    assert.equal(res2.body.order.id, res1.body.order.id);
    assert.equal(mock.db.orders.length, 1);
  } finally {
    mock.restore();
  }
});

test('Rule 8a: Parallel POST /api/orders cannot bypass the 5-order rate limit', async () => {
  const existingFour = Array.from({ length: 4 }, (_, i) => ({
    id: `IB-261224-EXIST0000${i}`,
    customer_sub: 'u8',
    order_status: 'new',
    created_at: new Date().toISOString(),
  }));
  const mock = installStatefulSupabaseMock({ orders: existingFour });
  try {
    const cookie = makeCookieHeader({ sub: 'u8', name: 'Burst User', email: 'b@gmail.com', isOwner: false });
    const makeReq = (k) => ({
      method: 'POST',
      headers: { cookie, 'idempotency-key': `idem-burst-${k}-abcdef` },
      body: {
        orderMode: 'Counter Pickup',
        customerName: 'Burst User',
        customerPhone: '9876543210',
        gpsLat: 16.7535,
        gpsLng: 78.0222,
        paymentMethod: 'COD',
        items: [{ id: 'chicken-tikka-roll', qty: 1, selectedSize: 'Classic Roll', selectedVariant: 'Chicken' }],
      },
    });
    const r1 = makeMockRes();
    const r2 = makeMockRes();
    await Promise.all([ordersMod.default(makeReq('a'), r1), ordersMod.default(makeReq('b'), r2)]);

    const codes = [r1.statusCode, r2.statusCode].sort();
    assert.deepEqual(codes, [201, 429]);
  } finally {
    mock.restore();
  }
});

test('Rule 8b: POST /api/store rate-limits analytics spam', async () => {
  const mock = installStatefulSupabaseMock();
  try {
    let hit429 = false;
    for (let i = 0; i < 35; i++) {
      const res = makeMockRes();
      await storeMod.default(
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '203.0.113.9' },
          body: { eventType: 'dish_view', productId: 'chicken-tikka-roll' },
        },
        res
      );
      if (res.statusCode === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);
  } finally {
    mock.restore();
  }
});

test('Rule 9: Order IDs are dated in IST and have >= 8 random hex chars (high entropy)', async () => {
  const { makeOrderId } = ordersMod;
  assert.equal(typeof makeOrderId, 'function');
  // 2026-12-24 20:00:00Z is 2026-12-25 01:30:00 IST!
  const id = makeOrderId(new Date('2026-12-24T20:00:00Z'));
  assert.match(id, /^IB-261225-[A-F0-9]{8,}$/);
});

test('Rule 10: WhatsApp text omits PREPAID/Verified until paid, and Copy text is clearly marked non-order draft', async () => {
  const { buildWhatsAppOrderMessage, buildDraftCopyMessage } = await import('../src/utils/orderMessages.js');
  const unverifiedMsg = buildWhatsAppOrderMessage({
    order: {
      id: 'IB-261224-ABCD1234EF',
      order_mode: '5km Delivery',
      payment_method: 'UPI_UTR',
      payment_status: 'pending_upi_verification',
      upi_utr: '435612980012',
      subtotal: 310,
      advance_due: 310,
      delivery_address: 'Padmavathi Colony',
    },
    cart: [{ name: 'Pizza', qty: 1, selectedSize: '8"', selectedVariant: 'Veg Special', unitPrice: 310 }],
    customerName: 'Asha',
    customerPhone: '9876543210',
  });
  assert.doesNotMatch(unverifiedMsg, /PREPAID/i);
  assert.doesNotMatch(unverifiedMsg, /\bVerified\b/i);
  assert.match(unverifiedMsg, /UNVERIFIED/i);

  const paidMsg = buildWhatsAppOrderMessage({
    order: {
      id: 'IB-261224-ABCD1234EF',
      order_mode: '5km Delivery',
      payment_method: 'UPI_UTR',
      payment_status: 'paid',
      upi_utr: '435612980012',
      subtotal: 310,
      advance_due: 310,
      delivery_address: 'Padmavathi Colony',
    },
    cart: [{ name: 'Pizza', qty: 1, selectedSize: '8"', selectedVariant: 'Veg Special', unitPrice: 310 }],
    customerName: 'Asha',
    customerPhone: '9876543210',
  });
  assert.match(paidMsg, /PREPAID|Paid/i);

  const copyText = buildDraftCopyMessage({
    cart: [{ name: 'Pizza', qty: 1, selectedSize: '8"', selectedVariant: 'Veg Special', unitPrice: 310 }],
    subtotal: 310,
    orderMode: 'Counter Pickup',
  });
  assert.match(copyText, /NOT A.*ORDER|DRAFT/i);
  assert.doesNotMatch(copyText, /PREPAID|Verified/i);
});

test('Rule 11: Unpaid UPI order cannot move to preparing/ready/completed, and new COD requires counter confirm first', async () => {
  const mock = installStatefulSupabaseMock({
    orders: [
      {
        id: 'IB-UNPAID-UPI',
        customer_sub: 'u11',
        order_mode: '5km Delivery',
        payment_method: 'UPI_UTR',
        payment_status: 'pending_upi_verification',
        order_status: 'new',
      },
      {
        id: 'IB-UNCONFIRMED-COD',
        customer_sub: 'u11',
        order_mode: 'Dine-In',
        payment_method: 'COD',
        payment_status: 'unpaid_cod',
        order_status: 'new',
      },
    ],
  });
  try {
    const ownerCookie = makeCookieHeader({ sub: 'owner-1', name: 'Owner', email: 'owner@indianbakery.in', isOwner: true });

    const cookUnpaidUpi = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-UNPAID-UPI', orderStatus: 'preparing' },
      },
      cookUnpaidUpi
    );
    assert.equal(cookUnpaidUpi.statusCode, 400);

    const cookUnconfirmedCod = makeMockRes();
    await adminMod.default(
      {
        method: 'POST',
        headers: { cookie: ownerCookie },
        body: { action: 'update_order', orderId: 'IB-UNCONFIRMED-COD', orderStatus: 'preparing' },
      },
      cookUnconfirmedCod
    );
    assert.equal(cookUnconfirmedCod.statusCode, 400);
  } finally {
    mock.restore();
  }
});
