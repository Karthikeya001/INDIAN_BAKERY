import crypto from 'node:crypto';
import { CANONICAL_CATALOG, getLiveMenuMap } from './_menuCatalog.js';
import { verifyManualUpiPayment } from './_payments.js';
import { normalizeTableCode, signTableToken } from './_session.js';
import {
  getIstStoreStatus,
  getStoreSettings,
  getSupabase,
  isSupabaseConfigured,
  requireOwner,
} from './_supabase.js';

async function logOwnerActivity(sb, actorEmail, actionType, summary) {
  try {
    await sb.from('admin_activity_log').insert({
      actor_email: String(actorEmail || 'owner').slice(0, 120),
      action_type: String(actionType || '').slice(0, 50),
      summary: String(summary || '').slice(0, 200),
    });
  } catch {
    // Do not fail primary write if activity log table hasn't been created yet
  }
}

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
          sb.from('orders').select('*').order('created_at', { ascending: false }).limit(200),
          sb.from('customers').select('*').order('last_seen_at', { ascending: false }).limit(150),
          sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(100),
          sb
            .from('analytics_events')
            .select('event_type, product_id, table_code, created_at')
            .order('created_at', { ascending: false })
            .limit(400),
        ]);

      let offers = [];
      try {
        const { data: offerRows } = await sb
          .from('offers')
          .select('*')
          .order('updated_at', { ascending: false });
        if (Array.isArray(offerRows)) offers = offerRows;
      } catch {
        offers = [];
      }

      let activityLog = [];
      try {
        const { data: logRows } = await sb
          .from('admin_activity_log')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(35);
        if (Array.isArray(logRows)) activityLog = logRows;
      } catch {
        activityLog = [];
      }

      const safeOrders = orders || [];
      const safeEvents = events || [];

      // Compute IST today boundary + 7-day + hourly breakdown cleanly
      const istDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
      const istHourFmt = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        hour12: false,
      });
      const istShortDayFmt = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
      });
      const todayIst = istDayFmt.format(new Date());

      const dayBuckets = [];
      const dayBucketMap = new Map();
      for (let offset = 6; offset >= 0; offset--) {
        const d = new Date(Date.now() - offset * 86400000);
        const key = istDayFmt.format(d);
        const b = { dayKey: key, label: istShortDayFmt.format(d), orders: 0, revenue: 0 };
        dayBuckets.push(b);
        dayBucketMap.set(key, b);
      }

      const hourBuckets = [];
      const hourBucketMap = new Map();
      for (let h = 8; h <= 23; h++) {
        const label = h < 12 ? `${h}A` : h === 12 ? '12P' : `${h - 12}P`;
        const b = { hour: h, label, orders: 0, revenue: 0 };
        hourBuckets.push(b);
        hourBucketMap.set(h, b);
      }

      let todayOrdersCount = 0;
      let todayRevenue = 0;
      let pendingUpiCount = 0;
      let codCount = 0;
      let prepaidCount = 0;
      let egglessCount = 0;
      const itemSalesMap = {};
      const zoneCounts = {};

      for (const ord of safeOrders) {
        const created = new Date(ord.created_at);
        const ordDay = istDayFmt.format(created);
        if (ordDay === todayIst && ord.order_status !== 'cancelled') {
          todayOrdersCount += 1;
          todayRevenue += Number(ord.subtotal || 0);
        }
        if (ord.order_status !== 'cancelled') {
          const dayRow = dayBucketMap.get(ordDay);
          if (dayRow) {
            dayRow.orders += 1;
            dayRow.revenue += Number(ord.subtotal || 0);
          }
          const hNum = Number(istHourFmt.format(created));
          const hourRow = hourBucketMap.get(hNum);
          if (hourRow) {
            hourRow.orders += 1;
            hourRow.revenue += Number(ord.subtotal || 0);
          }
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
        offers,
        activityLog,
        menuItems: Array.from(liveMenu.values()).filter((it) => !it.is_deleted),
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
          salesByDay: dayBuckets,
          salesByHour: hourBuckets,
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
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) {
        return res.status(400).json({ error: 'Missing order ID.' });
      }

      const { data: existingOrder } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (!existingOrder) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      const patch = { updated_at: new Date().toISOString() };
      if (
        ['new', 'accepted', 'preparing', 'ready', 'completed', 'cancelled'].includes(
          body.orderStatus
        )
      ) {
        patch.order_status = body.orderStatus;
      }
      if (
        ['unpaid_cod', 'awaiting_upi_payment', 'pending_upi_verification', 'paid', 'rejected'].includes(
          body.paymentStatus
        )
      ) {
        if (body.paymentStatus === 'paid' && existingOrder.payment_method === 'UPI_UTR') {
          return res.status(400).json({
            error: 'Use Bank App Verification (enter both ₹ amount and UTR) to mark a UPI order paid.',
          });
        }
        patch.payment_status = body.paymentStatus;
      }

      const targetStatus = patch.order_status || existingOrder.order_status;
      const effectivePayStatus = patch.payment_status || existingOrder.payment_status;

      // Rule 11: No unpaid UPI order may cook or complete; new counter orders must be confirmed first
      if (['preparing', 'ready', 'completed'].includes(targetStatus)) {
        if (existingOrder.payment_method === 'UPI_UTR' && effectivePayStatus !== 'paid') {
          return res.status(400).json({
            error: 'Cannot cook or complete an unpaid UPI order until bank payment is verified.',
          });
        }
        if (
          existingOrder.payment_method === 'COD' &&
          existingOrder.order_status === 'new' &&
          targetStatus === 'preparing'
        ) {
          return res.status(400).json({
            error: 'Confirm this counter order before moving it to the kitchen.',
          });
        }
      }

      if (body.rejectReason !== undefined) {
        patch.reject_reason = String(body.rejectReason || '').trim().slice(0, 160);
      } else if (patch.order_status && patch.order_status !== 'cancelled') {
        patch.reject_reason = '';
      }

      let { data, error } = await sb
        .from('orders')
        .update(patch)
        .eq('id', orderId)
        .select()
        .single();

      // Graceful fallback if reject_reason column hasn't been added via supabase_upgrade_v2.sql yet
      if (error && Object.prototype.hasOwnProperty.call(patch, 'reject_reason')) {
        const { reject_reason: _omit, ...fallbackPatch } = patch;
        ({ data, error } = await sb
          .from('orders')
          .update(fallbackPatch)
          .eq('id', orderId)
          .select()
          .single());
      }

      if (error) return res.status(400).json({ error: 'Order update failed.' });

      // Recompute customer lifetime totals whenever order_status changes so cancelled orders do not stay counted
      if (patch.order_status && data?.customer_sub) {
        try {
          const { data: activeOrders } = await sb
            .from('orders')
            .select('subtotal, order_status')
            .eq('customer_sub', data.customer_sub);
          if (Array.isArray(activeOrders)) {
            const counted = activeOrders.filter((o) => o.order_status !== 'cancelled');
            const totalSpent = counted.reduce((sum, o) => sum + (Number(o.subtotal) || 0), 0);
            await sb
              .from('customers')
              .update({
                orders_count: counted.length,
                total_spent: totalSpent,
              })
              .eq('sub', data.customer_sub);
          }
        } catch {
          // Do not fail primary order status update if customer stats sync fails
        }
      }

      await logOwnerActivity(
        sb,
        owner.email,
        'update_order',
        `Order ${orderId}: ${[patch.order_status, patch.payment_status].filter(Boolean).join(' · ')}`
      );
      return res.status(200).json({ order: data });
    }

    if (action === 'verify_upi_payment') {
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) {
        return res.status(400).json({ error: 'Missing order ID.' });
      }
      const { data: existingOrder } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (!existingOrder) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      const check = verifyManualUpiPayment({
        order: existingOrder,
        enteredAmount: body.enteredAmount,
        enteredUtr: body.enteredUtr,
        actorEmail: owner.email,
      });

      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }

      let { data, error } = await sb
        .from('orders')
        .update(check.patch)
        .eq('id', orderId)
        .select()
        .single();

      // Safe fallback if v4 audit columns haven't been added via supabase_upgrade_v4.sql yet
      if (error) {
        ({ data, error } = await sb
          .from('orders')
          .update({
            payment_status: check.patch.payment_status,
            order_status: check.patch.order_status,
            updated_at: check.patch.updated_at,
          })
          .eq('id', orderId)
          .select()
          .single());
      }

      if (error) return res.status(400).json({ error: 'Could not verify UPI payment.' });

      await logOwnerActivity(
        sb,
        owner.email,
        'verify_upi_payment',
        `Verified ₹${check.patch.verified_amount} (UTR ${check.patch.verified_utr}) for ${orderId}`
      );
      return res.status(200).json({ order: data });
    }

    if (action === 'sign_table_qr') {
      const cleanTable = normalizeTableCode(body.tableCode || '');
      if (!cleanTable) {
        return res
          .status(400)
          .json({ error: 'Table code must be 1 to 10 letters, numbers, or dashes.' });
      }
      const sig = signTableToken(cleanTable);
      if (!sig) {
        return res.status(500).json({ error: 'SESSION_SECRET is missing on the server.' });
      }
      return res.status(200).json({
        tableCode: cleanTable,
        sig,
        url: `/?table=${encodeURIComponent(cleanTable)}&sig=${encodeURIComponent(sig)}`,
      });
    }

    if (action === 'upload_media') {
      const dataUrl = String(body.dataUrl || '');
      const folder = body.folder === 'offers' ? 'offers' : 'menu';
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl);
      if (!match) {
        return res.status(400).json({ error: 'Only JPG, PNG, or WebP images are allowed.' });
      }
      const mime = match[1].toLowerCase();
      const buffer = Buffer.from(match[2], 'base64');
      if (buffer.length < 100 || buffer.length > 2.5 * 1024 * 1024) {
        return res.status(400).json({ error: 'Image must be smaller than 2.5 MB.' });
      }
      const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
      const path = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

      const { data: buckets } = await sb.storage.listBuckets();
      if (!Array.isArray(buckets) || !buckets.some((b) => b.name === 'bakery-media')) {
        await sb.storage.createBucket('bakery-media', { public: true });
      }

      const { error: upErr } = await sb.storage
        .from('bakery-media')
        .upload(path, buffer, { contentType: mime, upsert: false });

      if (upErr) {
        return res.status(500).json({
          error: 'Image upload failed. Run supabase_upgrade_v2.sql or check Supabase Storage.',
        });
      }
      const { data: pub } = sb.storage.from('bakery-media').getPublicUrl(path);
      return res.status(200).json({ url: pub.publicUrl });
    }

    if (action === 'create_menu_item') {
      const name = String(body.name || '').trim().slice(0, 80);
      const category = String(body.category || '').trim().slice(0, 50) || 'Pastries & Jars';
      const price = Number(body.price);
      if (name.length < 2) {
        return res.status(400).json({ error: 'Dish name must be at least 2 characters.' });
      }
      if (!Number.isInteger(price) || price < 10 || price > 25000) {
        return res.status(400).json({ error: 'Price must be an integer between ₹10 and ₹25,000.' });
      }
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 36);
      const itemId = `custom-${slug || 'dish'}-${crypto.randomBytes(2).toString('hex')}`;
      const row = {
        id: itemId,
        name,
        category,
        group_name: category,
        description: String(body.description || '').trim().slice(0, 220),
        badge: String(body.badge || 'Fresh Counter').trim().slice(0, 30),
        image_url: String(body.imageUrl || '').trim().slice(0, 500),
        price,
        veg: body.veg !== false,
        eggless_option: Boolean(body.egglessOption),
        bestseller: Boolean(body.bestseller),
        in_stock: body.inStock !== false,
        is_featured: body.isFeatured !== false,
        is_hidden: Boolean(body.isHidden),
        is_deleted: false,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await sb.from('menu_items').insert(row).select().single();
      if (error) {
        return res.status(400).json({
          error: 'Could not add item. Run supabase_upgrade_v2.sql in Supabase first.',
        });
      }
      await logOwnerActivity(sb, owner.email, 'create_menu_item', `Added dish "${name}" (₹${price})`);
      return res.status(200).json({ item: data });
    }

    if (action === 'update_menu_item') {
      const itemId = String(body.itemId || '').slice(0, 80);
      if (!itemId) {
        return res.status(400).json({ error: 'Missing menu item ID.' });
      }
      const patch = { updated_at: new Date().toISOString() };
      if (body.name !== undefined) {
        const cleanName = String(body.name || '').trim().slice(0, 80);
        if (cleanName.length < 2) {
          return res.status(400).json({ error: 'Dish name must be at least 2 characters.' });
        }
        patch.name = cleanName;
      }
      if (body.category !== undefined) {
        const cat = String(body.category || '').trim().slice(0, 50);
        if (cat) {
          patch.category = cat;
          patch.group_name = cat;
        }
      }
      if (body.description !== undefined) {
        patch.description = String(body.description || '').trim().slice(0, 220);
      }
      if (body.badge !== undefined) {
        patch.badge = String(body.badge || '').trim().slice(0, 30);
      }
      if (body.imageUrl !== undefined) {
        patch.image_url = String(body.imageUrl || '').trim().slice(0, 500);
      }
      if (typeof body.veg === 'boolean') patch.veg = body.veg;
      if (typeof body.egglessOption === 'boolean') patch.eggless_option = body.egglessOption;
      if (typeof body.inStock === 'boolean') patch.in_stock = body.inStock;
      if (typeof body.bestseller === 'boolean') patch.bestseller = body.bestseller;
      if (typeof body.isFeatured === 'boolean') patch.is_featured = body.isFeatured;
      if (typeof body.isHidden === 'boolean') patch.is_hidden = body.isHidden;
      if (body.price !== undefined) {
        const p = Number(body.price);
        if (!Number.isInteger(p) || p < 10 || p > 25000) {
          return res.status(400).json({ error: 'Price must be an integer between ₹10 and ₹25,000.' });
        }
        patch.price = p;
      }

      // Ensure seeded items exist in DB if someone edits before first auto-seed
      if (CANONICAL_CATALOG.has(itemId)) {
        await getLiveMenuMap(sb);
      }

      let { data, error } = await sb
        .from('menu_items')
        .update(patch)
        .eq('id', itemId)
        .select()
        .single();

      if (error) {
        const legacyPatch = {};
        if ('price' in patch) legacyPatch.price = patch.price;
        if ('in_stock' in patch) legacyPatch.in_stock = patch.in_stock;
        if ('bestseller' in patch) legacyPatch.bestseller = patch.bestseller;
        if ('name' in patch) legacyPatch.name = patch.name;
        if (Object.keys(legacyPatch).length > 0) {
          legacyPatch.updated_at = patch.updated_at;
          ({ data, error } = await sb
            .from('menu_items')
            .update(legacyPatch)
            .eq('id', itemId)
            .select()
            .single());
        }
      }

      if (error) return res.status(400).json({ error: 'Menu item update failed.' });
      await logOwnerActivity(sb, owner.email, 'update_menu_item', `Updated "${data.name || itemId}"`);
      return res.status(200).json({ item: data });
    }

    if (action === 'delete_menu_item') {
      const itemId = String(body.itemId || '').slice(0, 80);
      if (!itemId) return res.status(400).json({ error: 'Missing menu item ID.' });
      if (CANONICAL_CATALOG.has(itemId)) {
        await getLiveMenuMap(sb);
      }
      const { error } = await sb
        .from('menu_items')
        .update({
          is_deleted: true,
          is_hidden: true,
          in_stock: false,
          updated_at: new Date().toISOString(),
        })
        .eq('id', itemId);
      if (error) {
        return res.status(400).json({
          error: 'Could not delete item. Run supabase_upgrade_v2.sql in Supabase first.',
        });
      }
      await logOwnerActivity(sb, owner.email, 'delete_menu_item', `Deleted menu item ${itemId}`);
      return res.status(200).json({ deletedId: itemId });
    }

    if (action === 'bulk_update_menu') {
      const rawIds = Array.isArray(body.itemIds) ? body.itemIds : [];
      const itemIds = rawIds.map((x) => String(x || '').slice(0, 80)).filter(Boolean).slice(0, 100);
      if (itemIds.length === 0) {
        return res.status(400).json({ error: 'Select at least 1 menu item first.' });
      }
      const p = body.patch || {};
      const patch = { updated_at: new Date().toISOString() };
      if (typeof p.inStock === 'boolean') patch.in_stock = p.inStock;
      if (typeof p.isHidden === 'boolean') patch.is_hidden = p.isHidden;
      if (typeof p.bestseller === 'boolean') patch.bestseller = p.bestseller;
      if (Object.keys(patch).length <= 1) {
        return res.status(400).json({ error: 'No bulk changes specified.' });
      }
      await getLiveMenuMap(sb);
      const { error } = await sb.from('menu_items').update(patch).in('id', itemIds);
      if (error) return res.status(400).json({ error: 'Bulk menu update failed.' });
      await logOwnerActivity(sb, owner.email, 'bulk_update_menu', `Bulk updated ${itemIds.length} menu items`);
      return res.status(200).json({ updatedCount: itemIds.length });
    }

    if (action === 'save_offer') {
      const kind = body.kind === 'combo' ? 'combo' : 'banner';
      const title = String(body.title || '').trim().slice(0, 80);
      if (title.length < 3) {
        return res.status(400).json({ error: 'Offer title must be at least 3 characters.' });
      }
      let price = null;
      if (kind === 'combo') {
        price = Number(body.price);
        if (!Number.isInteger(price) || price < 10 || price > 25000) {
          return res.status(400).json({ error: 'Combo price must be an integer between ₹10 and ₹25,000.' });
        }
      }
      const offerId =
        String(body.offerId || '').trim().slice(0, 60) ||
        `offer-${kind}-${crypto.randomBytes(3).toString('hex')}`;
      const row = {
        id: offerId,
        kind,
        title,
        subtitle: String(body.subtitle || '').trim().slice(0, 180),
        badge_text: String(body.badgeText || 'Offer').trim().slice(0, 30),
        price,
        veg: body.veg !== false,
        image_url: String(body.imageUrl || '').trim().slice(0, 500),
        active: body.active !== false,
        starts_at: body.startsAt ? new Date(body.startsAt).toISOString() : null,
        ends_at: body.endsAt ? new Date(body.endsAt).toISOString() : null,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await sb
        .from('offers')
        .upsert(row, { onConflict: 'id' })
        .select()
        .single();
      if (error) {
        return res.status(400).json({
          error: 'Could not save offer. Run supabase_upgrade_v2.sql in Supabase first.',
        });
      }
      await logOwnerActivity(sb, owner.email, 'save_offer', `Saved ${kind}: "${title}"`);
      return res.status(200).json({ offer: data });
    }

    if (action === 'delete_offer') {
      const offerId = String(body.offerId || '').trim().slice(0, 60);
      if (!offerId) return res.status(400).json({ error: 'Missing offer ID.' });
      const { error } = await sb.from('offers').delete().eq('id', offerId);
      if (error) return res.status(400).json({ error: 'Could not delete offer.' });
      await logOwnerActivity(sb, owner.email, 'delete_offer', `Deleted offer ${offerId}`);
      return res.status(200).json({ deletedId: offerId });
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
      await logOwnerActivity(
        sb,
        owner.email,
        'update_customer',
        `Updated customer ${data.name || sub}`
      );
      return res.status(200).json({ customer: data });
    }

    if (action === 'resolve_feedback') {
      const feedbackId = String(body.feedbackId || '').slice(0, 80);
      const patch = {};
      if (typeof body.resolved === 'boolean') patch.resolved = body.resolved;
      if (typeof body.isRead === 'boolean') patch.is_read = body.isRead;
      if (Object.keys(patch).length === 0) patch.resolved = true;

      let { data, error } = await sb
        .from('feedback')
        .update(patch)
        .eq('id', feedbackId)
        .select()
        .single();
      if (error && 'is_read' in patch && 'resolved' in patch) {
        ({ data, error } = await sb
          .from('feedback')
          .update({ resolved: patch.resolved })
          .eq('id', feedbackId)
          .select()
          .single());
      } else if (error && 'is_read' in patch && !('resolved' in patch)) {
        return res.status(400).json({
          error: 'Run supabase_upgrade_v2.sql to enable feedback read tracking.',
        });
      }
      if (error) return res.status(400).json({ error: 'Feedback update failed.' });
      await logOwnerActivity(
        sb,
        owner.email,
        'resolve_feedback',
        `Updated feedback ${feedbackId.slice(0, 8)}`
      );
      return res.status(200).json({ feedback: data });
    }

    if (action === 'update_settings') {
      const currentSettings = await getStoreSettings(sb);
      const patch = { updated_at: new Date().toISOString() };
      if (['auto', 'open', 'closed'].includes(body.manualOpenOverride)) {
        patch.manual_open_override = body.manualOpenOverride;
      }
      if (typeof body.deliveryEnabled === 'boolean') {
        patch.delivery_enabled = body.deliveryEnabled;
      }
      let nextCod = null;
      let nextPrepay = null;
      if (body.codRadiusKm !== undefined) {
        const r = Number(body.codRadiusKm);
        if (!Number.isFinite(r) || r < 0.5 || r > 25) {
          return res.status(400).json({ error: 'COD radius must be between 0.5 and 25 km.' });
        }
        nextCod = r;
        patch.cod_radius_km = r;
      }
      if (body.prepayRadiusKm !== undefined) {
        const r = Number(body.prepayRadiusKm);
        if (!Number.isFinite(r) || r < 1 || r > 50) {
          return res.status(400).json({ error: 'Prepay radius must be between 1 and 50 km.' });
        }
        nextPrepay = r;
        patch.prepay_radius_km = r;
      }
      const effectiveCod = nextCod ?? Number(currentSettings.cod_radius_km ?? 5);
      const effectivePrepay = nextPrepay ?? Number(currentSettings.prepay_radius_km ?? 15);
      if (effectiveCod > effectivePrepay) {
        return res
          .status(400)
          .json({ error: 'COD radius cannot exceed the max Prepay delivery radius.' });
      }
      if (body.shopLat !== undefined && body.shopLng !== undefined) {
        const lat = Number(body.shopLat);
        const lng = Number(body.shopLng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
          return res.status(400).json({ error: 'Invalid shop latitude/longitude coordinates.' });
        }
        patch.shop_lat = lat;
        patch.shop_lng = lng;
      }
      if (body.upiId !== undefined) {
        const cleanUpi = String(body.upiId || '').trim().slice(0, 80);
        if (cleanUpi && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(cleanUpi)) {
          return res.status(400).json({ error: 'Invalid UPI ID format (expected e.g. name@ybl).' });
        }
        patch.upi_id = cleanUpi;
      }
      if (body.upiName !== undefined) {
        patch.upi_name = String(body.upiName || '').trim().slice(0, 60);
      }
      if (body.fssaiNumber !== undefined) {
        const cleanFssai = String(body.fssaiNumber || '').replace(/\s+/g, '').slice(0, 30);
        if (cleanFssai && !/^\d{14}$/.test(cleanFssai)) {
          return res
            .status(400)
            .json({ error: 'FSSAI number must be 14 digits (e.g. 13624011000123).' });
        }
        patch.fssai_number = cleanFssai;
      }
      if (body.customCakeAdvancePct !== undefined) {
        const pct = Number(body.customCakeAdvancePct);
        if (!Number.isInteger(pct) || pct < 10 || pct > 100) {
          return res.status(400).json({ error: 'Custom cake advance must be between 10% and 100%.' });
        }
        patch.custom_cake_advance_pct = pct;
      }
      if (body.shopName !== undefined) {
        const sn = String(body.shopName || '').trim().slice(0, 60);
        if (sn.length < 2) return res.status(400).json({ error: 'Shop name is too short.' });
        patch.shop_name = sn;
      }
      if (body.shopTagline !== undefined) {
        patch.shop_tagline = String(body.shopTagline || '').trim().slice(0, 100);
      }
      if (body.heroHeadline !== undefined) {
        patch.hero_headline = String(body.heroHeadline || '').trim().slice(0, 260);
      }
      if (body.shopAddress !== undefined) {
        patch.shop_address = String(body.shopAddress || '').trim().slice(0, 220);
      }
      if (body.shortAddress !== undefined) {
        patch.short_address = String(body.shortAddress || '').trim().slice(0, 100);
      }
      if (body.hoursCounter !== undefined) {
        patch.hours_counter = String(body.hoursCounter || '').trim().slice(0, 80);
      }
      if (body.hoursDelivery !== undefined) {
        patch.hours_delivery = String(body.hoursDelivery || '').trim().slice(0, 80);
      }
      if (body.whatsappNumber !== undefined) {
        const digits = String(body.whatsappNumber || '').replace(/\D/g, '');
        const cleanWa =
          digits.length === 10
            ? `91${digits}`
            : digits.length === 12 && digits.startsWith('91')
              ? digits
              : null;
        if (!cleanWa || !/^91[6-9]\d{9}$/.test(cleanWa)) {
          return res.status(400).json({
            error: 'WhatsApp number must be a valid 10-digit Indian mobile number (e.g. 9666669169 or 919666669169).',
          });
        }
        patch.whatsapp_number = cleanWa;
      }
      if (body.phoneDisplay !== undefined) {
        const pd = String(body.phoneDisplay || '').trim().slice(0, 30);
        const pdDigits = pd.replace(/\D/g, '');
        if (pdDigits.length < 10 || pdDigits.length > 13) {
          return res.status(400).json({
            error: 'Call phone number must contain a valid 10-digit phone number.',
          });
        }
        patch.phone_display = pd;
      }

      const { data, error } = await sb
        .from('bakery_settings')
        .update(patch)
        .eq('id', 1)
        .select()
        .single();
      if (error) {
        return res.status(400).json({
          error: 'Settings update failed. Make sure you ran the latest supabase_upgrade_v2.sql in Supabase.',
        });
      }
      const changeSummary = patch.manual_open_override
        ? `Shop switch set to ${patch.manual_open_override}`
        : patch.delivery_enabled !== undefined
          ? `Delivery ${patch.delivery_enabled ? 'ON' : 'PAUSED'}`
          : patch.whatsapp_number
            ? `Updated store & contact settings (WA: ${patch.whatsapp_number})`
            : 'Updated store settings';
      await logOwnerActivity(sb, owner.email, 'update_settings', changeSummary);
      return res.status(200).json({ settings: data });
    }

    return res.status(400).json({ error: 'Unknown admin action.' });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
