import crypto from 'node:crypto';
import {
  CUSTOM_CAKE_SLOTS,
  CUSTOM_CAKE_WEIGHTS,
  MAX_ORDER_SUBTOTAL,
  MAX_TOTAL_QUANTITY,
  getLiveMenuMap,
  resolveServerCartItems,
} from './_menuCatalog.js';
import { buildServerUpiQr, normalizeUtr } from './_payments.js';
import { sendPushNotificationToApps } from './_push.js';
import { buildGoogleWalletSaveUrl, isGoogleWalletConfigured } from './_wallet.js';
import { verifyTableToken } from './_session.js';
import {
  evaluateZoneRules,
  getIstStoreStatus,
  getStoreSettingsStrict,
  getSupabase,
  requireAuthenticatedCustomer,
} from './_supabase.js';

function normalizeIndianPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  const trimmed = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(trimmed)) return null;
  return trimmed;
}

function getIstDateTimeParts(now = new Date()) {
  const dayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const timeParts = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(timeParts.find((p) => p.type === 'hour')?.value ?? 12);
  const minute = Number(timeParts.find((p) => p.type === 'minute')?.value ?? 0);
  return { dayStr, totalMins: hour * 60 + minute };
}

export function makeOrderId(now = new Date()) {
  const { dayStr } = getIstDateTimeParts(now);
  const yymmdd = dayStr.replace(/-/g, '').slice(2);
  const rand = crypto.randomBytes(5).toString('hex').toUpperCase();
  return `IB-${yymmdd}-${rand}`;
}

export function validateCustomCakeSchedule({ pickupDate, pickupSlot }, now = new Date()) {
  const dateStr = String(pickupDate || '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) {
    return { error: 'Please choose a valid pickup date (YYYY-MM-DD).' };
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return { error: 'Please choose a valid calendar date for your Custom Cake.' };
  }

  const { dayStr: todayIst, totalMins: nowIstMins } = getIstDateTimeParts(now);
  if (dateStr < todayIst) {
    return { error: 'Custom Cake pickup date cannot be in the past.' };
  }

  const maxDate = new Date(Date.parse(`${todayIst}T00:00:00Z`) + 90 * 86400000)
    .toISOString()
    .slice(0, 10);
  if (dateStr > maxDate) {
    return { error: 'Custom Cakes can be scheduled up to 90 days in advance.' };
  }

  const slotStr = String(pickupSlot || '').trim();
  const slotObj = CUSTOM_CAKE_SLOTS.find((s) => s.label === slotStr);
  if (!slotObj) {
    return { error: 'Please select a valid Custom Cake pickup time slot.' };
  }

  if (dateStr === todayIst && nowIstMins >= slotObj.cutoffMinutes) {
    return { error: `"${slotObj.label}" has already ended today. Choose a later slot or tomorrow.` };
  }

  return { pickupDate: dateStr, pickupSlot: slotObj.label };
}

function getIdempotencyKey(req, body) {
  const headerVal =
    req.headers?.['idempotency-key'] ||
    req.headers?.['Idempotency-Key'] ||
    (typeof req.headers?.get === 'function' ? req.headers.get('idempotency-key') : '');
  const raw = String(headerVal || body?.idempotencyKey || '').trim();
  if (!raw) return '';
  return /^[A-Za-z0-9_-]{12,80}$/.test(raw) ? raw : null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const sb = getSupabase();

  if (req.method === 'GET') {
    const user = await requireAuthenticatedCustomer(req, res);
    if (!user) return;
    if (!sb) return res.status(200).json({ orders: [] });

    let { data, error } = await sb
      .from('orders')
      .select(
        'id, order_mode, table_number, guest_count, dining_preference, items, subtotal, advance_due, payment_method, upi_utr, payment_status, order_status, reject_reason, distance_km, location_zone, pickup_date, pickup_slot, is_eggless_order, created_at'
      )
      .eq('customer_sub', user.sub)
      .order('created_at', { ascending: false })
      .limit(15);

    if (error) {
      ({ data, error } = await sb
        .from('orders')
        .select(
          'id, order_mode, table_number, items, subtotal, advance_due, payment_method, payment_status, order_status, distance_km, location_zone, pickup_date, pickup_slot, is_eggless_order, created_at'
        )
        .eq('customer_sub', user.sub)
        .order('created_at', { ascending: false })
        .limit(15));
    }

    if (error) {
      return res.status(500).json({ error: 'Could not load your orders.' });
    }

    // Load real verified visit count (₹200+ qualifying orders) & birthday profile + live loyalty settings
    const MIN_LOYALTY_ORDER_SUBTOTAL = 200;
    let loyalty = {
      enabled: false,
      minOrderSubtotal: MIN_LOYALTY_ORDER_SUBTOTAL,
      targetVisits: 5,
      rewardText: 'Free Pastry of your choice at the Counter',
      completedVisits: 0,
      progressInCycle: 0,
      rewardReady: false,
      walletConfigured: false,
      walletEligible: false,
      walletSaveUrl: '',
    };
    let customerProfile = { birthdayMmdd: '', birthdayOptIn: false };

    try {
      const [{ settings }, { data: custRow }, { data: completedRows }] = await Promise.all([
        getStoreSettingsStrict(sb),
        sb
          .from('customers')
          .select('birthday_mmdd, birthday_opt_in')
          .eq('sub', user.sub)
          .maybeSingle(),
        sb
          .from('orders')
          .select('id, subtotal')
          .eq('customer_sub', user.sub)
          .eq('order_status', 'completed')
          .eq('payment_status', 'paid'),
      ]);

      const qualifyingRows = Array.isArray(completedRows)
        ? completedRows.filter((r) => Number(r.subtotal || 0) >= MIN_LOYALTY_ORDER_SUBTOTAL)
        : [];
      const completedVisits = qualifyingRows.length;
      const hasQualifyingOrder =
        completedVisits >= 1 ||
        (Array.isArray(data) &&
          data.some(
            (o) =>
              o.order_status !== 'cancelled' &&
              Number(o.subtotal || 0) >= MIN_LOYALTY_ORDER_SUBTOTAL
          ));
      const targetVisits = Math.max(2, Number(settings?.loyalty_target_visits || 5));
      const progressInCycle = completedVisits === 0 ? 0 : completedVisits % targetVisits || targetVisits;
      const rewardText = settings?.loyalty_reward_text || 'Free Pastry of your choice at the Counter';
      const reqHost = req.headers?.host || 'indianbakery-eta.vercel.app';
      const reqOrigin = reqHost.includes('localhost') ? `http://${reqHost}` : `https://${reqHost}`;
      const walletConfigured = isGoogleWalletConfigured();
      const walletEligible = Boolean(settings?.loyalty_enabled) && hasQualifyingOrder;
      const walletSaveUrl =
        walletEligible && walletConfigured
          ? buildGoogleWalletSaveUrl({
              customerSub: user.sub,
              customerName: user.name,
              completedVisits,
              targetVisits,
              rewardText,
              shopName: settings?.shop_name || 'INDIAN BAKERY',
              shopLat: settings?.shop_lat,
              shopLng: settings?.shop_lng,
              origin: reqOrigin,
            })
          : '';
      loyalty = {
        enabled: Boolean(settings?.loyalty_enabled),
        minOrderSubtotal: MIN_LOYALTY_ORDER_SUBTOTAL,
        targetVisits,
        rewardText,
        completedVisits,
        progressInCycle,
        rewardReady: Boolean(settings?.loyalty_enabled) && completedVisits > 0 && completedVisits % targetVisits === 0,
        walletConfigured,
        walletEligible,
        walletSaveUrl,
      };
      if (custRow) {
        customerProfile = {
          birthdayMmdd: custRow.birthday_mmdd || '',
          birthdayOptIn: Boolean(custRow.birthday_opt_in),
        };
      }
    } catch {
      // Ignore if v11 columns aren't migrated yet
    }

    return res.status(200).json({ orders: data || [], loyalty, customerProfile });
  }

  if (req.method === 'POST' || req.method === 'PATCH') {
    const user = await requireAuthenticatedCustomer(req, res);
    if (!user) return;
    if (!sb) {
      return res.status(503).json({
        error: 'Database is not connected yet. Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.',
      });
    }

    let body = {};
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    } catch {
      return res.status(400).json({ error: 'Invalid request body' });
    }

    // Optional Birthday Reminder opt-in on the signed-in customer's profile
    if (req.method === 'PATCH' && body.action === 'save_birthday') {
      const mmdd = String(body.birthdayMmdd || '').trim();
      const optIn = Boolean(body.birthdayOptIn);
      if (optIn && !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(mmdd)) {
        return res.status(400).json({ error: 'Please choose a valid month and day for your birthday reminder.' });
      }
      const { error: bdErr } = await sb
        .from('customers')
        .upsert(
          {
            sub: user.sub,
            email: user.email,
            name: user.name || 'Customer',
            birthday_mmdd: optIn ? mmdd : '',
            birthday_opt_in: optIn,
            last_seen_at: new Date().toISOString(),
          },
          { onConflict: 'sub' }
        );
      if (bdErr) {
        return res.status(500).json({
          error: 'Could not save birthday reminder. Ensure supabase_upgrade_v11.sql has been run.',
        });
      }
      return res.status(200).json({
        ok: true,
        customerProfile: { birthdayMmdd: optIn ? mmdd : '', birthdayOptIn: optIn },
      });
    }

    // Step 2 of UPI checkout: Customer attaches bank UTR onto an existing server-created order
    if (req.method === 'PATCH' || body.action === 'submit_utr') {
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) {
        return res.status(400).json({ error: 'Missing order ID.' });
      }
      const cleanUtr = normalizeUtr(body.upiUtr);
      if (!cleanUtr) {
        return res.status(400).json({
          error: 'Please enter a valid 10–22 character UPI Transaction / UTR number.',
        });
      }

      const { data: existing, error: fetchErr } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (fetchErr) {
        return res.status(503).json({
          error: 'Database unavailable while verifying your order. Please retry shortly.',
          dbUnavailable: true,
        });
      }
      if (!existing || existing.customer_sub !== user.sub) {
        return res.status(404).json({ error: 'Order not found on your account.' });
      }
      if (existing.order_status === 'cancelled') {
        return res.status(400).json({ error: 'Cancelled orders cannot accept UTR submissions.' });
      }
      if (existing.payment_method !== 'UPI_UTR') {
        return res.status(400).json({ error: 'This counter order does not require UPI UTR.' });
      }
      if (existing.payment_status === 'paid' || existing.payment_status === 'refund_due') {
        return res.status(400).json({ error: 'This order is already verified as paid.' });
      }

      const curUtrCount = Number(existing.utr_submit_count || 0);
      if (curUtrCount >= 2) {
        return res.status(429).json({
          error: 'UTR submission limit reached (max 2 attempts per order). Please call +91 96666 69169.',
        });
      }

      const { data: dupUtr, error: dupErr } = await sb
        .from('orders')
        .select('id')
        .or(`upi_utr.eq.${cleanUtr},verified_utr.eq.${cleanUtr}`)
        .neq('id', orderId)
        .maybeSingle();

      if (dupErr) {
        return res.status(503).json({
          error: 'Database unavailable while checking UTR uniqueness.',
          dbUnavailable: true,
        });
      }

      if (dupUtr) {
        return res.status(400).json({
          error: 'This UPI UTR number has already been submitted for another order.',
        });
      }

      // Check live stock if item sold out while customer was paying
      let soldOutItems = [];
      if (existing.order_mode !== 'Custom Cake' && Array.isArray(existing.items)) {
        let liveMenu;
        try {
          liveMenu = await getLiveMenuMap(sb);
        } catch {
          return res.status(503).json({
            error: 'Live menu unavailable while attaching UTR. Please call +91 96666 69169.',
            dbUnavailable: true,
          });
        }
        for (const it of existing.items) {
          const live = liveMenu.get(it.id);
          if (!live || !live.in_stock || live.is_deleted || live.is_hidden) {
            soldOutItems.push(live?.name || it.name || it.id);
          }
        }
      }

      const patchPayload = {
        upi_utr: cleanUtr,
        utr_submit_count: curUtrCount + 1,
        payment_status: 'pending_upi_verification',
        updated_at: new Date().toISOString(),
      };
      if (soldOutItems.length > 0) {
        patchPayload.reject_reason = `Sold out during payment: ${soldOutItems.join(', ')}`.slice(0, 160);
      }

      const { data: updated, error: updErr } = await sb
        .from('orders')
        .update(patchPayload)
        .eq('id', orderId)
        .eq('customer_sub', user.sub)
        .eq('utr_submit_count', curUtrCount)
        .select()
        .single();

      if (updErr?.code === 'PGRST116') {
        return res.status(409).json({ error: 'UTR update conflict — please refresh and check.' });
      }

      if (updErr) {
        if (updErr.code === '23505') {
          return res.status(400).json({
            error: 'This UPI UTR number has already been used for another active order.',
          });
        }
        return res.status(400).json({ error: 'Could not attach UTR to this order.' });
      }

      const expectedAmt = updated.advance_due > 0 ? updated.advance_due : updated.subtotal;
      await sendPushNotificationToApps(sb, {
        appKinds: ['counter', 'owner'],
        title:
          soldOutItems.length > 0
            ? `Sold-Out Conflict · ${updated.id}`
            : `New Order UPI Check · ${updated.id}`,
        body:
          soldOutItems.length > 0
            ? `UTR ${cleanUtr} received but sold out: ${soldOutItems.join(', ')}. Verify & refund if paid.`
            : `₹${expectedAmt} (${updated.order_mode}) · ${updated.customer_name} · UTR ${cleanUtr}`,
        url: '/counter',
        tag: `order-utr-${updated.id}`,
        data: { orderId: updated.id, amount: expectedAmt, soldOutConflict: soldOutItems.length > 0 },
      });

      return res.status(200).json({
        order: updated,
        soldOutConflict: soldOutItems.length > 0,
        soldOutItems,
        warning:
          soldOutItems.length > 0
            ? `Notice: ${soldOutItems.join(', ')} went sold out while you paid. Counter staff will check your bank credit and issue a full refund or swap.`
            : '',
      });
    }

    const idempotencyKey = getIdempotencyKey(req, body);
    if (idempotencyKey === null) {
      return res.status(400).json({ error: 'Invalid Idempotency-Key format.' });
    }
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'Missing Idempotency-Key for order creation.' });
    }

    const orderMode = String(body.orderMode || '').trim();
    if (orderMode === '5km Delivery') {
      return res.status(400).json({
        error: 'Home delivery has been disabled. Ordering is available for Dine-In & At-Counter guests only.',
      });
    }
    if (!['Dine-In', 'Counter Pickup', 'Custom Cake'].includes(orderMode)) {
      return res.status(400).json({ error: 'Invalid order mode.' });
    }

    const customerName = String(body.customerName || user.name || '').trim().slice(0, 60);
    if (customerName.length < 2) {
      return res.status(400).json({ error: 'Please enter a valid customer name.' });
    }

    const customerPhone = normalizeIndianPhone(body.customerPhone);
    if (!customerPhone) {
      return res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
    }

    const tableNumber = String(body.tableNumber || '').trim().slice(0, 20);
    const rawGuests = Number(body.guestCount ?? 1);
    const guestCount =
      Number.isFinite(rawGuests) && rawGuests >= 1 ? Math.min(25, Math.round(rawGuests)) : 1;
    const rawPref = String(body.diningPreference || '').trim();
    const diningPreference =
      rawPref === 'Takeaway Parcel' || rawPref === 'Take Away'
        ? 'Takeaway Parcel'
        : orderMode === 'Counter Pickup' && rawPref !== 'Eat at Table'
          ? 'Takeaway Parcel'
          : 'Eat at Table';
    const notes = String(body.notes || '').trim().slice(0, 200);
    const viaTableQr = Boolean(body.viaTableQr && tableNumber);
    const tableSig = String(body.tableSig || '').trim().slice(0, 64);

    if (orderMode === 'Dine-In' && !tableNumber) {
      return res.status(400).json({ error: 'Please choose which Table Number your order should be served to.' });
    }

    const { settings, error: settingsErr } = await getStoreSettingsStrict(sb);
    if (settingsErr || !settings) {
      return res.status(503).json({
        error: 'Ordering is temporarily paused while the counter database reconnects. Please call +91 96666 69169.',
      });
    }
    const qrEpoch = Math.max(1, Math.round(Number(settings?.table_qr_epoch || 1)));
    const tableVerified = viaTableQr && verifyTableToken(tableNumber, tableSig, qrEpoch);
    const storeStatus = getIstStoreStatus(settings);

    if (!storeStatus.isOpen && orderMode !== 'Custom Cake') {
      return res.status(400).json({
        error: 'Store counter is currently closed (10:00 AM – 12:00 AM). You can schedule a Custom Cake at the counter.',
      });
    }

    const parseCoord = (v) => {
      if (v === null || v === undefined || typeof v === 'boolean') return null;
      if (typeof v === 'string' && v.trim() === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    const gpsLat = parseCoord(body.gpsLat);
    const gpsLng = parseCoord(body.gpsLng);

    const zoneInfo = evaluateZoneRules({
      orderMode,
      viaTableQr,
      tableVerified,
      gpsLat,
      gpsLng,
      settings,
    });

    if (!zoneInfo.inShopAllowed) {
      return res.status(403).json({
        error: zoneInfo.label,
        requiresCounterPresence: true,
      });
    }

    // Rule 2: Dine-in and Counter Pickup are paid at the counter; Custom Cake requires advance UPI.
    const isAdvanceOrder = orderMode === 'Custom Cake';
    const requestedMethod = String(body.paymentMethod || '').trim();
    if (!['COD', 'UPI_UTR'].includes(requestedMethod)) {
      return res.status(400).json({ error: 'Invalid payment method.' });
    }
    if (isAdvanceOrder && requestedMethod !== 'UPI_UTR') {
      return res.status(400).json({
        error: `${orderMode} orders require advance UPI payment. Dine-In and Counter Pickup are paid at the counter.`,
      });
    }
    if (!isAdvanceOrder && requestedMethod !== 'COD') {
      return res.status(400).json({
        error: `${orderMode} orders are paid at the counter after staff confirm your order.`,
      });
    }
    const paymentMethod = isAdvanceOrder ? 'UPI_UTR' : 'COD';

    let verifiedItems = [];
    let subtotal = 0;
    let isEgglessOrder = false;
    let pickupDate = '';
    let pickupSlot = '';

    if (orderMode === 'Custom Cake') {
      const cake = body.customCake || {};
      const wObj = CUSTOM_CAKE_WEIGHTS.find((w) => w.id === cake.weightId);
      if (!wObj) {
        return res.status(400).json({ error: 'Invalid Custom Cake weight selected.' });
      }
      const sched = validateCustomCakeSchedule({
        pickupDate: body.pickupDate,
        pickupSlot: body.pickupSlot,
      });
      if (sched.error) {
        return res.status(400).json({ error: sched.error });
      }
      pickupDate = sched.pickupDate;
      pickupSlot = sched.pickupSlot;

      const occasion = String(cake.occasion || 'Birthday').slice(0, 40);
      const dietary = String(cake.dietary || '100% Eggless').slice(0, 30);
      const flavour = String(cake.flavour || 'Custom').slice(0, 60);
      const cakeMsg = String(cake.message || '').slice(0, 80);

      isEgglessOrder = /eggless/i.test(dietary) || /eggless/i.test(notes);
      subtotal = wObj.est;
      verifiedItems = [
        {
          id: `custom-cake-${wObj.id}`,
          name: `Custom ${occasion} Cake (${flavour})`,
          qty: 1,
          unitPrice: wObj.est,
          lineTotal: wObj.est,
          veg: true,
          selectedSize: wObj.label,
          selectedVariant: dietary,
          personalNote: cakeMsg ? `Message on cake: "${cakeMsg}"` : '',
        },
      ];
    } else {
      let liveMenu;
      try {
        liveMenu = await getLiveMenuMap(sb);
      } catch {
        return res.status(503).json({
          error: 'Ordering paused while the live menu reconnects. Please call +91 96666 69169.',
        });
      }
      const resolved = resolveServerCartItems(body.items, liveMenu);
      if (resolved.error) {
        return res.status(400).json({ error: resolved.error });
      }
      verifiedItems = resolved.verifiedItems;
      subtotal = resolved.subtotal;
      isEgglessOrder = resolved.hasEggless || /eggless/i.test(notes);
    }

    if (subtotal <= 0 || subtotal > MAX_ORDER_SUBTOTAL) {
      return res.status(400).json({
        error: `Online orders are capped at ₹${MAX_ORDER_SUBTOTAL}. Please call +91 96666 69169 for bulk orders.`,
      });
    }
    const totalUnits = verifiedItems.reduce((sum, it) => sum + Number(it.qty || 1), 0);
    if (totalUnits > MAX_TOTAL_QUANTITY) {
      return res.status(400).json({
        error: `Online orders are capped at ${MAX_TOTAL_QUANTITY} total items. Please call +91 96666 69169.`,
      });
    }

    const advancePct = Number(settings.custom_cake_advance_pct || 50);
    const advanceDue =
      orderMode === 'Custom Cake'
        ? Math.min(subtotal, Math.max(200, Math.round((subtotal * advancePct) / 100)))
        : paymentMethod === 'UPI_UTR'
          ? subtotal
          : 0;

    if (paymentMethod === 'UPI_UTR' && !settings.upi_id) {
      return res.status(400).json({
        error: 'Store UPI ID is not configured yet by the owner in Admin Settings.',
      });
    }

    const initialPaymentStatus = paymentMethod === 'UPI_UTR' ? 'awaiting_upi_payment' : 'unpaid_cod';

    // Atomic order creation with advisory lock + idempotency inside Postgres
    let rpcResult = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const candidateOrderId = makeOrderId();
      const { data: rpcData, error: rpcErr } = await sb.rpc('create_order_atomic', {
        p_order_id: candidateOrderId,
        p_customer_sub: user.sub,
        p_customer_name: customerName,
        p_customer_email: user.email,
        p_customer_phone: customerPhone,
        p_customer_picture: user.picture || '',
        p_order_mode: orderMode,
        p_table_number: tableNumber,
        p_delivery_address: '',
        p_notes: notes,
        p_items: verifiedItems,
        p_subtotal: subtotal,
        p_advance_due: advanceDue,
        p_payment_method: paymentMethod,
        p_upi_utr: '',
        p_payment_status: initialPaymentStatus,
        p_idempotency_key: idempotencyKey,
        p_gps_lat: gpsLat,
        p_gps_lng: gpsLng,
        p_distance_km: zoneInfo.distanceKm,
        p_location_zone: zoneInfo.zone,
        p_claimed_via_table_qr: tableVerified,
        p_location_claim: zoneInfo.label,
        p_pickup_date: pickupDate,
        p_pickup_slot: pickupSlot,
        p_is_eggless_order: isEgglessOrder,
        p_max_per_window: 5,
        p_window_minutes: 30,
        p_guest_count: guestCount,
        p_dining_preference: diningPreference,
      });

      if (!rpcErr && rpcData) {
        rpcResult = rpcData;
        break;
      }
      if (rpcErr?.code !== '23505') {
        return res.status(500).json({
          error: 'Could not save order on server. Ensure supabase_upgrade_v11.sql has been run.',
        });
      }
    }

    if (!rpcResult) {
      return res.status(500).json({ error: 'Could not generate a unique order ID. Please retry.' });
    }

    if (rpcResult.status === 'value_cap_exceeded' || rpcResult.status === 'quantity_cap_exceeded') {
      return res.status(400).json({
        error: 'Order exceeds maximum online quantity (40 units) or amount (₹15,000). Call +91 96666 69169.',
      });
    }
    if (rpcResult.status === 'phone_unpaid_limit') {
      return res.status(429).json({
        error: 'This mobile number already has 2 unpaid orders waiting. Please pay first or call +91 96666 69169.',
      });
    }
    if (rpcResult.status === 'rate_limited') {
      return res.status(429).json({
        error: 'Too many orders placed in a short time. Please call +91 96666 69169 for bulk help.',
      });
    }

    const savedOrder = rpcResult.order;
    const deduplicated = rpcResult.status === 'deduplicated';
    const paymentQr =
      savedOrder.payment_method === 'UPI_UTR'
        ? buildServerUpiQr({
            upiId: settings.upi_id,
            upiName: settings.upi_name,
            amount: savedOrder.advance_due > 0 ? savedOrder.advance_due : savedOrder.subtotal,
            orderId: savedOrder.id,
            orderMode: savedOrder.order_mode,
          })
        : null;

    if (!deduplicated) {
      try {
        await sb.from('analytics_events').insert({
          event_type: 'order_submitted',
          product_id: verifiedItems[0]?.id || '',
          table_code: tableNumber,
          customer_sub: user.sub,
          metadata: {
            orderId: savedOrder.id,
            orderMode,
            paymentMethod,
            locationZone: zoneInfo.zone,
            subtotal,
          },
        });
      } catch {
        // Best-effort telemetry log
      }
    }

    if (!deduplicated && savedOrder.payment_method === 'COD') {
      await sendPushNotificationToApps(sb, {
        appKinds: ['counter', 'owner'],
        title: `New Order · ${savedOrder.id}`,
        body: `₹${savedOrder.subtotal} (${savedOrder.order_mode}) · ${savedOrder.customer_name}`,
        url: '/counter',
        tag: `order-${savedOrder.id}`,
        data: { orderId: savedOrder.id, subtotal: savedOrder.subtotal },
      });
    }

    return res.status(deduplicated ? 200 : 201).json({
      order: savedOrder,
      deduplicated,
      paymentQr,
    });
  }

  res.setHeader('Allow', 'GET, POST, PATCH');
  return res.status(405).json({ error: 'Method not allowed' });
}
