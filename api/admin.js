import crypto from 'node:crypto';
import { CANONICAL_CATALOG, getLiveMenuMap } from './_menuCatalog.js';
import { getExpectedPaymentAmount, recordCashPayment, verifyManualUpiPayment } from './_payments.js';
import {
  getPublicVapidKey,
  isPushConfigured,
  sendPushNotificationToApps,
} from './_push.js';
import { normalizeTableCode, signTableToken } from './_session.js';
import {
  bumpSessionControl,
  getIstStoreStatus,
  getStoreSettingsStrict,
  getSupabase,
  isOwnerEmail,
  isSupabaseConfigured,
  requireAdminActor,
} from './_supabase.js';

const VALID_ORDER_TRANSITIONS = {
  new: new Set(['accepted', 'cancelled']),
  accepted: new Set(['preparing', 'ready', 'cancelled']),
  preparing: new Set(['ready', 'cancelled']),
  ready: new Set(['completed', 'cancelled']),
  completed: new Set([]),
  cancelled: new Set([]),
};

const OWNER_ONLY_MENU_FIELDS = [
  'name',
  'category',
  'description',
  'badge',
  'imageUrl',
  'veg',
  'egglessOption',
  'bestseller',
  'isFeatured',
  'isHidden',
  'price',
];

function getReceivedMoneyAmount(ord) {
  if (!ord || ord.order_status === 'cancelled' || ord.payment_status !== 'paid') return 0;
  const ver = Number(ord.verified_amount);
  if (Number.isFinite(ver) && ver > 0) return Math.round(ver);
  if (ord.payment_method === 'UPI_UTR') return getExpectedPaymentAmount(ord);
  return Math.max(0, Math.round(Number(ord.subtotal || 0)));
}

async function logAdminActivity(
  sb,
  { actor, actionType, targetId = '', oldValues = null, newValues = null, summary = '' }
) {
  const row = {
    actor_email: String(actor?.email || 'owner').slice(0, 120),
    actor_role: String(actor?.role || 'owner').slice(0, 20),
    action_type: String(actionType || '').slice(0, 50),
    target_id: String(targetId || '').slice(0, 80),
    old_values: oldValues,
    new_values: newValues,
    summary: String(summary || '').slice(0, 240),
  };
  try {
    const { error } = await sb.from('admin_activity_log').insert(row);
    if (error) {
      await sb.from('admin_activity_log').insert({
        actor_email: row.actor_email,
        action_type: row.action_type,
        summary: row.summary,
      });
    }
  } catch {
    // Do not fail primary write if activity log table hasn't been created yet
  }
}

async function createOwnerAlert(
  sb,
  { alertType, severity = 'high', title, detail = '', actorEmail = '', oldValue = '', newValue = '' }
) {
  const payload = {
    alert_type: String(alertType || 'security').slice(0, 50),
    severity: ['info', 'medium', 'high', 'critical'].includes(severity) ? severity : 'high',
    title: String(title || '').slice(0, 140),
    detail: String(detail || '').slice(0, 300),
    actor_email: String(actorEmail || '').slice(0, 120),
    old_value: String(oldValue || '').slice(0, 160),
    new_value: String(newValue || '').slice(0, 160),
    acknowledged: false,
  };
  try {
    await sb.from('owner_alerts').insert(payload);
  } catch {
    // Ignore if owner_alerts table hasn't been created yet
  }
  const hookUrl = (process.env.OWNER_ALERT_WEBHOOK_URL || '').trim();
  if (hookUrl) {
    try {
      await fetch(hookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, timestamp: new Date().toISOString() }),
      });
    } catch {
      // Do not fail primary request if external webhook fails
    }
  }
}

function mergePendingAndRecentOrders(pendingRows = [], recentRows = []) {
  const map = new Map();
  for (const row of pendingRows || []) {
    if (row?.id) map.set(row.id, row);
  }
  for (const row of recentRows || []) {
    if (row?.id && !map.has(row.id)) map.set(row.id, row);
  }
  return Array.from(map.values()).sort((a, b) => {
    const ta = new Date(a.created_at || 0).getTime();
    const tb = new Date(b.created_at || 0).getTime();
    return tb - ta;
  });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const actor = await requireAdminActor(req, res);
  if (!actor) return;

  const sb = getSupabase();
  if (!sb) {
    return res.status(200).json({
      supabaseConfigured: isSupabaseConfigured(),
      role: actor.role,
      owner: actor.isOwner ? actor : null,
      actor,
      error: 'Connect SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel to enable live Admin sync.',
    });
  }

  if (req.method === 'GET') {
    try {
      const { settings, error: settingsErr } = await getStoreSettingsStrict(sb);
      if (settingsErr || !settings) {
        const detail = settingsErr?.message ? ` (${settingsErr.message})` : '';
        return res.status(503).json({
          error: `Could not read bakery database settings${detail}. Ordering is paused.`,
          dbUnavailable: true,
        });
      }

      const status = getIstStoreStatus(settings);
      const liveMenu = await getLiveMenuMap(sb);
      const isOwner = actor.role === 'owner';

      const sevenDaysAgoIso = new Date(Date.now() - 7 * 86400000).toISOString();
      const [
        { data: pendingOrders },
        { data: recentOrders },
        { data: weekOrders },
        customersRes,
        feedbackRes,
        eventsRes,
      ] = await Promise.all([
        // Never hide old pending, active, or refund_due orders behind the 200-order cap
        sb
          .from('orders')
          .select('*')
          .or(
            'order_status.in.(new,accepted,preparing,ready),payment_status.in.(awaiting_upi_payment,pending_upi_verification,refund_due)'
          )
          .order('created_at', { ascending: false }),
        sb.from('orders').select('*').order('created_at', { ascending: false }).limit(200),
        sb
          .from('orders')
          .select('*')
          .gte('created_at', sevenDaysAgoIso)
          .order('created_at', { ascending: false }),
        isOwner
          ? sb.from('customers').select('*').order('last_seen_at', { ascending: false }).limit(150)
          : Promise.resolve({ data: [] }),
        isOwner
          ? sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(100)
          : Promise.resolve({ data: [] }),
        isOwner
          ? sb
              .from('analytics_events')
              .select('event_type, product_id, table_code, created_at')
              .order('created_at', { ascending: false })
              .limit(400)
          : Promise.resolve({ data: [] }),
      ]);

      const safeOrders = mergePendingAndRecentOrders(pendingOrders, recentOrders);
      const telemetryOrders = mergePendingAndRecentOrders(safeOrders, weekOrders);
      const safeEvents = eventsRes?.data || [];
      const customers = customersRes?.data || [];
      const feedback = feedbackRes?.data || [];

      let offers = [];
      let activityLog = [];
      let staffMembers = [];
      let ownerAlerts = [];

      if (isOwner) {
        try {
          const { data: offerRows } = await sb
            .from('offers')
            .select('*')
            .order('updated_at', { ascending: false });
          if (Array.isArray(offerRows)) offers = offerRows;
        } catch {
          offers = [];
        }

        try {
          const { data: logRows } = await sb
            .from('admin_activity_log')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(40);
          if (Array.isArray(logRows)) activityLog = logRows;
        } catch {
          activityLog = [];
        }

        try {
          const { data: staffRows } = await sb
            .from('staff_members')
            .select('*')
            .order('created_at', { ascending: false });
          if (Array.isArray(staffRows)) staffMembers = staffRows;
        } catch {
          staffMembers = [];
        }

        try {
          const { data: alertRows } = await sb
            .from('owner_alerts')
            .select('*')
            .eq('acknowledged', false)
            .order('created_at', { ascending: false })
            .limit(15);
          if (Array.isArray(alertRows)) ownerAlerts = alertRows;
        } catch {
          ownerAlerts = [];
        }
      }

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
      let refundDueCount = 0;
      let codCount = 0;
      let prepaidCount = 0;
      let egglessCount = 0;
      const itemSalesMap = {};
      const zoneCounts = {};

      for (const ord of telemetryOrders) {
        const created = new Date(ord.created_at);
        const ordDay = istDayFmt.format(created);
        // Revenue strictly counts money actually received (verified paid, not cancelled/refunded)
        const receivedMoney = getReceivedMoneyAmount(ord);

        if (ordDay === todayIst && ord.order_status !== 'cancelled') {
          todayOrdersCount += 1;
          todayRevenue += receivedMoney;
        }
        if (ord.order_status !== 'cancelled') {
          const dayRow = dayBucketMap.get(ordDay);
          if (dayRow) {
            dayRow.orders += 1;
            dayRow.revenue += receivedMoney;
          }
          const hNum = Number(istHourFmt.format(created));
          const hourRow = hourBucketMap.get(hNum);
          if (hourRow) {
            hourRow.orders += 1;
            hourRow.revenue += receivedMoney;
          }
        }
        if (ord.payment_status === 'pending_upi_verification') pendingUpiCount += 1;
        if (ord.payment_status === 'refund_due') refundDueCount += 1;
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

      const visibleSettings = isOwner
        ? settings
        : {
            shop_name: settings.shop_name,
            manual_open_override: settings.manual_open_override,
            delivery_enabled: settings.delivery_enabled,
            last_counter_heartbeat_at: settings.last_counter_heartbeat_at,
            fresh_batch_label: settings.fresh_batch_label || '',
            fresh_batch_until: settings.fresh_batch_until || null,
            saved_table_qrs: Array.isArray(settings.saved_table_qrs) ? settings.saved_table_qrs : [],
            table_qr_epoch: Number(settings.table_qr_epoch || 1),
          };

      const todayMmdd = todayIst.slice(5); // MM-DD
      let todaysBirthdays = [];
      try {
        const { data: bdRows } = await sb
          .from('customers')
          .select('sub, name, phone, birthday_mmdd, birthday_opt_in, is_blocked')
          .eq('birthday_opt_in', true)
          .eq('is_blocked', false);
        todaysBirthdays = (bdRows || [])
          .filter((r) => String(r.birthday_mmdd || '').trim() === todayMmdd)
          .map((r) => ({
            sub: r.sub,
            name: r.name,
            phone: r.phone || '',
            birthday_mmdd: r.birthday_mmdd,
          }));
      } catch {
        todaysBirthdays = [];
      }

      return res.status(200).json({
        supabaseConfigured: true,
        lastSyncAt: new Date().toISOString(),
        role: actor.role,
        actor,
        owner: isOwner ? actor : null,
        pushMeta: {
          configured: isPushConfigured(),
          publicKey: getPublicVapidKey(),
        },
        closingSummaryStatus: isOwner
          ? {
              todayIst,
              lastSentDate: settings.last_closing_summary_date || '',
              lastSentAt: settings.last_closing_summary_sent_at || null,
              alreadySentToday: String(settings.last_closing_summary_date || '') === todayIst,
            }
          : null,
        settings: visibleSettings,
        status,
        orders: safeOrders,
        customers,
        todaysBirthdays,
        feedback,
        offers,
        activityLog,
        staffMembers,
        ownerAlerts,
        menuItems: Array.from(liveMenu.values()).filter((it) => !it.is_deleted),
        telemetry: {
          todayOrdersCount,
          todayRevenue,
          pendingUpiCount,
          refundDueCount,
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
    const isOwner = actor.role === 'owner';

    const STAFF_ALLOWED_ACTIONS = new Set([
      'heartbeat',
      'subscribe_push',
      'unsubscribe_push',
      'set_fresh_batch',
      'notify_customer_order',
      'update_order',
      'verify_upi_payment',
      'reject_upi_payment',
      'record_cash_payment',
      'update_menu_item',
      'bulk_update_menu',
    ]);

    if (!isOwner && !STAFF_ALLOWED_ACTIONS.has(action)) {
      return res.status(403).json({
        error: 'Forbidden: Staff accounts can manage orders, payments, and sold-out stock only.',
      });
    }

    if (action === 'subscribe_push') {
      const sub = body.subscription || {};
      const endpoint = String(sub.endpoint || '').trim();
      const p256dh = String(sub.keys?.p256dh || '').trim();
      const auth = String(sub.keys?.auth || '').trim();
      if (!endpoint.startsWith('https://') || !p256dh || !auth) {
        return res.status(400).json({ error: 'Invalid push subscription payload.' });
      }
      const requestedKind = body.appKind === 'owner' ? 'owner' : 'counter';
      if (!isOwner && requestedKind === 'owner') {
        return res.status(403).json({ error: 'Staff cannot subscribe to Owner alerts.' });
      }
      const nowIso = new Date().toISOString();
      const { data, error } = await sb
        .from('push_subscriptions')
        .upsert(
          {
            endpoint: endpoint.slice(0, 500),
            p256dh: p256dh.slice(0, 300),
            auth: auth.slice(0, 200),
            actor_email: actor.email,
            actor_role: actor.role,
            app_kind: isOwner ? requestedKind : 'counter',
            user_agent: String(req.headers?.['user-agent'] || '').slice(0, 240),
            active: true,
            updated_at: nowIso,
          },
          { onConflict: 'endpoint' }
        )
        .select()
        .single();
      if (error) {
        return res.status(400).json({
          error: 'Could not save push subscription. Ensure supabase_upgrade_v7.sql has been run.',
        });
      }
      return res.status(200).json({ ok: true, subscription: data });
    }

    if (action === 'unsubscribe_push') {
      const endpoint = String(body.endpoint || '').trim();
      if (!endpoint) return res.status(400).json({ error: 'Missing endpoint.' });
      await sb
        .from('push_subscriptions')
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq('endpoint', endpoint)
        .eq('actor_email', actor.email);
      return res.status(200).json({ ok: true });
    }

    if (action === 'heartbeat') {
      if (body.appKind !== 'counter') {
        return res.status(403).json({
          error: 'Forbidden: Only the IB Counter app (/counter) may send counter heartbeats.',
        });
      }
      const heartbeatAt = new Date().toISOString();
      const { error } = await sb
        .from('bakery_settings')
        .update({
          last_counter_heartbeat_at: heartbeatAt,
          counter_heartbeat_actor: actor.email,
        })
        .eq('id', 1);
      if (error) {
        return res.status(503).json({ error: 'Counter heartbeat failed to reach database.' });
      }
      return res.status(200).json({ ok: true, heartbeatAt });
    }

    if (action === 'update_order') {
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) {
        return res.status(400).json({ error: 'Missing order ID.' });
      }

      const { data: existingOrder, error: orderReadErr } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (orderReadErr) {
        return res.status(503).json({
          error: 'Database unavailable while loading order.',
          dbUnavailable: true,
        });
      }
      if (!existingOrder) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      const patch = { updated_at: new Date().toISOString() };
      const requestedStatus = body.orderStatus !== undefined ? String(body.orderStatus).trim() : null;
      if (requestedStatus !== null) {
        if (!['new', 'accepted', 'preparing', 'ready', 'completed', 'cancelled'].includes(requestedStatus)) {
          return res.status(400).json({ error: 'Invalid order status value.' });
        }
        if (requestedStatus !== existingOrder.order_status) {
          const allowedNext = VALID_ORDER_TRANSITIONS[existingOrder.order_status] || new Set();
          if (!allowedNext.has(requestedStatus)) {
            return res.status(400).json({
              error: `Invalid status step: cannot move from "${existingOrder.order_status}" to "${requestedStatus}".`,
            });
          }
          patch.order_status = requestedStatus;
        }
      }

      if (body.paymentStatus !== undefined) {
        return res.status(403).json({
          error: 'Direct payment_status edits are blocked. Use Bank Verify, Reject UPI, Cash Received, Mark Refunded, or Cancel.',
        });
      }

      const targetStatus = patch.order_status || existingOrder.order_status;
      const effectivePayStatus = existingOrder.payment_status;

      // Rejected payments can never enter the kitchen or progress forward
      if (
        effectivePayStatus === 'rejected' &&
        ['accepted', 'preparing', 'ready', 'completed'].includes(targetStatus)
      ) {
        return res.status(400).json({
          error: 'Orders with a rejected payment cannot move to the kitchen.',
        });
      }

      if (['accepted', 'preparing'].includes(targetStatus) && existingOrder.order_mode !== 'Custom Cake') {
        try {
          const liveMenu = await getLiveMenuMap(sb);
          const soldOutNames = (existingOrder.items || [])
            .map((it) => {
              const live = liveMenu.get(it.id);
              return !live || !live.in_stock || live.is_deleted || live.is_hidden
                ? live?.name || it.name || it.id
                : null;
            })
            .filter(Boolean);
          if (soldOutNames.length > 0) {
            return res.status(409).json({
              error: `Cannot move to kitchen: ${soldOutNames.join(', ')} marked Sold Out.`,
              soldOutItems: soldOutNames,
            });
          }
        } catch {
          return res.status(503).json({
            error: 'Live menu unavailable while checking stock.',
            dbUnavailable: true,
          });
        }
      }

      if (['preparing', 'ready', 'completed'].includes(targetStatus)) {
        if (existingOrder.payment_method === 'UPI_UTR' && effectivePayStatus !== 'paid') {
          return res.status(400).json({
            error: 'Cannot cook or complete an unpaid UPI order until bank payment is verified.',
          });
        }
      }

      if (targetStatus === 'completed') {
        const paidTotal = Number(existingOrder.verified_amount || 0);
        const subtotalTotal = Number(existingOrder.subtotal || 0);
        if (effectivePayStatus !== 'paid' || paidTotal < subtotalTotal) {
          return res.status(400).json({
            error:
              effectivePayStatus === 'paid'
                ? `Cannot complete order: only ₹${paidTotal} of ₹${subtotalTotal} total has been received. Record the remaining ₹${Math.max(
                    0,
                    subtotalTotal - paidTotal
                  )} cash first.`
                : 'Order cannot be completed until full payment or cash received is recorded.',
          });
        }
      }

      if (targetStatus === 'cancelled') {
        const reason = String(body.rejectReason || existingOrder.reject_reason || '').trim().slice(0, 160);
        if (reason.length < 3) {
          return res.status(400).json({ error: 'Cancelling an order requires a clear reason.' });
        }
        const { data: rpcCancel, error: cancelRpcErr } = await sb.rpc('cancel_order_atomic', {
          p_order_id: orderId,
          p_reject_reason: reason,
          p_actor_email: actor.email,
          p_actor_role: actor.role,
        });
        if (cancelRpcErr || !rpcCancel) {
          return res.status(500).json({
            error: 'Atomic order cancel failed. Ensure supabase_upgrade_v10.sql has been run.',
          });
        }
        if (rpcCancel.status === 'error' || rpcCancel.status === 'conflict') {
          return res.status(Number(rpcCancel.code || 400)).json({ error: rpcCancel.error });
        }
        return res.status(200).json({
          order: rpcCancel.order,
          refundReviewFlagged: Boolean(rpcCancel.refundReviewFlagged),
        });
      }

      if (body.rejectReason !== undefined) {
        patch.reject_reason = String(body.rejectReason || '').trim().slice(0, 160);
      }

      let { data, error } = await sb
        .from('orders')
        .update(patch)
        .eq('id', orderId)
        .eq('order_status', existingOrder.order_status)
        .select()
        .single();

      if (error?.code === 'PGRST116') {
        return res.status(409).json({ error: 'Order was already updated by another tap — refreshing.' });
      }
      if (error && Object.prototype.hasOwnProperty.call(patch, 'reject_reason')) {
        const { reject_reason: _omit, ...fallbackPatch } = patch;
        ({ data, error } = await sb
          .from('orders')
          .update(fallbackPatch)
          .eq('id', orderId)
          .eq('order_status', existingOrder.order_status)
          .select()
          .single());
        if (error?.code === 'PGRST116') {
          return res.status(409).json({ error: 'Order was already updated by another tap — refreshing.' });
        }
      }

      if (error || !data) return res.status(400).json({ error: 'Order update failed.' });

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
          // Do not fail order update if stats sync fails
        }
      }

      await logAdminActivity(sb, {
        actor,
        actionType: 'update_order',
        targetId: orderId,
        oldValues: {
          order_status: existingOrder.order_status,
          payment_status: existingOrder.payment_status,
        },
        newValues: {
          order_status: data.order_status,
          payment_status: data.payment_status,
          ...(patch.reject_reason ? { reject_reason: patch.reject_reason } : {}),
        },
        summary: `Order ${orderId}: ${existingOrder.order_status} → ${data.order_status}${
          data.payment_status !== existingOrder.payment_status
            ? ` (${existingOrder.payment_status} → ${data.payment_status})`
            : ''
        }`,
      });
      return res.status(200).json({ order: data });
    }

    if (action === 'verify_upi_payment') {
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) return res.status(400).json({ error: 'Missing order ID.' });

      const { data: existingOrder, error: orderReadErr } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (orderReadErr) {
        return res.status(503).json({
          error: 'Database unavailable while loading order.',
          dbUnavailable: true,
        });
      }
      if (!existingOrder) return res.status(404).json({ error: 'Order not found.' });

      const check = verifyManualUpiPayment({
        order: existingOrder,
        enteredAmount: body.enteredAmount,
        enteredUtr: body.enteredUtr,
        actorEmail: actor.email,
      });

      if (!check.ok) return res.status(400).json({ error: check.error });

      // Check whether any item sold out while the customer was paying via UPI
      let soldOutNames = [];
      if (existingOrder.order_mode !== 'Custom Cake' && Array.isArray(existingOrder.items)) {
        try {
          const liveMenu = await getLiveMenuMap(sb);
          for (const it of existingOrder.items) {
            const live = liveMenu.get(it.id);
            if (!live || !live.in_stock || live.is_deleted || live.is_hidden) {
              soldOutNames.push(live?.name || it.name || it.id);
            }
          }
        } catch {
          return res.status(503).json({
            error: 'Live menu unavailable while verifying stock.',
            dbUnavailable: true,
          });
        }
      }

      const { data: rpcVerify, error: verifyRpcErr } = await sb.rpc('verify_upi_payment_atomic', {
        p_order_id: orderId,
        p_entered_amount: Math.round(Number(body.enteredAmount)),
        p_entered_utr: String(body.enteredUtr || ''),
        p_actor_email: actor.email,
        p_actor_role: actor.role,
        p_sold_out_items: soldOutNames,
      });

      if (verifyRpcErr || !rpcVerify) {
        return res.status(500).json({
          error: 'Atomic UPI verification failed. Ensure supabase_upgrade_v10.sql has been run.',
        });
      }
      if (rpcVerify.status === 'error' || rpcVerify.status === 'conflict') {
        return res.status(Number(rpcVerify.code || 400)).json({ error: rpcVerify.error });
      }
      return res.status(200).json({
        order: rpcVerify.order,
        soldOutRefundDue: Boolean(rpcVerify.soldOutRefundDue),
        soldOutItems: soldOutNames,
      });
    }

    if (action === 'reject_upi_payment') {
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) return res.status(400).json({ error: 'Missing order ID.' });
      const reason = String(body.rejectReason || '').trim().slice(0, 160);
      if (reason.length < 3) {
        return res.status(400).json({ error: 'Declining a UPI payment requires a reason.' });
      }

      const { data: existingOrder, error: orderReadErr } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (orderReadErr) {
        return res.status(503).json({ error: 'Database unavailable while loading order.', dbUnavailable: true });
      }
      if (!existingOrder) return res.status(404).json({ error: 'Order not found.' });
      if (existingOrder.payment_method !== 'UPI_UTR') {
        return res.status(400).json({ error: 'Only UPI orders can use reject_upi_payment.' });
      }
      if (
        existingOrder.payment_status === 'paid' ||
        Number(existingOrder.verified_amount || 0) > 0 ||
        existingOrder.payment_status === 'refund_due'
      ) {
        return res.status(400).json({
          error: 'Order already has verified money on file — cancel with refund review instead.',
        });
      }

      const { data, error } = await sb
        .from('orders')
        .update({
          order_status: 'cancelled',
          payment_status: 'rejected',
          reject_reason: reason,
          updated_at: new Date().toISOString(),
        })
        .eq('id', orderId)
        .eq('order_status', existingOrder.order_status)
        .select()
        .single();

      if (error?.code === 'PGRST116') {
        return res.status(409).json({ error: 'Order already updated by another tap.' });
      }
      if (error || !data) return res.status(400).json({ error: 'Could not reject UPI payment.' });

      if (existingOrder.upi_utr) {
        await createOwnerAlert(sb, {
          alertType: 'upi_payment_rejected',
          severity: 'medium',
          title: `UPI UTR Declined · ${orderId}`,
          detail: `${actor.email} declined UTR ${existingOrder.upi_utr}: ${reason}`,
          actorEmail: actor.email,
          oldValue: existingOrder.payment_status,
          newValue: 'rejected',
        });
      }

      await logAdminActivity(sb, {
        actor,
        actionType: 'reject_upi_payment',
        targetId: orderId,
        oldValues: { order_status: existingOrder.order_status, payment_status: existingOrder.payment_status },
        newValues: { order_status: 'cancelled', payment_status: 'rejected', reject_reason: reason },
        summary: `Declined UPI for ${orderId}: ${reason}`,
      });
      return res.status(200).json({ order: data });
    }

    if (action === 'record_cash_payment') {
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) return res.status(400).json({ error: 'Missing order ID.' });

      const { data: existingOrder, error: orderReadErr } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();

      if (orderReadErr) {
        return res.status(503).json({
          error: 'Database unavailable while loading order.',
          dbUnavailable: true,
        });
      }
      if (!existingOrder) return res.status(404).json({ error: 'Order not found.' });

      const cashCheck = recordCashPayment({
        order: existingOrder,
        enteredAmount: body.enteredAmount,
        actorEmail: actor.email,
      });
      if (!cashCheck.ok) return res.status(400).json({ error: cashCheck.error });

      const { data: rpcCash, error: cashRpcErr } = await sb.rpc('record_cash_payment_atomic', {
        p_order_id: orderId,
        p_entered_amount: Math.round(Number(body.enteredAmount)),
        p_actor_email: actor.email,
        p_actor_role: actor.role,
      });
      if (cashRpcErr || !rpcCash) {
        return res.status(500).json({
          error: 'Atomic cash recording failed. Ensure supabase_upgrade_v10.sql has been run.',
        });
      }
      if (rpcCash.status === 'error' || rpcCash.status === 'conflict') {
        return res.status(Number(rpcCash.code || 400)).json({ error: rpcCash.error });
      }
      return res.status(200).json({ order: rpcCash.order });
    }

    if (action === 'mark_refunded') {
      if (!isOwner) return res.status(403).json({ error: 'Only Owner can mark a refund sent.' });
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) return res.status(400).json({ error: 'Missing order ID.' });

      const { data: existingOrder } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();
      if (!existingOrder || existingOrder.payment_status !== 'refund_due') {
        return res.status(400).json({ error: 'Only orders with "refund_due" can be marked refunded.' });
      }

      const nowIso = new Date().toISOString();
      let { data, error } = await sb
        .from('orders')
        .update({
          payment_status: 'refunded',
          refund_marked_at: nowIso,
          refund_by: actor.email,
          updated_at: nowIso,
        })
        .eq('id', orderId)
        .select()
        .single();

      if (error) {
        ({ data, error } = await sb
          .from('orders')
          .update({ payment_status: 'refunded', updated_at: nowIso })
          .eq('id', orderId)
          .select()
          .single());
      }
      if (error) return res.status(400).json({ error: 'Could not mark order refunded.' });

      await logAdminActivity(sb, {
        actor,
        actionType: 'mark_refunded',
        targetId: orderId,
        oldValues: { payment_status: 'refund_due' },
        newValues: { payment_status: 'refunded' },
        summary: `Marked refund sent for ${orderId}`,
      });
      return res.status(200).json({ order: data });
    }

    if (action === 'update_menu_item') {
      const itemId = String(body.itemId || '').slice(0, 80);
      if (!itemId) {
        return res.status(400).json({ error: 'Missing menu item ID.' });
      }

      if (!isOwner) {
        const hasRestricted = OWNER_ONLY_MENU_FIELDS.some((k) => body[k] !== undefined);
        if (hasRestricted || typeof body.inStock !== 'boolean') {
          return res.status(403).json({
            error: 'Forbidden: Staff can only mark menu items Sold Out or In Stock.',
          });
        }
      }

      if (CANONICAL_CATALOG.has(itemId)) {
        await getLiveMenuMap(sb);
      }

      const { data: beforeItem } = await sb
        .from('menu_items')
        .select('*')
        .eq('id', itemId)
        .maybeSingle();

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
        if (!Number.isInteger(p) || p < 1 || p > 25000) {
          return res.status(400).json({ error: 'Price must be an integer between ₹1 and ₹25,000.' });
        }
        patch.price = p;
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

      const oldVals = {};
      const newVals = {};
      for (const k of ['price', 'in_stock', 'name', 'is_hidden', 'bestseller']) {
        if (k in patch) {
          oldVals[k] = beforeItem?.[k] ?? null;
          newVals[k] = data?.[k] ?? patch[k];
        }
      }

      await logAdminActivity(sb, {
        actor,
        actionType: 'update_menu_item',
        targetId: itemId,
        oldValues: oldVals,
        newValues: newVals,
        summary: `Updated "${data.name || itemId}"`,
      });
      return res.status(200).json({ item: data });
    }

    if (action === 'bulk_update_menu') {
      const rawIds = Array.isArray(body.itemIds) ? body.itemIds : [];
      const itemIds = rawIds.map((x) => String(x || '').slice(0, 80)).filter(Boolean).slice(0, 100);
      if (itemIds.length === 0) {
        return res.status(400).json({ error: 'Select at least 1 menu item first.' });
      }
      const p = body.patch || {};
      if (!isOwner && (p.isHidden !== undefined || p.bestseller !== undefined || typeof p.inStock !== 'boolean')) {
        return res.status(403).json({
          error: 'Forbidden: Staff bulk actions are limited to In Stock / Sold Out.',
        });
      }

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

      if (patch.in_stock === false) {
        await createOwnerAlert(sb, {
          alertType: 'bulk_sold_out',
          severity: 'high',
          title: `Bulk Sold-Out Alert · ${itemIds.length} items marked sold out`,
          detail: `Marked sold out by ${actor.email}: ${itemIds.join(', ').slice(0, 220)}`,
          actorEmail: actor.email,
          oldValue: 'in_stock',
          newValue: 'sold_out',
        });
        await sendPushNotificationToApps(sb, {
          appKinds: ['owner'],
          title: `Bulk Sold-Out · ${itemIds.length} items`,
          body: `${actor.email} marked ${itemIds.length} items sold out.`,
          url: '/owner',
          tag: 'ib-bulk-sold-out',
        });
      }

      await logAdminActivity(sb, {
        actor,
        actionType: 'bulk_update_menu',
        targetId: `${itemIds.length} items`,
        oldValues: null,
        newValues: patch,
        summary: `Bulk updated ${itemIds.length} menu items`,
      });
      return res.status(200).json({ updatedCount: itemIds.length });
    }

    if (action === 'set_fresh_batch') {
      const label = String(body.label || '').trim().slice(0, 80);
      const mins = Math.max(0, Math.min(180, Math.round(Number(body.minutes || 0))));
      const untilIso = label && mins > 0 ? new Date(Date.now() + mins * 60000).toISOString() : null;
      const { data: updatedSettings, error: fbErr } = await sb
        .from('bakery_settings')
        .update({
          fresh_batch_label: untilIso ? label : '',
          fresh_batch_until: untilIso,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
        .select()
        .single();
      if (fbErr) {
        return res.status(400).json({
          error: 'Could not update fresh-batch timer. Ensure supabase_upgrade_v12.sql has been run.',
        });
      }
      await logAdminActivity(sb, {
        actor,
        actionType: 'set_fresh_batch',
        targetId: 'fresh_batch',
        oldValues: null,
        newValues: { label: updatedSettings.fresh_batch_label, until: updatedSettings.fresh_batch_until },
        summary: untilIso ? `Batch alert: ${label} (${mins}m)` : 'Cleared fresh-batch alert',
      });
      return res.status(200).json({ settings: updatedSettings });
    }

    if (action === 'notify_customer_order') {
      const orderId = String(body.orderId || '').trim().slice(0, 40);
      if (!orderId) return res.status(400).json({ error: 'Missing order ID.' });

      const { data: ord, error: ordErr } = await sb
        .from('orders')
        .select('*')
        .eq('id', orderId)
        .maybeSingle();
      if (ordErr || !ord) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      const token = String(ord.id || '').slice(-4);
      const isTableServe = ord.order_mode === 'Dine-In' && ord.dining_preference !== 'Takeaway Parcel';
      const customNote = String(body.message || '').trim().slice(0, 140);
      const msgBody =
        customNote ||
        (isTableServe
          ? `Order #${token} is READY! Bringing it to ${ord.table_number || 'your table'} now.`
          : `Order #${token} is READY for pickup at the Indian Bakery Counter!`);

      const delivery = await sendPushNotificationToApps(sb, {
        appKinds: ['customer'],
        actorEmails: ord.customer_email ? [ord.customer_email] : [],
        title: `Order #${token} Ready · INDIAN BAKERY`,
        body: msgBody,
        url: '/',
        tag: `ib-ready-${ord.id}`,
        data: { orderId: ord.id, token },
      });

      await logAdminActivity(sb, {
        actor,
        actionType: 'notify_customer_order',
        targetId: ord.id,
        oldValues: null,
        newValues: { sent: delivery?.sent || 0, message: msgBody },
        summary: `Sent ready alert for #${token} (${delivery?.sent || 0} device(s))`,
      });
      return res.status(200).json({
        ok: true,
        sent: delivery?.sent || 0,
        skipped: delivery?.skipped || '',
        message: msgBody,
      });
    }

    // All remaining actions require Owner role strictly
    if (!isOwner) {
      return res.status(403).json({ error: 'Forbidden: Only the Owner can perform this action.' });
    }

    if (action === 'export_backup') {
      const exportedAt = new Date().toISOString();
      try {
        const [
          settingsRes,
          ordersRes,
          menuRes,
          customersRes,
          feedbackRes,
          offersRes,
          staffRes,
          activityRes,
          alertsRes,
        ] = await Promise.all([
          sb.from('bakery_settings').select('*').eq('id', 1).maybeSingle(),
          sb.from('orders').select('*').order('created_at', { ascending: false }),
          sb.from('menu_items').select('*'),
          sb.from('customers').select('*').order('created_at', { ascending: false }),
          sb.from('feedback').select('*').order('created_at', { ascending: false }),
          sb.from('offers').select('*'),
          sb.from('staff_members').select('*'),
          sb.from('admin_activity_log').select('*').order('created_at', { ascending: false }),
          sb.from('owner_alerts').select('*').order('created_at', { ascending: false }),
        ]);

        try {
          await sb
            .from('bakery_settings')
            .update({ last_backup_exported_at: exportedAt })
            .eq('id', 1);
        } catch {
          // Ignore if v6 column not added yet
        }

        await logAdminActivity(sb, {
          actor,
          actionType: 'export_backup',
          targetId: 'full_database',
          oldValues: null,
          newValues: {
            exportedAt,
            ordersCount: (ordersRes.data || []).length,
            customersCount: (customersRes.data || []).length,
          },
          summary: `Downloaded daily JSON backup (${(ordersRes.data || []).length} orders)`,
        });

        return res.status(200).json({
          backup: {
            exportedAt,
            exportedBy: actor.email,
            storeSettings: settingsRes.data || null,
            orders: ordersRes.data || [],
            menuItems: menuRes.data || [],
            customers: customersRes.data || [],
            feedback: feedbackRes.data || [],
            offers: offersRes.data || [],
            staffMembers: staffRes.data || [],
            activityLog: activityRes.data || [],
            ownerAlerts: alertsRes.data || [],
          },
        });
      } catch {
        return res.status(500).json({ error: 'Failed to generate daily backup export.' });
      }
    }

    if (action === 'send_closing_summary') {
      const { settings: curSettings, error: sErr } = await getStoreSettingsStrict(sb);
      if (sErr || !curSettings) {
        return res.status(503).json({ error: 'Cannot load store settings for closing summary.' });
      }
      const istDayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
      const todayIst = istDayFmt.format(new Date());
      const alreadySentToday =
        String(curSettings.last_closing_summary_date || '') === todayIst && !body.force;

      const [{ data: allOrders }, { data: menuRows }] = await Promise.all([
        sb.from('orders').select('*').order('created_at', { ascending: false }).limit(500),
        sb.from('menu_items').select('id, in_stock, is_deleted'),
      ]);

      let moneyReceivedToday = 0;
      let paidCashAmount = 0;
      let paidUpiAmount = 0;
      let paidOrdersCount = 0;
      let completedCount = 0;
      let cancelledCount = 0;
      let pendingUpiCount = 0;
      let refundDueCount = 0;

      for (const ord of allOrders || []) {
        const ordDay = ord.created_at ? istDayFmt.format(new Date(ord.created_at)) : '';
        if (ord.payment_status === 'pending_upi_verification') pendingUpiCount += 1;
        if (ord.payment_status === 'refund_due') refundDueCount += 1;

        if (ordDay !== todayIst) continue;
        if (ord.order_status === 'cancelled') {
          cancelledCount += 1;
          continue;
        }
        if (ord.order_status === 'completed') completedCount += 1;

        const amt = getReceivedMoneyAmount(ord);
        if (amt > 0) {
          moneyReceivedToday += amt;
          paidOrdersCount += 1;
          if (ord.payment_method === 'UPI_UTR') paidUpiAmount += amt;
          else paidCashAmount += amt;
        }
      }

      const soldOutCount = (menuRows || []).filter(
        (m) => !m.is_deleted && m.in_stock === false
      ).length;

      const summary = {
        istDate: todayIst,
        shopName: curSettings.shop_name || 'INDIAN BAKERY',
        moneyReceivedToday,
        paidCashAmount,
        paidUpiAmount,
        paidOrdersCount,
        completedCount,
        cancelledCount,
        pendingUpiCount,
        refundDueCount,
        soldOutCount,
        whatsappText: [
          `*${curSettings.shop_name || 'INDIAN BAKERY'} — Closing Summary (${todayIst})*`,
          `Money Received Today: ₹${moneyReceivedToday} (${paidOrdersCount} paid orders)`,
          `- Cash at Counter: ₹${paidCashAmount}`,
          `- Verified UPI: ₹${paidUpiAmount}`,
          `Completed: ${completedCount} | Cancelled: ${cancelledCount}`,
          `Attention Needed: ${pendingUpiCount} UPI checks · ${refundDueCount} refund due · ${soldOutCount} sold out`,
        ].join('\n'),
      };

      const sentAt = curSettings.last_closing_summary_sent_at || new Date().toISOString();
      if (!alreadySentToday) {
        const nowIso = new Date().toISOString();
        try {
          await sb
            .from('bakery_settings')
            .update({
              last_closing_summary_date: todayIst,
              last_closing_summary_sent_at: nowIso,
            })
            .eq('id', 1);
        } catch {
          // Ignore if v7 columns not added yet
        }

        await logAdminActivity(sb, {
          actor,
          actionType: 'send_closing_summary',
          targetId: todayIst,
          oldValues: { last_closing_summary_date: curSettings.last_closing_summary_date || '' },
          newValues: { last_closing_summary_date: todayIst, moneyReceivedToday },
          summary: `Sent closing summary (${todayIst}): ₹${moneyReceivedToday} received`,
        });

        await sendPushNotificationToApps(sb, {
          appKinds: ['owner'],
          title: `Closing Summary · ₹${moneyReceivedToday}`,
          body: `${completedCount} completed · Cash ₹${paidCashAmount} · UPI ₹${paidUpiAmount}`,
          url: '/owner',
          tag: `ib-closing-${todayIst}`,
          data: { type: 'closing_summary', istDate: todayIst },
        });

        const hookUrl = (process.env.OWNER_ALERT_WEBHOOK_URL || '').trim();
        if (hookUrl) {
          try {
            await fetch(hookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ event: 'closing_summary', summary, sentAt: nowIso }),
            });
          } catch {
            // Do not fail response on webhook error
          }
        }
      }

      return res.status(200).json({
        alreadySentToday,
        sentAt: alreadySentToday ? sentAt : new Date().toISOString(),
        summary,
      });
    }

    if (action === 'add_staff') {
      const freshOwner = await requireAdminActor(req, res, {
        ownerOnly: true,
        freshWithinSec: 300,
      });
      if (!freshOwner) return;

      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      const name = String(body.name || 'Counter Staff').trim().slice(0, 60) || 'Counter Staff';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Enter a valid Google email address for staff.' });
      }
      if (isOwnerEmail(email)) {
        return res.status(400).json({ error: 'This email is already the Owner.' });
      }
      const nowIso = new Date().toISOString();
      const { data, error } = await sb
        .from('staff_members')
        .upsert(
          { email, name, role: 'staff', active: true, added_by: actor.email, updated_at: nowIso },
          { onConflict: 'email' }
        )
        .select()
        .single();
      if (error) {
        return res.status(400).json({ error: 'Could not add staff. Run supabase_upgrade_v5.sql first.' });
      }
      await logAdminActivity(sb, {
        actor,
        actionType: 'add_staff',
        targetId: email,
        oldValues: null,
        newValues: { email, name, role: 'staff', active: true },
        summary: `Added staff access for ${email}`,
      });
      return res.status(200).json({ staff: data });
    }

    if (action === 'remove_staff') {
      const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
      if (!email) return res.status(400).json({ error: 'Missing staff email.' });

      await sb
        .from('staff_members')
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq('email', email);

      await sb
        .from('push_subscriptions')
        .update({ active: false, updated_at: new Date().toISOString() })
        .eq('actor_email', email);

      await bumpSessionControl(sb, email);

      await createOwnerAlert(sb, {
        alertType: 'staff_removed',
        severity: 'medium',
        title: `Staff access removed: ${email}`,
        detail: `Removed and logged out immediately by ${actor.email}.`,
        actorEmail: actor.email,
        oldValue: 'active',
        newValue: 'removed',
      });

      await logAdminActivity(sb, {
        actor,
        actionType: 'remove_staff',
        targetId: email,
        oldValues: { active: true, role: 'staff' },
        newValues: { active: false, sessionRevoked: true },
        summary: `Removed staff & revoked active sessions for ${email}`,
      });
      return res.status(200).json({ removedEmail: email });
    }

    if (action === 'revoke_sessions') {
      const email = String(body.email || actor.email || '').trim().toLowerCase().slice(0, 120);
      if (!email) return res.status(400).json({ error: 'Missing account email to revoke.' });

      const result = await bumpSessionControl(sb, email);
      if (result?.error) {
        return res.status(400).json({ error: 'Could not revoke sessions. Run supabase_upgrade_v5.sql.' });
      }

      try {
        await sb
          .from('push_subscriptions')
          .update({ active: false, updated_at: new Date().toISOString() })
          .eq('actor_email', email);
      } catch {
        // Ignore if push_subscriptions table hasn't been created yet
      }

      await createOwnerAlert(sb, {
        alertType: 'session_revoked',
        severity: 'high',
        title: `All signed-in phones logged out for ${email}`,
        detail: `Triggered by ${actor.email}. Any lost phone must sign in again with Google.`,
        actorEmail: actor.email,
        newValue: `v${result.tokenVersion}`,
      });

      await logAdminActivity(sb, {
        actor,
        actionType: 'revoke_sessions',
        targetId: email,
        oldValues: { tokenVersion: (result.tokenVersion || 2) - 1 },
        newValues: { tokenVersion: result.tokenVersion, revokedBefore: result.revokedBefore },
        summary: `Logged out all devices (lost phone) for ${email}`,
      });
      return res.status(200).json({ ok: true, email, tokenVersion: result.tokenVersion });
    }

    if (action === 'send_customer_push') {
      const title = String(body.title || '').trim().slice(0, 80);
      const pushBody = String(body.body || '').trim().slice(0, 180);
      if (title.length < 3 || pushBody.length < 4) {
        return res.status(400).json({ error: 'Enter a clear title and message for the customer alert.' });
      }
      const delivery = await sendPushNotificationToApps(sb, {
        appKinds: ['customer'],
        title,
        body: pushBody,
        url: '/',
        tag: `ib-offer-${Date.now()}`,
      });
      await logAdminActivity(sb, {
        actor,
        actionType: 'send_customer_push',
        targetId: 'customer_push',
        oldValues: null,
        newValues: { title, sent: delivery?.sent || 0 },
        summary: `Sent offer notification "${title}" (${delivery?.sent || 0} device(s))`,
      });
      return res.status(200).json({ ok: true, delivery });
    }

    if (action === 'acknowledge_alert') {
      const alertId = Number(body.alertId);
      if (!Number.isInteger(alertId)) return res.status(400).json({ error: 'Missing alert ID.' });
      await sb.from('owner_alerts').update({ acknowledged: true }).eq('id', alertId);
      return res.status(200).json({ ok: true });
    }

    if (action === 'sign_table_qr') {
      const cleanTable = normalizeTableCode(body.tableCode || '');
      if (!cleanTable) {
        return res
          .status(400)
          .json({ error: 'Table code must be 1 to 10 letters, numbers, or dashes.' });
      }
      const { settings: curSet } = await getStoreSettingsStrict(sb);
      const qrEpoch = Math.max(1, Math.round(Number(curSet?.table_qr_epoch || 1)));
      const sig = signTableToken(cleanTable, qrEpoch);
      if (!sig) {
        return res.status(500).json({ error: 'SESSION_SECRET is missing on the server.' });
      }
      return res.status(200).json({
        tableCode: cleanTable,
        sig,
        url: `/?table=${encodeURIComponent(cleanTable)}&sig=${encodeURIComponent(sig)}`,
      });
    }

    if (action === 'generate_table_qrs') {
      const requestedCount = Math.min(20, Math.max(1, Math.round(Number(body.tableCount || 8))));
      const { settings: curSet, error: sErr } = await getStoreSettingsStrict(sb);
      if (sErr || !curSet) {
        return res.status(503).json({ error: 'Cannot load bakery settings to save Table QRs.' });
      }
      const qrEpoch = Math.max(1, Math.round(Number(curSet.table_qr_epoch || 1)));
      const existing = Array.isArray(curSet.saved_table_qrs) ? curSet.saved_table_qrs : [];
      const existingByCode = new Map(existing.map((q) => [String(q.code || '').toUpperCase(), q]));

      const targetCodes = [
        ...Array.from({ length: requestedCount }, (_, i) => String(i + 1)),
        'COUNTER',
      ];
      const merged = existing.map((q) => ({ ...q }));
      let addedCount = 0;

      for (const code of targetCodes) {
        if (existingByCode.has(code)) continue;
        const sig = signTableToken(code, qrEpoch);
        if (!sig) {
          return res.status(500).json({ error: 'SESSION_SECRET is missing on the server.' });
        }
        const entry = {
          code,
          label: code === 'COUNTER' ? 'COUNTER ORDER DESK' : `TABLE ${code}`,
          sig,
          url: `/?table=${encodeURIComponent(code)}&sig=${encodeURIComponent(sig)}`,
          epoch: qrEpoch,
          createdAt: new Date().toISOString(),
        };
        existingByCode.set(code, entry);
        merged.push(entry);
        addedCount += 1;
      }

      merged.sort((a, b) => {
        if (a.code === 'COUNTER') return 1;
        if (b.code === 'COUNTER') return -1;
        return Number(a.code || 999) - Number(b.code || 999);
      });

      const { data: updatedSet, error: upErr } = await sb
        .from('bakery_settings')
        .update({ saved_table_qrs: merged, updated_at: new Date().toISOString() })
        .eq('id', 1)
        .select()
        .single();

      if (upErr) {
        return res.status(400).json({
          error: 'Could not save persistent QRs. Run supabase_upgrade_v13.sql in Supabase first.',
        });
      }

      await logAdminActivity(sb, {
        actor,
        actionType: 'generate_table_qrs',
        targetId: 'table_qrs',
        oldValues: { count: existing.length },
        newValues: { count: merged.length, added: addedCount },
        summary: addedCount > 0
          ? `Added ${addedCount} locked Table/Counter QR(s) (Total: ${merged.length})`
          : `Kept existing ${merged.length} locked Table/Counter QRs unchanged`,
      });

      return res.status(200).json({
        savedTableQrs: updatedSet.saved_table_qrs || merged,
        addedCount,
      });
    }

    if (action === 'clear_table_qrs') {
      const { settings: curSet, error: sErr } = await getStoreSettingsStrict(sb);
      if (sErr || !curSet) {
        return res.status(503).json({ error: 'Cannot load bakery settings.' });
      }
      const prevCount = Array.isArray(curSet.saved_table_qrs) ? curSet.saved_table_qrs.length : 0;
      const nextEpoch = Math.max(1, Math.round(Number(curSet.table_qr_epoch || 1))) + 1;

      const { error: clrErr } = await sb
        .from('bakery_settings')
        .update({
          saved_table_qrs: [],
          table_qr_epoch: nextEpoch,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);

      if (clrErr) {
        return res.status(400).json({
          error: 'Could not clear QRs. Run supabase_upgrade_v13.sql in Supabase first.',
        });
      }

      await logAdminActivity(sb, {
        actor,
        actionType: 'clear_table_qrs',
        targetId: 'table_qrs',
        oldValues: { count: prevCount, epoch: nextEpoch - 1 },
        newValues: { count: 0, epoch: nextEpoch },
        summary: `Cleared all ${prevCount} Table/Counter QRs & invalidated old stickers (v${nextEpoch})`,
      });

      return res.status(200).json({ savedTableQrs: [], tableQrEpoch: nextEpoch });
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
      if (!Number.isInteger(price) || price < 1 || price > 25000) {
        return res.status(400).json({ error: 'Price must be an integer between ₹1 and ₹25,000.' });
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
      await logAdminActivity(sb, {
        actor,
        actionType: 'create_menu_item',
        targetId: itemId,
        oldValues: null,
        newValues: { name, category, price },
        summary: `Added dish "${name}" (₹${price})`,
      });
      return res.status(200).json({ item: data });
    }

    if (action === 'delete_menu_item') {
      const itemId = String(body.itemId || '').slice(0, 80);
      if (!itemId) return res.status(400).json({ error: 'Missing menu item ID.' });
      if (CANONICAL_CATALOG.has(itemId)) {
        await getLiveMenuMap(sb);
      }
      const { data: beforeItem } = await sb.from('menu_items').select('name').eq('id', itemId).maybeSingle();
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
      await logAdminActivity(sb, {
        actor,
        actionType: 'delete_menu_item',
        targetId: itemId,
        oldValues: { name: beforeItem?.name || itemId, is_deleted: false },
        newValues: { is_deleted: true },
        summary: `Deleted menu item ${beforeItem?.name || itemId}`,
      });
      return res.status(200).json({ deletedId: itemId });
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
        if (!Number.isInteger(price) || price < 1 || price > 25000) {
          return res.status(400).json({ error: 'Combo price must be an integer between ₹1 and ₹25,000.' });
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
      await logAdminActivity(sb, {
        actor,
        actionType: 'save_offer',
        targetId: offerId,
        oldValues: null,
        newValues: { kind, title, price, active: row.active },
        summary: `Saved ${kind}: "${title}"`,
      });
      return res.status(200).json({ offer: data });
    }

    if (action === 'delete_offer') {
      const offerId = String(body.offerId || '').trim().slice(0, 60);
      if (!offerId) return res.status(400).json({ error: 'Missing offer ID.' });
      const { error } = await sb.from('offers').delete().eq('id', offerId);
      if (error) return res.status(400).json({ error: 'Could not delete offer.' });
      await logAdminActivity(sb, {
        actor,
        actionType: 'delete_offer',
        targetId: offerId,
        oldValues: { offerId },
        newValues: { deleted: true },
        summary: `Deleted offer ${offerId}`,
      });
      return res.status(200).json({ deletedId: offerId });
    }

    if (action === 'update_customer') {
      const sub = String(body.sub || '').slice(0, 120);
      const { data: beforeCust } = await sb.from('customers').select('*').eq('sub', sub).maybeSingle();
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
      await logAdminActivity(sb, {
        actor,
        actionType: 'update_customer',
        targetId: sub,
        oldValues: { is_blocked: beforeCust?.is_blocked, owner_note: beforeCust?.owner_note },
        newValues: patch,
        summary: `Updated customer ${data.name || sub}`,
      });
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
      await logAdminActivity(sb, {
        actor,
        actionType: 'resolve_feedback',
        targetId: feedbackId,
        oldValues: null,
        newValues: patch,
        summary: `Updated feedback ${feedbackId.slice(0, 8)}`,
      });
      return res.status(200).json({ feedback: data });
    }

    if (action === 'update_settings') {
      const { settings: currentSettings, error: settingsReadErr } = await getStoreSettingsStrict(sb);
      if (settingsReadErr || !currentSettings) {
        return res.status(503).json({ error: 'Cannot load current store settings from database.' });
      }
      const patch = { updated_at: new Date().toISOString() };
      const oldDiff = {};
      const newDiff = {};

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
        if (!Number.isFinite(r) || r < 0.2 || r > 5) {
          return res.status(400).json({ error: 'In-shop counter GPS radius must be between 0.2 and 5 km.' });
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
      if (typeof body.loyaltyEnabled === 'boolean') {
        patch.loyalty_enabled = body.loyaltyEnabled;
      }
      if (body.loyaltyTargetVisits !== undefined) {
        const tv = Number(body.loyaltyTargetVisits);
        if (!Number.isInteger(tv) || tv < 2 || tv > 20) {
          return res.status(400).json({ error: 'Loyalty visits required must be between 2 and 20.' });
        }
        patch.loyalty_target_visits = tv;
      }
      if (body.loyaltyRewardText !== undefined) {
        patch.loyalty_reward_text = String(body.loyaltyRewardText || '').trim().slice(0, 120);
      }
      if (body.googleReviewUrl !== undefined) {
        const cleanRev = String(body.googleReviewUrl || '').trim().slice(0, 320);
        if (cleanRev && !/^https:\/\/[a-z0-9.-]+/i.test(cleanRev)) {
          return res.status(400).json({ error: 'Google Review link must start with https://' });
        }
        patch.google_review_url = cleanRev;
      }
      if (body.googleReviewHeadline !== undefined) {
        patch.google_review_headline = String(body.googleReviewHeadline || '').trim().slice(0, 140);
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

      let upiIdChanged = false;
      if (body.upiId !== undefined) {
        const cleanUpi = String(body.upiId || '').trim().slice(0, 80);
        if (cleanUpi && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(cleanUpi)) {
          return res.status(400).json({ error: 'Invalid UPI ID format (expected e.g. name@ybl).' });
        }
        if (cleanUpi !== String(currentSettings.upi_id || '').trim()) {
          // Changing UPI ID requires a fresh Owner sign-in within 5 minutes
          const freshOwner = await requireAdminActor(req, res, {
            ownerOnly: true,
            freshWithinSec: 300,
          });
          if (!freshOwner) return;
          upiIdChanged = true;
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
        if (cleanWa !== String(currentSettings.whatsapp_number || '').trim()) {
          const freshOwner = await requireAdminActor(req, res, {
            ownerOnly: true,
            freshWithinSec: 300,
          });
          if (!freshOwner) return;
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
        if (pd !== String(currentSettings.phone_display || '').trim()) {
          const freshOwner = await requireAdminActor(req, res, {
            ownerOnly: true,
            freshWithinSec: 300,
          });
          if (!freshOwner) return;
        }
        patch.phone_display = pd;
      }

      for (const k of Object.keys(patch)) {
        if (k === 'updated_at') continue;
        if (String(currentSettings[k] ?? '') !== String(patch[k] ?? '')) {
          oldDiff[k] = currentSettings[k] ?? null;
          newDiff[k] = patch[k];
        }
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

      if (upiIdChanged) {
        await createOwnerAlert(sb, {
          alertType: 'upi_id_changed',
          severity: 'critical',
          title: `Shop UPI ID changed to ${patch.upi_id || '(cleared)'}`,
          detail: `Updated by ${actor.email} after fresh Google verification.`,
          actorEmail: actor.email,
          oldValue: String(currentSettings.upi_id || ''),
          newValue: String(patch.upi_id || ''),
        });
      }

      const changeSummary = upiIdChanged
        ? `UPI ID changed: ${currentSettings.upi_id || '(none)'} → ${patch.upi_id || '(none)'}`
        : patch.manual_open_override
          ? `Shop switch set to ${patch.manual_open_override}`
          : patch.delivery_enabled !== undefined
            ? `Delivery ${patch.delivery_enabled ? 'ON' : 'PAUSED'}`
            : patch.whatsapp_number
              ? `Updated store & contact settings (WA: ${patch.whatsapp_number})`
              : 'Updated store settings';

      await logAdminActivity(sb, {
        actor,
        actionType: 'update_settings',
        targetId: 'bakery_settings',
        oldValues: oldDiff,
        newValues: newDiff,
        summary: changeSummary,
      });
      return res.status(200).json({ settings: data });
    }

    return res.status(400).json({ error: 'Unknown admin action.' });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ error: 'Method not allowed' });
}
