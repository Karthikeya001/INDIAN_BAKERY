import crypto from 'node:crypto';
import { CUSTOM_CAKE_WEIGHTS, getLiveMenuMap, resolveServerCartItems } from './_menuCatalog.js';
import { verifyTableToken } from './_session.js';
import {
  evaluateZoneRules,
  getIstStoreStatus,
  getStoreSettings,
  getSupabase,
  requireAuthenticatedCustomer,
} from './_supabase.js';

function normalizeIndianPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  const trimmed = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(trimmed)) return null;
  return trimmed;
}

function makeOrderId() {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `IB-${yy}${mm}${dd}-${rand}`;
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
        'id, order_mode, table_number, delivery_address, items, subtotal, advance_due, payment_method, payment_status, order_status, reject_reason, distance_km, location_zone, pickup_date, pickup_slot, is_eggless_order, created_at'
      )
      .eq('customer_sub', user.sub)
      .order('created_at', { ascending: false })
      .limit(15);

    if (error) {
      // Fallback if reject_reason column hasn't been added yet
      ({ data, error } = await sb
        .from('orders')
        .select(
          'id, order_mode, table_number, delivery_address, items, subtotal, advance_due, payment_method, payment_status, order_status, distance_km, location_zone, pickup_date, pickup_slot, is_eggless_order, created_at'
        )
        .eq('customer_sub', user.sub)
        .order('created_at', { ascending: false })
        .limit(15));
    }

    if (error) {
      return res.status(500).json({ error: 'Could not load your orders.' });
    }
    return res.status(200).json({ orders: data || [] });
  }

  if (req.method === 'POST') {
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

    // Rate-limit: max 5 active/recent orders in 30 minutes per Google account
    const sinceIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { count: recentCount } = await sb
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('customer_sub', user.sub)
      .gte('created_at', sinceIso);

    if ((recentCount || 0) >= 5) {
      return res.status(429).json({
        error: 'Too many orders placed in a short time. Please call +91 96666 69169 for bulk help.',
      });
    }

    const orderMode = String(body.orderMode || '').trim();
    if (!['Dine-In', 'Counter Pickup', '5km Delivery', 'Custom Cake'].includes(orderMode)) {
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
    const deliveryAddress = String(body.deliveryAddress || '').trim().slice(0, 180);
    const notes = String(body.notes || '').trim().slice(0, 200);
    const pickupDate = String(body.pickupDate || '').trim().slice(0, 20);
    const pickupSlot = String(body.pickupSlot || '').trim().slice(0, 40);
    const viaTableQr = Boolean(body.viaTableQr && tableNumber);
    const tableSig = String(body.tableSig || '').trim().slice(0, 64);
    const tableVerified = viaTableQr && verifyTableToken(tableNumber, tableSig);

    if (orderMode === 'Dine-In' && !tableNumber) {
      return res.status(400).json({ error: 'Table number is required for Dine-In orders.' });
    }
    if (orderMode === '5km Delivery' && deliveryAddress.length < 8) {
      return res.status(400).json({ error: 'Please enter a complete Mahbubnagar delivery address.' });
    }

    const settings = await getStoreSettings(sb);
    const storeStatus = getIstStoreStatus(settings);

    if (!storeStatus.isOpen && orderMode !== 'Custom Cake') {
      return res.status(400).json({
        error: 'Store counter is currently closed (10:00 AM – 12:00 AM). You can schedule a Custom Cake pre-order.',
      });
    }
    if (orderMode === '5km Delivery' && !storeStatus.isDeliveryOpen) {
      return res.status(400).json({
        error: '5 km web delivery runs 8:00 AM – 9:00 PM. Counter Pickup & Dine-In remain open until 12:00 AM.',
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

    if (orderMode === '5km Delivery' && !zoneInfo.deliveryAllowed) {
      return res.status(400).json({
        error:
          zoneInfo.distanceKm === null
            ? 'Please share your GPS location to verify delivery within 15 km, or choose Counter Pickup.'
            : `You are ${zoneInfo.distanceKm} km away (delivery max ${settings.prepay_radius_km} km). Choose Counter Pickup or Custom Cake Pre-Order.`,
      });
    }

    let verifiedItems = [];
    let subtotal = 0;
    let isEgglessOrder = false;

    if (orderMode === 'Custom Cake') {
      const cake = body.customCake || {};
      const wObj = CUSTOM_CAKE_WEIGHTS.find((w) => w.id === cake.weightId) || CUSTOM_CAKE_WEIGHTS[1];
      const occasion = String(cake.occasion || 'Birthday').slice(0, 40);
      const dietary = String(cake.dietary || '100% Eggless').slice(0, 30);
      const flavour = String(cake.flavour || 'Custom').slice(0, 60);
      const cakeMsg = String(cake.message || '').slice(0, 80);
      if (!pickupDate || !pickupSlot) {
        return res.status(400).json({ error: 'Please select a pickup/delivery date and time slot for Custom Cakes.' });
      }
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
      const liveMenu = await getLiveMenuMap(sb);
      const resolved = resolveServerCartItems(body.items, liveMenu);
      if (resolved.error) {
        return res.status(400).json({ error: resolved.error });
      }
      verifiedItems = resolved.verifiedItems;
      subtotal = resolved.subtotal;
      isEgglessOrder = resolved.hasEggless || /eggless/i.test(notes);
    }

    const paymentMethod = String(body.paymentMethod || '').trim();
    if (!['COD', 'UPI_UTR'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Invalid payment method.' });
    }

    if (paymentMethod === 'COD' && !zoneInfo.codAllowed) {
      return res.status(400).json({
        error: `${zoneInfo.label}. Cash on Delivery is only available within ${settings.cod_radius_km} km or via Table QR; UPI prepay is required.`,
      });
    }

    const advancePct = Number(settings.custom_cake_advance_pct || 50);
    const advanceDue =
      orderMode === 'Custom Cake'
        ? Math.min(subtotal, Math.max(200, Math.round((subtotal * advancePct) / 100)))
        : paymentMethod === 'UPI_UTR'
          ? subtotal
          : 0;

    let upiUtr = '';
    if (paymentMethod === 'UPI_UTR') {
      if (!settings.upi_id) {
        return res.status(400).json({
          error: 'Store UPI ID is not configured yet by the owner in Admin Settings.',
        });
      }
      upiUtr = String(body.upiUtr || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');

      if (!/^[A-Z0-9]{10,22}$/.test(upiUtr)) {
        return res.status(400).json({
          error: 'Please enter a valid 12-digit UPI Transaction / UTR number after paying.',
        });
      }

      const { data: dupUtr } = await sb
        .from('orders')
        .select('id')
        .eq('upi_utr', upiUtr)
        .maybeSingle();

      if (dupUtr) {
        return res.status(400).json({
          error: 'This UPI UTR number has already been submitted for another order.',
        });
      }
    }

    const orderId = makeOrderId();
    const paymentStatus = paymentMethod === 'UPI_UTR' ? 'pending_upi_verification' : 'unpaid_cod';

    // Ensure customer row exists before inserting order (foreign key target), without bumping totals yet
    const { data: custRow } = await sb
      .from('customers')
      .select('orders_count, total_spent')
      .eq('sub', user.sub)
      .maybeSingle();

    await sb.from('customers').upsert(
      {
        sub: user.sub,
        email: user.email,
        name: customerName,
        picture: user.picture || '',
        phone: customerPhone,
        orders_count: custRow?.orders_count || 0,
        total_spent: custRow?.total_spent || 0,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'sub' }
    );

    const { data: inserted, error: insertErr } = await sb
      .from('orders')
      .insert({
        id: orderId,
        customer_sub: user.sub,
        customer_name: customerName,
        customer_email: user.email,
        customer_phone: customerPhone,
        order_mode: orderMode,
        table_number: tableNumber,
        delivery_address: deliveryAddress,
        notes,
        items: verifiedItems,
        subtotal,
        advance_due: advanceDue,
        payment_method: paymentMethod,
        upi_utr: upiUtr,
        payment_status: paymentStatus,
        order_status: 'new',
        gps_lat: gpsLat,
        gps_lng: gpsLng,
        distance_km: zoneInfo.distanceKm,
        location_zone: zoneInfo.zone,
        pickup_date: pickupDate,
        pickup_slot: pickupSlot,
        is_eggless_order: isEgglessOrder,
      })
      .select()
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        return res.status(400).json({
          error: 'This UPI UTR number has already been used for another active order.',
        });
      }
      return res.status(500).json({ error: 'Could not save order. Please try again.' });
    }

    // Increment customer order counts only AFTER order insert succeeded
    await sb
      .from('customers')
      .update({
        orders_count: (custRow?.orders_count || 0) + 1,
        total_spent: (custRow?.total_spent || 0) + subtotal,
        last_seen_at: new Date().toISOString(),
      })
      .eq('sub', user.sub);

    await sb.from('analytics_events').insert({
      event_type: 'order_submitted',
      product_id: verifiedItems[0]?.id || '',
      table_code: tableNumber,
      customer_sub: user.sub,
      metadata: {
        orderId,
        orderMode,
        paymentMethod,
        locationZone: zoneInfo.zone,
        subtotal,
      },
    });

    return res.status(201).json({ order: inserted });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
