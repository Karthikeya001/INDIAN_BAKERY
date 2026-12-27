import React, { useMemo, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import {
  Bell,
  BellOff,
  Check,
  ChefHat,
  Clock,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  Printer,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { EASE_OUT } from '../utils/motion';
import { printThermalOrderSlip } from '../utils/thermalPrint';

const COLUMNS = [
  { id: 'new', label: 'New', statuses: ['new'], accent: 'bg-[#F2B400] text-[#17120F]' },
  {
    id: 'preparing',
    label: 'Preparing',
    statuses: ['accepted', 'preparing'],
    accent: 'bg-blue-600 text-white',
  },
  { id: 'ready', label: 'Ready', statuses: ['ready'], accent: 'bg-emerald-600 text-white' },
  {
    id: 'completed',
    label: 'Completed',
    statuses: ['completed'],
    accent: 'bg-[#17120F] text-white',
  },
];

const REJECT_PRESETS = [
  'UPI payment / UTR did not match',
  'Item is sold out right now',
  'Outside current delivery coverage',
  'Kitchen is at full capacity — please call counter',
];

function buildWhatsAppUrl(ord) {
  const cleanPhone = String(ord.customer_phone || '').replace(/\D/g, '').slice(-10);
  if (!cleanPhone) return null;
  const statusTextMap = {
    new: 'received at Indian Bakery counter',
    accepted: 'accepted and queued in our kitchen',
    preparing: 'now being freshly baked/prepared',
    ready: 'READY for pickup / dispatch',
    completed: 'completed — thank you for visiting Indian Bakery!',
    cancelled: ord.reject_reason
      ? `unable to proceed (${ord.reject_reason})`
      : 'cancelled',
  };
  const msg = `Hi ${ord.customer_name}, your Indian Bakery order ${ord.id} (₹${ord.subtotal}) is ${statusTextMap[ord.order_status] || ord.order_status}.`;
  return `https://wa.me/91${cleanPhone}?text=${encodeURIComponent(msg)}`;
}

function OrderCard({
  ord,
  isOwner = false,
  savingKey,
  isHighlighted,
  onRunAction,
  onStartReject,
}) {
  const prefersReduced = useReducedMotion();
  const waUrl = buildWhatsAppUrl(ord);
  const dueAmount = ord.advance_due > 0 && ord.advance_due < ord.subtotal ? ord.advance_due : ord.subtotal;
  const isPendingUpi = ord.payment_status === 'pending_upi_verification';
  const isAwaitingUpi = ord.payment_status === 'awaiting_upi_payment';
  const isRejectedPay = ord.payment_status === 'rejected';
  const isUnpaidUpi = ord.payment_method === 'UPI_UTR' && ord.payment_status !== 'paid';
  const isPaid = ord.payment_status === 'paid';
  const busy = savingKey === ord.id;
  const [bankAmount, setBankAmount] = useState('');
  const [bankUtr, setBankUtr] = useState('');
  const [cashAmount, setCashAmount] = useState('');

  return (
    <motion.article
      layout={!prefersReduced}
      initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={prefersReduced ? { duration: 0 } : { duration: 0.25, ease: EASE_OUT }}
      className={`rounded-[22px] bg-white p-4 soft-card-shadow transition-shadow ${
        isHighlighted
          ? 'ring-2 ring-[#F2B400] shadow-xl'
          : isPendingUpi
            ? 'ring-1 ring-[#F2B400]'
            : 'ring-1 ring-black/5'
      }`}
    >
      {/* Top Row: ID + Mode + Total */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-display text-base text-[#17120F] uppercase">{ord.id}</span>
            {isHighlighted && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F2B400] px-2 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                <Sparkles className="h-2.5 w-2.5" /> Just Arrived
              </span>
            )}
            <span className="rounded-full bg-[#F6F2EB] px-2.5 py-0.5 text-[11px] font-bold text-[#17120F]">
              {ord.order_mode}
              {ord.table_number ? ` · ${ord.table_number}` : ''}
              {ord.guest_count > 1 ? ` · ${ord.guest_count} People` : ''}
              {ord.dining_preference ? ` · ${ord.dining_preference}` : ''}
            </span>
            {ord.is_eggless_order && (
              <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white uppercase">
                100% Eggless
              </span>
            )}
          </div>

          <p className="mt-1.5 text-sm font-extrabold text-[#17120F]">{ord.customer_name}</p>
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#665B54]">
            <Clock className="h-3 w-3 shrink-0" />
            <span>
              {new Date(ord.created_at).toLocaleTimeString('en-IN', {
                timeZone: 'Asia/Kolkata',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span>·</span>
            <MapPin className="h-3 w-3 shrink-0 text-[#A05D29]" />
            <span>
              {ord.distance_km !== null && ord.distance_km !== undefined
                ? `${ord.distance_km} km`
                : ord.location_zone}
            </span>
          </p>
        </div>

        <div className="shrink-0 text-right">
          <p className="font-display text-2xl text-[#17120F]">₹{ord.subtotal}</p>
          {ord.advance_due > 0 && ord.advance_due < ord.subtotal && (
            <p className="text-[11px] font-extrabold text-emerald-700">Adv ₹{ord.advance_due}</p>
          )}
        </div>
      </div>

      {/* Contact Quick Actions: 1-Tap Call & WhatsApp */}
      <div className="mt-3 flex flex-wrap gap-2">
        <a
          href={`tel:${ord.customer_phone}`}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F6F2EB] px-3.5 text-xs font-bold text-[#17120F] hover:bg-[#EBE4D8]"
        >
          <Phone className="h-3.5 w-3.5 text-[#A05D29]" />
          <span>{ord.customer_phone}</span>
        </a>
        {waUrl && (
          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-600/20 hover:bg-emerald-100"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>WhatsApp</span>
          </a>
        )}
        <button
          type="button"
          onClick={() => printThermalOrderSlip(ord)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#17120F] px-3.5 text-xs font-bold text-[#F2B400]"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>58mm Slip</span>
        </button>
      </div>

      {/* Custom Cake Slot / Delivery Address */}
      {ord.pickup_date && (
        <p className="mt-2.5 rounded-[12px] bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900">
          Cake Slot: {ord.pickup_date} · {ord.pickup_slot}
        </p>
      )}
      {ord.delivery_address && (
        <p className="mt-2 rounded-[12px] bg-[#F6F2EB] px-3 py-1.5 text-xs text-[#17120F]">
          <strong>Deliver to:</strong> {ord.delivery_address}
        </p>
      )}

      {/* Items */}
      <div className="mt-3 space-y-1 border-t border-black/8 pt-2.5 text-xs text-[#17120F]">
        {Array.isArray(ord.items) &&
          ord.items.map((it, idx) => (
            <div key={idx} className="flex justify-between gap-2">
              <span className="min-w-0">
                <strong>{it.qty}×</strong> {it.name}{' '}
                <span className="text-[#665B54]">
                  ({it.selectedSize}, {it.selectedVariant})
                </span>
                {it.personalNote ? ` — "${it.personalNote}"` : ''}
              </span>
              <span className="shrink-0 font-bold">₹{it.lineTotal}</span>
            </div>
          ))}
        {ord.notes && (
          <p className="pt-1 text-[11px] font-bold text-amber-800">Note: {ord.notes}</p>
        )}
      </div>

      {/* UPI UTR Box (Bank App Confirmation Required) */}
      {ord.payment_method === 'UPI_UTR' && (
        <div
          className={`mt-3 rounded-[16px] p-3 text-xs ${
            isPendingUpi || isAwaitingUpi ? 'bg-[#FFF7DC] ring-1 ring-[#F2B400]' : 'bg-[#F6F2EB]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-extrabold text-[#17120F] uppercase">UPI ₹{dueAmount}</span>
              <p className="mt-0.5 text-[11px] font-bold text-[#665B54]">
                Customer UTR:{' '}
                <code className="tracking-wider text-[#17120F]">
                  {ord.upi_utr || 'Waiting for customer UTR'}
                </code>
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                ord.payment_status === 'paid'
                  ? 'bg-emerald-600 text-white'
                  : ord.payment_status === 'refund_due'
                    ? 'bg-amber-600 text-white'
                    : ord.payment_status === 'refunded'
                      ? 'bg-emerald-700 text-white'
                      : ord.payment_status === 'rejected'
                        ? 'bg-red-600 text-white'
                        : 'bg-[#F2B400] text-[#17120F]'
              }`}
            >
              {ord.payment_status === 'paid'
                ? 'Paid ✓'
                : ord.payment_status === 'refund_due'
                  ? 'Refund Due'
                  : ord.payment_status === 'refunded'
                    ? 'Refund Sent'
                    : ord.payment_status === 'rejected'
                      ? 'Declined'
                      : isAwaitingUpi
                        ? 'Unverified · Unpaid'
                        : 'Unverified · Check Bank'}
            </span>
          </div>

          {ord.payment_status === 'refund_due' && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-100 px-3 py-2 text-amber-950">
              <span className="font-extrabold">Refund Due: ₹{ord.verified_amount || dueAmount}</span>
              {isOwner && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onRunAction(
                      { action: 'mark_refunded', orderId: ord.id },
                      `Marked ₹${ord.verified_amount || dueAmount} refunded for ${ord.id}`,
                      null,
                      ord.id
                    )
                  }
                  className="min-h-[34px] rounded-full bg-[#17120F] px-3 text-[11px] font-extrabold text-[#F2B400]"
                >
                  Mark Refund Sent
                </button>
              )}
            </div>
          )}

          {isPendingUpi && (
            <div className="mt-2.5 space-y-2 border-t border-black/10 pt-2.5">
              <p className="text-[11px] font-bold text-[#17120F]">
                Enter amount &amp; UTR seen in your bank / UPI app:
              </p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  inputMode="numeric"
                  placeholder={`₹ (${dueAmount})`}
                  value={bankAmount}
                  onChange={(e) => setBankAmount(e.target.value)}
                  aria-label="Bank app amount received"
                  className="min-h-[38px] rounded-[10px] bg-white px-2.5 text-xs font-extrabold text-[#17120F] ring-1 ring-black/15"
                />
                <input
                  type="text"
                  maxLength={22}
                  placeholder="Bank app UTR"
                  value={bankUtr}
                  onChange={(e) =>
                    setBankUtr(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  aria-label="Bank app UTR number"
                  className="min-h-[38px] rounded-[10px] bg-white px-2.5 text-xs font-extrabold tracking-wider text-[#17120F] ring-1 ring-black/15"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || !bankAmount || !bankUtr}
                  onClick={() =>
                    onRunAction(
                      {
                        action: 'verify_upi_payment',
                        orderId: ord.id,
                        enteredAmount: Number(bankAmount),
                        enteredUtr: bankUtr,
                      },
                      `Bank UPI verified (₹${bankAmount}) for ${ord.id}`,
                      null,
                      ord.id
                    )
                  }
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-3 text-xs font-extrabold text-white disabled:opacity-45"
                >
                  <Check className="h-4 w-4" />
                  <span>Confirm Bank Match</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onStartReject(ord, 'upi')}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-full bg-red-600 px-3.5 text-xs font-extrabold text-white disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  <span>Decline</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cash Receipt Recording for Counter Orders */}
      {ord.payment_method === 'COD' && ord.order_status !== 'cancelled' && (
        <div className="mt-3 rounded-[16px] bg-[#F6F2EB] p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-extrabold text-[#17120F] uppercase">
              Counter Payment · ₹{ord.subtotal}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                isPaid ? 'bg-emerald-600 text-white' : 'bg-amber-500/25 text-amber-900'
              }`}
            >
              {isPaid ? `Cash Received ₹${ord.verified_amount || ord.subtotal}` : 'Unpaid · Collect at Counter'}
            </span>
          </div>
          {!isPaid && !isRejectedPay && (
            <div className="mt-2 flex gap-2">
              <input
                type="number"
                inputMode="numeric"
                placeholder={`Cash ₹${ord.subtotal}`}
                value={cashAmount}
                onChange={(e) => setCashAmount(e.target.value)}
                aria-label="Cash amount received"
                className="min-h-[38px] w-28 rounded-[10px] bg-white px-2.5 text-xs font-extrabold text-[#17120F] ring-1 ring-black/15"
              />
              <button
                type="button"
                disabled={busy || !cashAmount}
                onClick={() =>
                  onRunAction(
                    {
                      action: 'record_cash_payment',
                      orderId: ord.id,
                      enteredAmount: Number(cashAmount),
                    },
                    `Recorded ₹${cashAmount} cash received for ${ord.id}`,
                    null,
                    ord.id
                  )
                }
                className="min-h-[38px] flex-1 rounded-full bg-emerald-600 px-3 text-xs font-extrabold text-white disabled:opacity-45"
              >
                Record Cash Received
              </button>
            </div>
          )}
        </div>
      )}

      {/* Reject Reason Banner (if cancelled) */}
      {ord.order_status === 'cancelled' && ord.reject_reason && (
        <p className="mt-2.5 rounded-[12px] bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
          Rejected Reason: {ord.reject_reason}
        </p>
      )}

      {/* Primary Stage Actions */}
      <div className="mt-3 flex flex-wrap gap-2 border-t border-black/8 pt-3">
        {ord.order_status === 'new' && (
          <>
            {isRejectedPay ? (
              <span className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-red-50 px-3 text-[11px] font-extrabold text-red-800 ring-1 ring-red-400/40">
                Rejected payment — cannot enter kitchen
              </span>
            ) : isUnpaidUpi ? (
              <span className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-amber-50 px-3 text-[11px] font-extrabold text-amber-900 ring-1 ring-amber-400/40">
                Verify bank UPI before cooking
              </span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  onRunAction(
                    { action: 'update_order', orderId: ord.id, orderStatus: 'accepted' },
                    `Confirmed counter order ${ord.id}`,
                    null,
                    ord.id
                  )
                }
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-extrabold text-white disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                <span>Confirm Counter Order</span>
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onStartReject(ord, 'order')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-red-50 px-4 text-xs font-extrabold text-red-700 ring-1 ring-red-600/20 disabled:opacity-50"
            >
              <XCircle className="h-4 w-4" />
              <span>Reject</span>
            </button>
          </>
        )}

        {ord.order_status === 'accepted' && (
          <>
            <button
              type="button"
              disabled={busy || isUnpaidUpi || isRejectedPay}
              onClick={() =>
                onRunAction(
                  { action: 'update_order', orderId: ord.id, orderStatus: 'preparing' },
                  `${ord.id} moved to Baking`,
                  null,
                  ord.id
                )
              }
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-blue-600 px-4 text-xs font-extrabold text-white disabled:opacity-50"
            >
              <ChefHat className="h-4 w-4" />
              <span>Start Baking / Prep</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onStartReject(ord, 'order')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-red-50 px-3.5 text-xs font-bold text-red-700 ring-1 ring-red-600/20 disabled:opacity-50"
            >
              <span>Reject</span>
            </button>
          </>
        )}

        {ord.order_status === 'preparing' && (
          <>
            <button
              type="button"
              disabled={busy || isUnpaidUpi || isRejectedPay}
              onClick={() =>
                onRunAction(
                  { action: 'update_order', orderId: ord.id, orderStatus: 'ready' },
                  `${ord.id} marked Ready`,
                  null,
                  ord.id
                )
              }
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#17120F] px-4 text-xs font-extrabold text-[#F2B400] disabled:opacity-50"
            >
              <PackageCheck className="h-4 w-4" />
              <span>Mark Ready</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onStartReject(ord, 'order')}
              className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-red-50 px-3.5 text-xs font-bold text-red-700 ring-1 ring-red-600/20 disabled:opacity-50"
            >
              <span>Reject</span>
            </button>
          </>
        )}

        {ord.order_status === 'ready' && (
          <button
            type="button"
            disabled={busy || !isPaid}
            onClick={() =>
              onRunAction(
                { action: 'update_order', orderId: ord.id, orderStatus: 'completed' },
                `${ord.id} completed`,
                null,
                ord.id
              )
            }
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-extrabold text-white disabled:opacity-45"
          >
            <Check className="h-4 w-4" />
            <span>
              {isPaid ? 'Handed Over · Complete' : `Record ₹${ord.subtotal} Cash Above First`}
            </span>
          </button>
        )}

        {ord.order_status === 'completed' && (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
            <Check className="h-4 w-4" /> Completed Order
          </span>
        )}

        {ord.order_status === 'cancelled' && (
          <span
            className={`inline-flex items-center gap-1 text-xs font-extrabold ${
              ord.payment_status === 'refund_due' ? 'text-amber-700' : 'text-[#665B54]'
            }`}
          >
            {ord.payment_status === 'refund_due'
              ? 'Cancelled · Refund Due to Customer'
              : ord.payment_status === 'refunded'
                ? 'Cancelled · Refund Sent'
                : 'Cancelled'}
          </span>
        )}
      </div>
    </motion.article>
  );
}

export default function AdminOrdersTab({
  orders = [],
  isOwner = false,
  pendingUpiCount = 0,
  orderFilter = 'all',
  setOrderFilter,
  savingKey,
  soundEnabled,
  onToggleSound,
  onTestSound,
  highlightedOrderIds = {},
  onRunAction,
}) {
  const prefersReduced = useReducedMotion();
  const [mobileColumn, setMobileColumn] = useState('new');
  const [rejectTarget, setRejectTarget] = useState(null); // { ord, mode: 'order' | 'upi' }
  const [rejectReason, setRejectReason] = useState('');

  const filteredList = useMemo(() => {
    if (orderFilter === 'pending_upi') {
      return orders.filter((o) =>
        ['pending_upi_verification', 'awaiting_upi_payment'].includes(o.payment_status)
      );
    }
    if (orderFilter === 'custom_cake') {
      return orders.filter((o) => o.order_mode === 'Custom Cake');
    }
    if (orderFilter === 'cancelled') {
      return orders.filter((o) => o.order_status === 'cancelled');
    }
    if (orderFilter === 'active') {
      return orders.filter((o) => !['completed', 'cancelled'].includes(o.order_status));
    }
    return orders;
  }, [orders, orderFilter]);

  const byColumn = useMemo(() => {
    const map = { new: [], preparing: [], ready: [], completed: [] };
    for (const ord of filteredList) {
      if (ord.order_status === 'cancelled') continue;
      const col = COLUMNS.find((c) => c.statuses.includes(ord.order_status));
      if (col) map[col.id].push(ord);
    }
    return map;
  }, [filteredList]);

  const cancelledList = useMemo(
    () => orders.filter((o) => o.order_status === 'cancelled'),
    [orders]
  );

  const openReject = (ord, mode) => {
    setRejectTarget({ ord, mode });
    setRejectReason(mode === 'upi' ? REJECT_PRESETS[0] : REJECT_PRESETS[1]);
  };

  const confirmReject = async () => {
    if (!rejectTarget) return;
    const { ord, mode } = rejectTarget;
    const reasonText = rejectReason.trim() || 'Counter declined this order.';
    setRejectTarget(null);
    await onRunAction(
      mode === 'upi'
        ? {
            action: 'reject_upi_payment',
            orderId: ord.id,
            rejectReason: reasonText,
          }
        : {
            action: 'update_order',
            orderId: ord.id,
            orderStatus: 'cancelled',
            rejectReason: reasonText,
          },
      `Rejected ${ord.id}`,
      null,
      ord.id
    );
  };

  const activeMobileOrders =
    orderFilter === 'cancelled' ? cancelledList : byColumn[mobileColumn] || [];

  return (
    <div className="space-y-4">
      {/* Top Filters + New Order Sound Control */}
      <div className="flex flex-col gap-2.5 rounded-[22px] bg-white p-3 soft-card-shadow sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-1">
          {[
            { id: 'all', label: `Live Board (${orders.filter((o) => o.order_status !== 'cancelled').length})` },
            { id: 'pending_upi', label: `UPI Checks (${pendingUpiCount})` },
            { id: 'custom_cake', label: 'Custom Cakes' },
            { id: 'cancelled', label: `Rejected (${cancelledList.length})` },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setOrderFilter(f.id)}
              className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-extrabold transition ${
                orderFilter === f.id
                  ? 'bg-[#17120F] text-[#F2B400]'
                  : 'bg-[#F6F2EB] text-[#17120F] hover:bg-[#EBE4D8]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSound}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-extrabold transition ${
              soundEnabled
                ? 'bg-emerald-600 text-white'
                : 'bg-[#F6F2EB] text-[#665B54]'
            }`}
          >
            {soundEnabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            <span>{soundEnabled ? 'Chime ON' : 'Muted'}</span>
          </button>
          {soundEnabled && (
            <button
              type="button"
              onClick={onTestSound}
              title="Test new order chime"
              aria-label="Test order chime"
              className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[#F6F2EB] text-[#17120F] hover:bg-[#EBE4D8]"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Cancelled Filter View */}
      {orderFilter === 'cancelled' ? (
        cancelledList.length === 0 ? (
          <div className="rounded-[24px] bg-white p-8 text-center text-sm font-bold text-[#665B54] soft-card-shadow">
            No rejected or cancelled orders.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {cancelledList.map((ord) => (
              <OrderCard
                key={ord.id}
                ord={ord}
                isOwner={isOwner}
                savingKey={savingKey}
                isHighlighted={Boolean(highlightedOrderIds[ord.id])}
                onRunAction={onRunAction}
                onStartReject={openReject}
              />
            ))}
          </div>
        )
      ) : (
        <LayoutGroup>
          {/* Mobile Stage Switcher (New | Preparing | Ready | Completed) */}
          <div className="grid grid-cols-4 gap-1 rounded-[20px] bg-[#17120F] p-1.5 text-white lg:hidden">
            {COLUMNS.map((col) => {
              const active = mobileColumn === col.id;
              const count = byColumn[col.id].length;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => setMobileColumn(col.id)}
                  className="relative flex min-h-[46px] flex-col items-center justify-center rounded-[14px] px-1 py-1 text-center"
                >
                  {active && (
                    <motion.span
                      layoutId="orders-mobile-col-pill"
                      transition={prefersReduced ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
                      className="absolute inset-0 rounded-[14px] bg-[#F2B400]"
                    />
                  )}
                  <span
                    className={`relative z-10 text-[11px] font-extrabold ${
                      active ? 'text-[#17120F]' : 'text-white/85'
                    }`}
                  >
                    {col.label}
                  </span>
                  <span
                    className={`relative z-10 text-[10px] font-extrabold ${
                      active ? 'text-[#17120F]/80' : 'text-[#F2B400]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Mobile Single Active Column Feed */}
          <div className="space-y-3 lg:hidden">
            {activeMobileOrders.length === 0 ? (
              <div className="rounded-[24px] bg-white p-8 text-center soft-card-shadow">
                <p className="text-sm font-extrabold text-[#17120F]">
                  No orders in {COLUMNS.find((c) => c.id === mobileColumn)?.label}
                </p>
                <p className="mt-1 text-xs text-[#665B54]">
                  New customer orders appear here automatically with a chime.
                </p>
              </div>
            ) : (
              <AnimatePresence initial={false}>
                {activeMobileOrders.map((ord) => (
                  <OrderCard
                    key={ord.id}
                    ord={ord}
                    isOwner={isOwner}
                    savingKey={savingKey}
                    isHighlighted={Boolean(highlightedOrderIds[ord.id])}
                    onRunAction={onRunAction}
                    onStartReject={openReject}
                  />
                ))}
              </AnimatePresence>
            )}
          </div>

          {/* Desktop 4-Column Live Gliding Board */}
          <div className="hidden gap-3.5 lg:grid lg:grid-cols-2 2xl:grid-cols-4">
            {COLUMNS.map((col) => {
              const list = byColumn[col.id];
              return (
                <div
                  key={col.id}
                  className="flex min-h-[320px] flex-col rounded-[24px] bg-[#EBE4D8]/65 p-3"
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-extrabold uppercase ${col.accent}`}
                    >
                      {col.label}
                    </span>
                    <span className="text-xs font-extrabold text-[#665B54]">{list.length}</span>
                  </div>

                  <div className="space-y-3">
                    {list.length === 0 ? (
                      <div className="rounded-[18px] border border-dashed border-black/15 bg-white/60 p-5 text-center text-xs font-semibold text-[#665B54]">
                        Empty column
                      </div>
                    ) : (
                      <AnimatePresence initial={false}>
                        {list.map((ord) => (
                          <OrderCard
                            key={ord.id}
                            ord={ord}
                            isOwner={isOwner}
                            savingKey={savingKey}
                            isHighlighted={Boolean(highlightedOrderIds[ord.id])}
                            onRunAction={onRunAction}
                            onStartReject={openReject}
                          />
                        ))}
                      </AnimatePresence>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </LayoutGroup>
      )}

      {/* Reject With Reason Sheet */}
      <AnimatePresence>
        {rejectTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setRejectTarget(null)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center"
          >
            <motion.div
              initial={prefersReduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { y: 20, opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-[26px] bg-white p-5 text-[#17120F] shadow-2xl"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-extrabold text-red-700 uppercase">
                    {rejectTarget.mode === 'upi' ? 'Decline UPI Payment' : 'Reject Order'}
                  </p>
                  <h3 className="font-display mt-0.5 text-xl uppercase">
                    {rejectTarget.ord.id} · {rejectTarget.ord.customer_name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  aria-label="Close reject modal"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F6F2EB]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="mt-2 text-xs text-[#665B54]">
                Pick or write a short reason shown to the customer on their order tracker:
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {REJECT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRejectReason(preset)}
                    className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                      rejectReason === preset
                        ? 'bg-[#17120F] text-[#F2B400]'
                        : 'bg-[#F6F2EB] text-[#17120F]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <textarea
                rows={2}
                maxLength={160}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Type custom reason for customer..."
                className="mt-3 w-full rounded-[14px] bg-[#F6F2EB] p-3 text-xs font-semibold text-[#17120F]"
              />

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="min-h-[44px] flex-1 rounded-full bg-[#F6F2EB] text-xs font-bold text-[#17120F]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmReject}
                  className="min-h-[44px] flex-1 rounded-full bg-red-600 text-xs font-extrabold text-white"
                >
                  Confirm Reject
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
