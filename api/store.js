import { getLiveMenuMap } from './_menuCatalog.js';
import { getPublicVapidKey, isPushConfigured } from './_push.js';
import {
  getIstStoreStatus,
  getSessionFromRequest,
  getStoreSettingsStrict,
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
    if (!sb) {
      return res.status(503).json({
        supabaseConfigured: isSupabaseConfigured(),
        dbUnavailable: true,
        status: {
          isOpen: false,
          isDeliveryOpen: false,
          orderingPaused: true,
          counterOffline: false,
          shortStatus: 'Ordering Paused',
          statusText: 'Ordering Paused · Call 096666 69169',
        },
        menuOverrides: {},
        customMenuItems: [],
        error: 'Ordering paused until database is connected.',
      });
    }

    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const wantsTokenBoard = reqUrl.searchParams.get('tokenBoard') === '1';

      if (wantsTokenBoard) {
        const { settings } = await getStoreSettingsStrict(sb);
        const sinceIso = new Date(Date.now() - 12 * 3600000).toISOString();
        const { data: activeRows, error: tbErr } = await sb
          .from('orders')
          .select('id, customer_name, order_mode, table_number, guest_count, dining_preference, order_status, updated_at, created_at')
          .in('order_status', ['accepted', 'preparing', 'ready'])
          .gte('created_at', sinceIso)
          .order('updated_at', { ascending: false })
          .limit(36);

        if (tbErr) {
          return res.status(503).json({ error: 'Token board temporarily unavailable.', tokenBoard: [] });
        }

        const sanitizedBoard = (activeRows || []).map((row) => ({
          id: row.id,
          shortToken: String(row.id || '').slice(-4),
          label: row.table_number || String(row.customer_name || 'Guest').split(' ')[0],
          orderMode: row.order_mode,
          diningPreference: row.dining_preference || 'Eat at Table',
          guestCount: Number(row.guest_count || 1),
          status: row.order_status,
          updatedAt: row.updated_at || row.created_at,
        }));
        return res.status(200).json({
          shopName: settings?.shop_name || 'INDIAN BAKERY',
          freshBatchLabel: settings?.fresh_batch_label || '',
          freshBatchUntil: settings?.fresh_batch_until || null,
          tokenBoard: sanitizedBoard,
        });
      }

      const { settings, error: settingsErr } = await getStoreSettingsStrict(sb);
      if (settingsErr || !settings) {
        return res.status(503).json({
          supabaseConfigured: true,
          dbUnavailable: true,
          status: {
            isOpen: false,
            isDeliveryOpen: false,
            orderingPaused: true,
            shortStatus: 'Ordering Paused',
            statusText: 'Ordering Paused · Call 096666 69169',
          },
          menuOverrides: {},
          customMenuItems: [],
          error: 'Could not read bakery settings from database.',
        });
      }

      const status = getIstStoreStatus(settings);
      const liveMenu = await getLiveMenuMap(sb);

      const menuOverrides = {};
      const customMenuItems = [];
      for (const [id, item] of liveMenu.entries()) {
        if (item.is_deleted) {
          menuOverrides[id] = { isDeleted: true, isHidden: true, inStock: false };
          continue;
        }
        menuOverrides[id] = {
          name: item.name,
          category: item.category,
          description: item.description || '',
          badge: item.badge || '',
          imageUrl: item.image_url || '',
          price: item.price,
          sizes: item.sizes || [],
          veg: Boolean(item.veg),
          egglessOption: Boolean(item.eggless_option),
          inStock: Boolean(item.in_stock),
          bestseller: Boolean(item.bestseller),
          isFeatured: Boolean(item.is_featured),
          isHidden: Boolean(item.is_hidden),
          isDeleted: false,
        };
        if (item.is_custom && !item.is_hidden && item.category !== 'Combos') {
          customMenuItems.push({
            id: item.id,
            name: item.name,
            category: item.category,
            description: item.description || '',
            badge: item.badge || 'Fresh Counter',
            imageUrl: item.image_url || '',
            price: item.price,
            veg: Boolean(item.veg),
            egglessOption: Boolean(item.eggless_option),
            bestseller: Boolean(item.bestseller),
            inStock: Boolean(item.in_stock),
            isFeatured: Boolean(item.is_featured),
          });
        }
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

      // Load scheduled active Banners & Combos (safe fallback if offers table hasn't been created yet)
      const activeOffers = { banners: [], combos: [] };
      if (sb) {
        try {
          const { data: offerRows } = await sb
            .from('offers')
            .select('*')
            .eq('active', true)
            .order('updated_at', { ascending: false });

          if (Array.isArray(offerRows)) {
            const nowMs = Date.now();
            for (const off of offerRows) {
              const startsOk = !off.starts_at || new Date(off.starts_at).getTime() <= nowMs;
              const endsOk = !off.ends_at || new Date(off.ends_at).getTime() >= nowMs;
              if (!startsOk || !endsOk) continue;
              if (off.kind === 'banner') {
                activeOffers.banners.push({
                  id: off.id,
                  title: off.title,
                  subtitle: off.subtitle || '',
                  badge: off.badge_text || 'Offer',
                  imageUrl: off.image_url || '',
                });
              } else if (off.kind === 'combo' && Number(off.price) >= 1) {
                activeOffers.combos.push({
                  id: off.id,
                  name: off.title,
                  includes: off.subtitle || '',
                  tag: off.badge_text || 'Combo',
                  price: Number(off.price),
                  veg: Boolean(off.veg),
                  image: off.image_url || '/assets/scenes/chicken-tikka-roll.webp',
                });
              }
            }
          }
        } catch {
          // Offers table not created yet — storefront uses static combos cleanly
        }
      }

      return res.status(200).json({
        supabaseConfigured: isSupabaseConfigured(),
        settings: {
          shopName: settings.shop_name,
          shopTagline: settings.shop_tagline,
          heroHeadline: settings.hero_headline,
          shopAddress: settings.shop_address,
          shortAddress: settings.short_address,
          hoursCounter: settings.hours_counter,
          hoursDelivery: settings.hours_delivery,
          whatsappNumber: settings.whatsapp_number || '919666669169',
          phoneDisplay: settings.phone_display || '096666 69169',
          shopLat: Number(settings.shop_lat),
          shopLng: Number(settings.shop_lng),
          codRadiusKm: Number(settings.cod_radius_km),
          prepayRadiusKm: Number(settings.prepay_radius_km),
          upiId: settings.upi_id || '',
          upiName: settings.upi_name || 'INDIAN BAKERY',
          fssaiNumber: settings.fssai_number || '',
          manualOpenOverride: settings.manual_open_override,
          deliveryEnabled: false,
          inShopRadiusKm: Number(settings.cod_radius_km ?? 0.5),
          customCakeAdvancePct: Number(settings.custom_cake_advance_pct || 50),
          loyaltyEnabled: Boolean(settings.loyalty_enabled),
          loyaltyTargetVisits: Number(settings.loyalty_target_visits || 5),
          loyaltyRewardText:
            settings.loyalty_reward_text || 'Free Pastry of your choice at the Counter',
          googleReviewUrl: settings.google_review_url || '',
          googleReviewHeadline:
            settings.google_review_headline ||
            'Loved our bakes at Indian Bakery? Scan to share an honest Google Review!',
          freshBatchLabel: settings.fresh_batch_label || '',
          freshBatchUntil: settings.fresh_batch_until || null,
        },
        pushMeta: {
          configured: isPushConfigured(),
          publicKey: getPublicVapidKey(),
        },
        status,
        menuOverrides,
        customMenuItems,
        activeOffers,
        realOrderCounts,
      });
    } catch {
      return res.status(503).json({
        supabaseConfigured: true,
        dbUnavailable: true,
        status: {
          isOpen: false,
          isDeliveryOpen: false,
          orderingPaused: true,
          shortStatus: 'Ordering Paused',
          statusText: 'Ordering Paused · Call 096666 69169',
        },
        menuOverrides: {},
        customMenuItems: [],
        error: 'Unable to load store configuration from database.',
      });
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
    const user = getSessionFromRequest(req);

    if (eventType === 'subscribe_customer_push') {
      const sub = body.subscription || {};
      const endpoint = String(sub.endpoint || '').trim();
      const p256dh = String(sub.keys?.p256dh || '').trim();
      const auth = String(sub.keys?.auth || '').trim();
      if (!endpoint.startsWith('https://') || !p256dh || !auth) {
        return res.status(400).json({ error: 'Invalid customer push subscription.' });
      }
      const { error: subErr } = await sb.from('push_subscriptions').upsert(
        {
          endpoint: endpoint.slice(0, 500),
          p256dh: p256dh.slice(0, 300),
          auth: auth.slice(0, 200),
          actor_email: user?.email || 'customer',
          actor_role: 'customer',
          app_kind: 'customer',
          user_agent: String(req.headers?.['user-agent'] || '').slice(0, 240),
          active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'endpoint' }
      );
      if (subErr) {
        return res.status(400).json({
          error: 'Could not enable alerts. Run supabase_upgrade_v12.sql in Supabase first.',
        });
      }
      return res.status(200).json({ ok: true });
    }

    if (eventType === 'unsubscribe_customer_push') {
      const endpoint = String(body.endpoint || '').trim();
      if (endpoint) {
        await sb
          .from('push_subscriptions')
          .update({ active: false, updated_at: new Date().toISOString() })
          .eq('endpoint', endpoint)
          .eq('app_kind', 'customer');
      }
      return res.status(200).json({ ok: true });
    }

    if (!ALLOWED_EVENTS.has(eventType)) {
      return res.status(400).json({ error: 'Unsupported event type' });
    }
    const productId = String(body.productId || '').slice(0, 80);
    const tableCode = String(body.tableCode || '').slice(0, 20);
    const rawIp =
      req.headers?.['x-forwarded-for'] ||
      req.headers?.['x-real-ip'] ||
      req.socket?.remoteAddress ||
      'unknown';
    const ip = String(rawIp).split(',')[0].trim().slice(0, 64) || 'unknown';
    const bucketKey = user?.sub ? `analytics:u:${user.sub}` : `analytics:ip:${ip}`;

    const { data: rpcData, error: rpcErr } = await sb.rpc('track_analytics_event_atomic', {
      p_bucket_key: bucketKey,
      p_event_type: eventType,
      p_product_id: productId,
      p_table_code: tableCode,
      p_customer_sub: user?.sub || '',
      p_source: String(body.source || '').slice(0, 40),
      p_limit: 30,
    });

    if (rpcErr) {
      return res.status(500).json({ error: 'Could not log telemetry event.' });
    }
    if (rpcData?.allowed === false) {
      return res.status(429).json({ error: 'Too many analytics requests.' });
    }

    return res.status(200).json({ ok: true });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
