import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flame,
  IndianRupee,
  MessageSquareWarning,
  Phone,
  Power,
  ShieldAlert,
  Sparkles,
  Truck,
  XCircle,
} from 'lucide-react';
import { EASE_OUT } from '../utils/motion';
import RollingNumber from './RollingNumber';

const SHOP_MODES = [
  { id: 'auto', label: 'Auto Hours', sub: '10 AM – 12 AM' },
  { id: 'open', label: 'Force Open', sub: 'Open Now' },
  { id: 'closed', label: 'Force Closed', sub: 'Pause Shop' },
];

export default function AdminHomeTab({
  data,
  savingKey,
  onRunAction,
  onNavigateTab,
  onJumpOrders,
}) {
  const prefersReduced = useReducedMotion();
  const settings = data?.settings || {};
  const status = data?.status || {};
  const telemetry = data?.telemetry || {};
  const orders = data?.orders || [];
  const feedback = data?.feedback || [];

  const manualMode = settings.manual_open_override || 'auto';
  const deliveryEnabled = Boolean(settings.delivery_enabled);
  const isShopOpenNow = status.isOpen !== false;

  const kitchenQueueCount = useMemo(
    () =>
      orders.filter((o) => ['new', 'accepted', 'preparing', 'ready'].includes(o.order_status))
        .length,
    [orders]
  );

  // Build real "Needs Your Attention" items strictly from live DB state (zero fake items)
  const attentionItems = useMemo(() => {
    const list = [];

    if (!settings.upi_id?.trim()) {
      list.push({
        id: 'setup-upi',
        priority: 1,
        kind: 'setup',
        title: 'Add Shop UPI ID so customers can pay',
        detail: 'Without a UPI ID, customers outside 5 km or ordering custom cakes cannot scan a QR.',
        ctaLabel: 'Set UPI ID',
        onClick: () => onNavigateTab('settings'),
      });
    }

    if (!settings.fssai_number?.trim()) {
      list.push({
        id: 'setup-fssai',
        priority: 2,
        kind: 'setup',
        title: 'Add your 14-digit FSSAI number',
        detail: 'Replaces the setup notice in the customer footer with your verified FSSAI badge.',
        ctaLabel: 'Add FSSAI',
        onClick: () => onNavigateTab('settings'),
      });
    }

    for (const ord of orders) {
      if (ord.payment_status === 'pending_upi_verification') {
        list.push({
          id: `upi-${ord.id}`,
          priority: 0,
          kind: 'upi',
          order: ord,
        });
      } else if (ord.order_status === 'new') {
        list.push({
          id: `new-${ord.id}`,
          priority: 1,
          kind: 'new_order',
          order: ord,
        });
      }
    }

    for (const fb of feedback) {
      if (!fb.resolved) {
        list.push({
          id: `fb-${fb.id}`,
          priority: 3,
          kind: 'feedback',
          feedback: fb,
        });
      }
    }

    return list.sort((a, b) => a.priority - b.priority).slice(0, 8);
  }, [settings.upi_id, settings.fssai_number, orders, feedback, onNavigateTab]);

  const handleShopOverride = (nextMode) => {
    if (nextMode === manualMode) return;
    const prevMode = manualMode;
    const labelMap = { auto: 'Auto Hours', open: 'Force Open', closed: 'Force Closed' };
    onRunAction(
      { action: 'update_settings', manualOpenOverride: nextMode },
      `Counter switched to ${labelMap[nextMode]}`,
      {
        label: `Revert to ${labelMap[prevMode]}`,
        payload: { action: 'update_settings', manualOpenOverride: prevMode },
        successMsg: `Reverted counter to ${labelMap[prevMode]}`,
      },
      'shop_override'
    );
  };

  const handleDeliveryToggle = () => {
    const next = !deliveryEnabled;
    onRunAction(
      { action: 'update_settings', deliveryEnabled: next },
      next ? '5 km Delivery turned ON' : 'Delivery PAUSED for customers',
      {
        label: next ? 'Pause Delivery' : 'Turn Delivery On',
        payload: { action: 'update_settings', deliveryEnabled: !next },
        successMsg: !next ? '5 km Delivery turned ON' : 'Delivery PAUSED',
      },
      'delivery_toggle'
    );
  };

  return (
    <div className="space-y-5">
      {/* 1. Primary Shopkeeper Tactical Switches (Espresso Control Card) */}
      <section className="rounded-[28px] bg-[#17120F] p-4 text-white shadow-xl sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
              Live Counter Controls
            </p>
            <h2 className="font-display mt-0.5 text-xl uppercase sm:text-2xl">
              {isShopOpenNow ? 'Bakery Is Open to Customers' : 'Bakery Counter Is Closed'}
            </h2>
          </div>

          <span
            className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-extrabold uppercase ${
              isShopOpenNow
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40'
                : 'bg-red-500/20 text-red-200 ring-1 ring-red-400/40'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isShopOpenNow ? 'bg-emerald-400' : 'bg-red-400'
              }`}
            />
            {status.shortStatus || (isShopOpenNow ? 'Open Now' : 'Closed')}
          </span>
        </div>

        {/* 3-Way Shop Open / Closed Segmented Control */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between text-xs text-white/70">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <Power className="h-3.5 w-3.5 text-[#F2B400]" />
              Shop Open / Closed Switch
            </span>
            <span className="text-[11px]">Updates customer phones in real time</span>
          </div>

          <div className="grid grid-cols-3 gap-1.5 rounded-[20px] bg-white/8 p-1.5">
            {SHOP_MODES.map((m) => {
              const active = manualMode === m.id;
              const pillColor =
                m.id === 'closed'
                  ? 'bg-red-600 text-white'
                  : m.id === 'open'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#F2B400] text-[#17120F]';

              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={savingKey === 'shop_override'}
                  onClick={() => handleShopOverride(m.id)}
                  className="relative flex min-h-[54px] flex-col items-center justify-center rounded-[15px] px-2 py-2 text-center transition disabled:opacity-60"
                >
                  {active && (
                    <motion.span
                      layoutId="home-shop-mode-pill"
                      transition={prefersReduced ? { duration: 0 } : { duration: 0.22, ease: EASE_OUT }}
                      className={`absolute inset-0 rounded-[15px] shadow-md ${pillColor}`}
                    />
                  )}
                  <span
                    className={`relative z-10 text-xs font-extrabold sm:text-sm ${
                      active ? '' : 'text-white/85'
                    }`}
                  >
                    {m.label}
                  </span>
                  <span
                    className={`relative z-10 mt-0.5 text-[10px] font-semibold ${
                      active ? 'opacity-90' : 'text-white/55'
                    }`}
                  >
                    {m.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Big Delivery On/Off Switch */}
        <div className="mt-4 flex items-center justify-between gap-4 rounded-[20px] bg-white/8 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                deliveryEnabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
              }`}
            >
              <Truck className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold sm:text-base">
                5 km Home Delivery {deliveryEnabled ? 'ON' : 'PAUSED'}
              </p>
              <p className="text-xs text-white/70">
                {deliveryEnabled
                  ? 'Accepting delivery orders (8 AM – 9 PM IST)'
                  : 'Paused — Dine-In & Counter Pickup still work'}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={deliveryEnabled}
            aria-label="Toggle home delivery"
            disabled={savingKey === 'delivery_toggle'}
            onClick={handleDeliveryToggle}
            className={`relative flex h-9 w-16 shrink-0 items-center rounded-full p-1 transition-colors duration-200 disabled:opacity-60 ${
              deliveryEnabled ? 'bg-emerald-500' : 'bg-red-500/75'
            }`}
          >
            <motion.span
              layout
              transition={prefersReduced ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
              className={`h-7 w-7 rounded-full bg-white shadow-md ${
                deliveryEnabled ? 'ml-auto' : 'mr-auto'
              }`}
            />
          </button>
        </div>
      </section>

      {/* 2. 4 Real Shopkeeper KPIs (2x2 on Phone, 4-col on Desktop) */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onJumpOrders('all')}
          className="rounded-[22px] bg-white p-4 text-left soft-card-shadow transition hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-[#665B54] uppercase">
              Today&apos;s Orders
            </span>
            <ClipboardCheck className="h-4 w-4 text-[#A05D29]" />
          </div>
          <p className="font-display mt-2 text-3xl text-[#17120F] sm:text-4xl">
            <RollingNumber value={Number(telemetry.todayOrdersCount || 0)} prefix="" />
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[#665B54]">
            {telemetry.todayOrdersCount > 0 ? 'IST counter + web' : 'No orders yet today'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('telemetry')}
          className="rounded-[22px] bg-white p-4 text-left soft-card-shadow transition hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-[#665B54] uppercase">
              Today&apos;s Revenue
            </span>
            <IndianRupee className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="font-display mt-2 text-3xl text-[#17120F] sm:text-4xl">
            <RollingNumber value={Number(telemetry.todayRevenue || 0)} />
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[#665B54]">
            Excludes cancelled orders
          </p>
        </button>

        <button
          type="button"
          onClick={() => onJumpOrders('pending_upi')}
          className={`rounded-[22px] p-4 text-left soft-card-shadow transition hover:-translate-y-0.5 ${
            (telemetry.pendingUpiCount || 0) > 0
              ? 'bg-[#FFF6DB] ring-2 ring-[#F2B400]'
              : 'bg-white'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-[#665B54] uppercase">
              Pending UPI Checks
            </span>
            <ShieldAlert
              className={`h-4 w-4 ${
                (telemetry.pendingUpiCount || 0) > 0 ? 'text-amber-700' : 'text-[#665B54]'
              }`}
            />
          </div>
          <p className="font-display mt-2 text-3xl text-[#17120F] sm:text-4xl">
            <RollingNumber value={Number(telemetry.pendingUpiCount || 0)} prefix="" />
          </p>
          <p className="mt-1 text-[11px] font-bold text-[#A05D29]">
            {(telemetry.pendingUpiCount || 0) > 0 ? 'Tap to verify UTRs →' : 'All UPI settled'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onJumpOrders('active')}
          className="rounded-[22px] bg-white p-4 text-left soft-card-shadow transition hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold text-[#665B54] uppercase">
              Kitchen Queue
            </span>
            <Flame
              className={`h-4 w-4 ${kitchenQueueCount > 0 ? 'text-orange-600' : 'text-[#665B54]'}`}
            />
          </div>
          <p className="font-display mt-2 text-3xl text-[#17120F] sm:text-4xl">
            <RollingNumber value={kitchenQueueCount} prefix="" />
          </p>
          <p className="mt-1 text-[11px] font-semibold text-[#665B54]">
            {kitchenQueueCount > 0 ? 'New · Preparing · Ready' : 'Kitchen clear'}
          </p>
        </button>
      </section>

      {/* 3. "Needs Your Attention" One-Tap Action List */}
      <section className="rounded-[26px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-extrabold tracking-wider text-[#A05D29] uppercase">
              Priority Actions
            </p>
            <h3 className="font-display mt-0.5 text-xl uppercase text-[#17120F]">
              Needs Your Attention ({attentionItems.length})
            </h3>
          </div>
          {orders.length > 0 && (
            <button
              type="button"
              onClick={() => onJumpOrders('all')}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-[#F6F2EB] px-3.5 text-xs font-bold text-[#17120F] hover:bg-[#EBE4D8]"
            >
              <span>All Orders</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {attentionItems.length === 0 ? (
          <div className="mt-4 flex flex-col items-center justify-between gap-4 rounded-[20px] bg-emerald-50 p-5 text-center sm:flex-row sm:text-left">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-emerald-950">
                  Counter is completely caught up
                </p>
                <p className="text-xs text-emerald-800">
                  No pending UPI checks, unaccepted orders, or unread customer issues.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('menu')}
              className="min-h-[42px] shrink-0 rounded-full bg-[#17120F] px-4 text-xs font-bold text-white"
            >
              Check Menu Stock
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {attentionItems.map((entry) => {
              if (entry.kind === 'setup') {
                return (
                  <div
                    key={entry.id}
                    className="flex flex-col justify-between gap-3 rounded-[18px] border border-amber-300 bg-amber-50/80 p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                      <div>
                        <p className="text-sm font-extrabold text-[#17120F]">{entry.title}</p>
                        <p className="text-xs text-[#665B54]">{entry.detail}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={entry.onClick}
                      className="min-h-[42px] shrink-0 rounded-full bg-[#17120F] px-4 text-xs font-extrabold text-[#F2B400]"
                    >
                      {entry.ctaLabel}
                    </button>
                  </div>
                );
              }

              if (entry.kind === 'upi') {
                const ord = entry.order;
                const due = ord.advance_due > 0 ? ord.advance_due : ord.subtotal;
                return (
                  <div
                    key={entry.id}
                    className="rounded-[20px] border-2 border-[#F2B400] bg-[#FFFDF5] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F2B400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                          <Sparkles className="h-3 w-3" /> Verify UPI Payment
                        </span>
                        <p className="mt-1.5 text-sm font-extrabold text-[#17120F]">
                          {ord.customer_name} · ₹{due}
                          <span className="ml-2 text-xs font-semibold text-[#665B54]">
                            ({ord.id})
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs font-bold text-[#A05D29]">
                          UTR: <code className="tracking-wider">{ord.upi_utr}</code> ·{' '}
                          {ord.order_mode}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={savingKey === ord.id}
                          onClick={() =>
                            onRunAction(
                              {
                                action: 'update_order',
                                orderId: ord.id,
                                paymentStatus: 'paid',
                                orderStatus: ord.order_status === 'new' ? 'accepted' : ord.order_status,
                              },
                              `Verified ₹${due} UPI for ${ord.id}`,
                              {
                                label: 'Undo Verify',
                                payload: {
                                  action: 'update_order',
                                  orderId: ord.id,
                                  paymentStatus: 'pending_upi_verification',
                                  orderStatus: ord.order_status,
                                },
                                successMsg: `Reverted ${ord.id} back to pending UPI`,
                              },
                              ord.id
                            )
                          }
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-extrabold text-white shadow-sm hover:bg-emerald-700"
                        >
                          <Check className="h-4 w-4" />
                          <span>Confirm Paid</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingKey === ord.id}
                          onClick={() =>
                            onRunAction(
                              {
                                action: 'update_order',
                                orderId: ord.id,
                                paymentStatus: 'rejected',
                                orderStatus: 'cancelled',
                              },
                              `Rejected UTR for ${ord.id}`,
                              {
                                label: 'Undo Reject',
                                payload: {
                                  action: 'update_order',
                                  orderId: ord.id,
                                  paymentStatus: 'pending_upi_verification',
                                  orderStatus: ord.order_status,
                                },
                                successMsg: `Restored ${ord.id}`,
                              },
                              ord.id
                            )
                          }
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-red-600 px-3.5 text-xs font-extrabold text-white"
                        >
                          <XCircle className="h-4 w-4" />
                          <span>Decline</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              if (entry.kind === 'new_order') {
                const ord = entry.order;
                return (
                  <div
                    key={entry.id}
                    className="flex flex-col justify-between gap-3 rounded-[18px] bg-[#F6F2EB] p-4 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#17120F] px-2.5 py-0.5 text-[10px] font-extrabold text-[#F2B400] uppercase">
                          New Order
                        </span>
                        <span className="text-xs font-extrabold text-[#17120F]">
                          {ord.id} · {ord.order_mode}
                          {ord.table_number ? ` (${ord.table_number})` : ''}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-[#17120F]">
                        {ord.customer_name} · ₹{ord.subtotal} ·{' '}
                        {Array.isArray(ord.items) ? `${ord.items.length} item(s)` : ''}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#665B54]">
                        <Clock className="h-3 w-3" />
                        {new Date(ord.created_at).toLocaleTimeString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={savingKey === ord.id}
                        onClick={() =>
                          onRunAction(
                            { action: 'update_order', orderId: ord.id, orderStatus: 'accepted' },
                            `Accepted ${ord.id}`,
                            {
                              label: 'Undo Accept',
                              payload: {
                                action: 'update_order',
                                orderId: ord.id,
                                orderStatus: 'new',
                              },
                              successMsg: `Moved ${ord.id} back to New`,
                            },
                            ord.id
                          )
                        }
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-extrabold text-white"
                      >
                        <Check className="h-4 w-4" />
                        <span>Accept Order</span>
                      </button>
                      <a
                        href={`tel:${ord.customer_phone}`}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-bold text-[#17120F] ring-1 ring-black/10"
                      >
                        <Phone className="h-3.5 w-3.5 text-[#A05D29]" />
                        <span>Call</span>
                      </a>
                    </div>
                  </div>
                );
              }

              const fb = entry.feedback;
              return (
                <div
                  key={entry.id}
                  className="flex flex-col justify-between gap-3 rounded-[18px] bg-[#F6F2EB] p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#17120F]">
                      <MessageSquareWarning className="h-3 w-3 text-[#A05D29]" />
                      {fb.rating} ★ Feedback · {fb.category}
                    </span>
                    <p className="mt-1 truncate text-xs font-bold text-[#17120F]">
                      {fb.customer_name}: &ldquo;{fb.message}&rdquo;
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingKey === fb.id}
                    onClick={() =>
                      onRunAction(
                        { action: 'resolve_feedback', feedbackId: fb.id, resolved: true },
                        'Feedback marked resolved',
                        {
                          label: 'Undo',
                          payload: { action: 'resolve_feedback', feedbackId: fb.id, resolved: false },
                          successMsg: 'Reopened feedback',
                        },
                        fb.id
                      )
                    }
                    className="min-h-[40px] shrink-0 rounded-full bg-[#17120F] px-4 text-xs font-bold text-white"
                  >
                    Mark Resolved
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
