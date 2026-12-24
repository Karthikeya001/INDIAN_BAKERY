import { getLiveMenuMap } from './_menuCatalog.js';
import {
  getIstStoreStatus,
  getSessionFromRequest,
  getStoreSettings,
  getSupabase,
  isSupabaseConfigured,
} from './_supabase.js';

const ALLOWED_EVENTS = new Set([
  'page_view',
  'table_qr_scan',
  'dish_view',
  'add_to_tray',
  'whatsapp_open',
]);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const sb = getSupabase();

  if (req.method === 'GET') {
    try {
      const settings = await getStoreSettings(sb);
      const status = getIstStoreStatus(settings);
      const liveMenu = await getLiveMenuMap(sb);

      const menuOverrides = {};
      for (const [id, item] of liveMenu.entries()) {
        menuOverrides[id] = {
          price: item.price,
          inStock: item.in_stock,
          bestseller: item.bestseller,
        };
      }

      // Compute real order popularity counts when Supabase is active
      const realOrderCounts = {};
      if (sb) {
        const { data: recentOrders } = await sb
          .from('orders')
          .select('items')
          .neq('order_status', 'cancelled')
          .order('created_at', { ascending: false })
          .limit(200);

        if (Array.isArray(recentOrders)) {
          for (const ord of recentOrders) {
            if (!Array.isArray(ord.items)) continue;
            for (const line of ord.items) {
              if (line?.id) {
                realOrderCounts[line.id] =
                  (realOrderCounts[line.id] || 0) + Math.max(1, Number(line.qty || 1));
              }
            }
          }
        }
      }

      return res.status(200).json({
        supabaseConfigured: isSupabaseConfigured(),
        settings: {
          shopName: settings.shop_name,
          shopLat: Number(settings.shop_lat),
          shopLng: Number(settings.shop_lng),
          codRadiusKm: Number(settings.cod_radius_km),
          prepayRadiusKm: Number(settings.prepay_radius_km),
          upiId: settings.upi_id || '',
          upiName: settings.upi_name || 'INDIAN BAKERY',
          fssaiNumber: settings.fssai_number || '',
          manualOpenOverride: settings.manual_open_override,
          deliveryEnabled: Boolean(settings.delivery_enabled),
          customCakeAdvancePct: Number(settings.custom_cake_advance_pct || 50),
        },
        status,
        menuOverrides,
        realOrderCounts,
      });
    } catch {
      return res.status(500).json({ error: 'Unable to load store configuration.' });
    }
  }

  if (req.method === 'POST') {
    if (!sb) return res.status(200).json({ ok: true, skipped: true });
    let body = {};
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    } catch {
      return res.status(400).json({ error: 'Invalid JSON payload' });
    }

    const eventType = String(body.eventType || '');
    if (!ALLOWED_EVENTS.has(eventType)) {
      return res.status(400).json({ error: 'Unsupported event type' });
    }

    const user = getSessionFromRequest(req);
    const productId = String(body.productId || '').slice(0, 80);
    const tableCode = String(body.tableCode || '').slice(0, 20);

    await sb.from('analytics_events').insert({
      event_type: eventType,
      product_id: productId,
      table_code: tableCode,
      customer_sub: user?.sub || '',
      metadata: {
        source: String(body.source || '').slice(0, 40),
      },
    });

    return res.status(200).json({ ok: true });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
