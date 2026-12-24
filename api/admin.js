import { CANONICAL_CATALOG, getLiveMenuMap } from './_menuCatalog.js';
import {
  getIstStoreStatus,
  getStoreSettings,
  getSupabase,
  isSupabaseConfigured,
  requireOwner,
} from './_supabase.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const owner = requireOwner(req, res);
  if (!owner) return;

  const sb = getSupabase();
  if (!sb) {
    return res.status(200).json({
      supabaseConfigured: isSupabaseConfigured(),
      owner,
      error: 'Connect SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel to enable live Admin sync.',
    });
  }

  if (req.method === 'GET') {
    try {
      const settings = await getStoreSettings(sb);
      const status = getIstStoreStatus(settings);
      const liveMenu = await getLiveMenuMap(sb);

      const [{ data: orders }, { data: customers }, { data: feedback }, { data: events }] =
        await Promise.all([
          sb.from('orders').select('*').order('created_at', { ascending: false }).limit(150),
          sb.from('customers').select('*').order('last_seen_at', { ascending: false }).limit(150),
          sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(100),
          sb
            .from('analytics_events')
            .select('event_type, product_id, table_code, created_at')
            .order('created_at', { ascending: false })
            .limit(400),
        ]);

      const safeOrders = orders || [];
      const safeEvents = events || [];

      // Compute IST today boundary cleanly
      const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
        new Date()
      );
      let todayOrdersCount = 0;
      let todayRevenue = 0;
      let pendingUpiCount = 0;
      let codCount = 0;
      let prepaidCount = 0;
      let egglessCount = 0;
      const itemSalesMap = {};
      const zoneCounts = {};

      for (const ord of safeOrders) {
        const ordDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
          new Date(ord.created_at)
        );
        if (ordDay === todayIst && ord.order_status !== 'cancelled') {
          todayOrdersCount += 1;
          todayRevenue += Number(ord.subtotal || 0);
        }
        if (ord.payment_status === 'pending_upi_verification') pendingUpiCount += 1;
        if (ord.payment_method === 'COD') codCount += 1;
        if (ord.payment_method === 'UPI_UTR') prepaidCount += 1;
        if (ord.is_eggless_order) egglessCount += 1;
        zoneCounts[ord.location_zone] = (zoneCounts[ord.location_zone] || 0) + 1;

        if (ord.order_status !== 'cancelled' && Array.isArray(ord.items)) {
          for (const line of ord.items) {
            const key = line.name || line.id;
            itemSalesMap[key] = (itemSalesMap[key] || 0) + Number(line.qty || 1);
          }
        }
      }

      const eventCounts = {};
      const qrTableCounts = {};
      for (const ev of safeEvents) {
        eventCounts[ev.event_type] = (eventCounts[ev.event_type] || 0) + 1;
        if (ev.event_type === 'table_qr_scan' && ev.table_code) {
          qrTableCounts[ev.table_code] = (qrTableCounts[ev.table_code] || 0) + 1;
        }
      }

      const topSelling = Object.entries(itemSalesMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([name, qty]) => ({ name, qty }));

      return res.status(200).json({
        supabaseConfigured: true,
        owner,
        settings,
        status,
        orders: safeOrders,
        customers: customers || [],
        feedback: feedback || [],
        menuItems: Array.from(liveMenu.values()),
        telemetry: {
          todayOrdersCount,
          todayRevenue,
          pendingUpiCount,
          codCount,
          prepaidCount,
          egglessCount,
          zoneCounts,
          eventCounts,
          qrTableCounts,
          topSelling,
        },
      });
    } catch {
      return res.status(500).json({ error: 'Failed to load admin snapshot.' });
    }
  }

  if (req.method === 'POST') {
    let body = {};
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    } catch {
      return res.status(400).json({ error: 'Invalid JSON payload' });
    }

    const action = String(body.action || '');

    if (action === 'update_order') {
      const orderId = String(body.orderId || '').slice(0, 40);
      const patch = { updated_at: new Date().toISOString() };
      if (
        ['new', 'accepted', 'preparing', 'ready', 'completed', 'cancelled'].includes(
          body.orderStatus
        )
      ) {
        patch.order_status = body.orderStatus;
      }
      if (
        ['unpaid_cod', 'pending_upi_verification', 'paid', 'rejected'].includes(body.paymentStatus)
      ) {
        patch.payment_status = body.paymentStatus;
      }
      const { data, error } = await sb
        .from('orders')
        .update(patch)
        .eq('id', orderId)
        .select()
        .single();
      if (error) return res.status(400).json({ error: 'Order update failed.' });
      return res.status(200).json({ order: data });
    }

    if (action === 'update_menu_item') {
      const itemId = String(body.itemId || '').slice(0, 80);
      if (!CANONICAL_CATALOG.has(itemId)) {
        return res.status(400).json({ error: 'Unknown menu item ID.' });
      }
      const patch = { updated_at: new Date().toISOString() };
      if (typeof body.inStock === 'boolean') patch.in_stock = body.inStock;
      if (typeof body.bestseller === 'boolean') patch.bestseller = body.bestseller;
      if (body.price !== undefined) {
        const p = Number(body.price);
        if (!Number.isInteger(p) || p < 10 || p > 25000) {
          return res.status(400).json({ error: 'Price must be an integer between ₹10 and ₹25,000.' });
        }
        patch.price = p;
      }
      const { data, error } = await sb
        .from('menu_items')
        .update(patch)
        .eq('id', itemId)
        .select()
        .single();
      if (error) return res.status(400).json({ error: 'Menu item update failed.' });
      return res.status(200).json({ item: data });
    }

    if (action === 'update_customer') {
      const sub = String(body.sub || '').slice(0, 120);
      const patch = {};
      if (typeof body.isBlocked === 'boolean') patch.is_blocked = body.isBlocked;
      if (body.blockReason !== undefined) {
        patch.block_reason = String(body.blockReason || '').slice(0, 160);
      }
      if (body.ownerNote !== undefined) {
        patch.owner_note = String(body.ownerNote || '').slice(0, 200);
      }
      const { data, error } = await sb
        .from('customers')
        .update(patch)
        .eq('sub', sub)
        .select()
        .single();
      if (error) return res.status(400).json({ error: 'Customer update failed.' });
      return res.status(200).json({ customer: data });
    }

    if (action === 'resolve_feedback') {
      const feedbackId = String(body.feedbackId || '').slice(0, 80);
      const { data, error } = await sb
        .from('feedback')
        .update({ resolved: Boolean(body.resolved) })
        .eq('id', feedbackId)
        .select()
        .single();
      if (error) return res.status(400).json({ error: 'Feedback update failed.' });
      return res.status(200).json({ feedback: data });
    }

    if (action === 'update_settings') {
      const patch = { updated_at: new Date().toISOString() };
      if (['auto', 'open', 'closed'].includes(body.manualOpenOverride)) {
        patch.manual_open_override = body.manualOpenOverride;
      }
      if (typeof body.deliveryEnabled === 'boolean') {
        patch.delivery_enabled = body.deliveryEnabled;
      }
      if (body.codRadiusKm !== undefined) {
        const r = Number(body.codRadiusKm);
        if (Number.isFinite(r) && r >= 0.5 && r <= 25) patch.cod_radius_km = r;
      }
      if (body.prepayRadiusKm !== undefined) {
        const r = Number(body.prepayRadiusKm);
        if (Number.isFinite(r) && r >= 1 && r <= 50) patch.prepay_radius_km = r;
      }
      if (body.shopLat !== undefined && body.shopLng !== undefined) {
        const lat = Number(body.shopLat);
        const lng = Number(body.shopLng);
        if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          patch.shop_lat = lat;
          patch.shop_lng = lng;
        }
      }
      if (body.upiId !== undefined) {
        patch.upi_id = String(body.upiId || '').trim().slice(0, 80);
      }
      if (body.upiName !== undefined) {
        patch.upi_name = String(body.upiName || '').trim().slice(0, 60);
      }
      if (body.fssaiNumber !== undefined) {
        patch.fssai_number = String(body.fssaiNumber || '').trim().slice(0, 60);
      }
      if (body.customCakeAdvancePct !== undefined) {
        const pct = Number(body.customCakeAdvancePct);
        if (Number.isInteger(pct) && pct >= 10 && pct <= 100) patch.custom_cake_advance_pct = pct;
      }

      const { data, error } = await sb
        .from('bakery_settings')
        .update(patch)
        .eq('id', 1)
        .select()
        .single();
      if (error) return res.status(400).json({ error: 'Settings update failed.' });
      return res.status(200).json({ settings: data });
    }

    return res.status(400).json({ error: 'Unknown admin action.' });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
