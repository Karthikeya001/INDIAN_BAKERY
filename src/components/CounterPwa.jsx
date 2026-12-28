import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellRing,
  Cake,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  Lock,
  MapPin,
  MessageCircle,
  Monitor,
  PackageCheck,
  Phone,
  Printer,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Smartphone,
  Sun,
  Volume2,
  VolumeX,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { startBackgroundHeartbeatTimer } from '../utils/backgroundHeartbeat';
import { getConfirmableNewOrders, shouldAlarmRingForOrders } from '../utils/counterAlerts';
import {
  registerAppServiceWorker,
  requestCounterWakeLock,
  subscribeDevicePush,
} from '../utils/pwaInstall';
import { playOrderChime, unlockOrderChime } from '../utils/sound';
import { printThermalOrderSlip } from '../utils/thermalPrint';
import AdminMenuTab from './AdminMenuTab';
import GoogleOneTap from './GoogleOneTap';
import LiveTableFloorBoard from './LiveTableFloorBoard';
import PwaInstallGuideModal from './PwaInstallGuideModal';
import TableQrGalleryModal from './TableQrGalleryModal';

function getPaymentBadge(ord) {
  if (ord.payment_status === 'paid') {
    return {
      label: ord.payment_method === 'UPI_UTR' ? 'Paid UPI' : 'Paid Cash',
      cls: 'bg-emerald-600 text-white',
    };
  }
  if (ord.payment_status === 'pending_upi_verification') {
    return { label: 'Check Bank UTR', cls: 'bg-[#F2B400] text-[#17120F]' };
  }
  if (ord.payment_status === 'awaiting_upi_payment') {
    return { label: 'Awaiting Customer UPI', cls: 'bg-amber-100 text-amber-900 ring-1 ring-amber-400' };
  }
  if (ord.payment_status === 'refund_due') {
    return { label: 'Refund Due', cls: 'bg-red-600 text-white' };
  }
  if (ord.payment_status === 'rejected') {
    return { label: 'Payment Rejected', cls: 'bg-red-100 text-red-800' };
  }
  return { label: 'Pay at Counter', cls: 'bg-slate-800 text-white' };
}

function buildCustomerWaUrl(ord) {
  const digits = String(ord.customer_phone || '').replace(/\D/g, '').slice(-10);
  if (!digits) return null;
  const msg = `Hi ${ord.customer_name}, update on your Indian Bakery order ${ord.id} (₹${ord.subtotal}): Status is now ${ord.order_status.toUpperCase()}.`;
  return `https://wa.me/91${digits}?text=${encodeURIComponent(msg)}`;
}

function LargeCounterOrderCard({ ord, storeSettings, savingKey, onRunAction }) {
  const dueAmount =
    ord.advance_due > 0 && ord.advance_due < ord.subtotal ? ord.advance_due : ord.subtotal;
  const isPaid = ord.payment_status === 'paid';
  const collectedAmt = isPaid
    ? Number(ord.verified_amount ?? ord.advance_due ?? ord.subtotal ?? 0)
    : 0;
  const remainingCashDue = Math.max(0, Number(ord.subtotal || 0) - collectedAmt);
  const isFullyPaid = isPaid && remainingCashDue === 0;
  const isUpi = ord.payment_method === 'UPI_UTR';
  const isAwaitingUpi = ord.payment_status === 'awaiting_upi_payment';
  const isRejectedPay = ord.payment_status === 'rejected';
  const payBadge = getPaymentBadge(ord);
  const busy = savingKey === ord.id;
  const waUrl = buildCustomerWaUrl(ord);

  const [payOpen, setPayOpen] = useState(false);
  const [cashAmount, setCashAmount] = useState(String(remainingCashDue || dueAmount));
  const [bankAmount, setBankAmount] = useState(String(dueAmount));
  const [bankUtr, setBankUtr] = useState(ord.upi_utr || '');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('Item is sold out right now');
  const [guestAlertStatus, setGuestAlertStatus] = useState(null); // { sent, message, fallbackWaUrl }

  const canConfirmOrder =
    ord.order_status === 'new' &&
    !isAwaitingUpi &&
    !isRejectedPay &&
    (!isUpi || isPaid);
  const canMarkReady =
    (ord.order_status === 'accepted' || ord.order_status === 'preparing') && !isRejectedPay;
  const canHandOver = ord.order_status === 'ready' && isFullyPaid;

  return (
    <article
      className={`rounded-[24px] bg-white p-5 shadow-md ${
        ord.order_status === 'new' && !isAwaitingUpi
          ? 'ring-3 ring-[#F2B400]'
          : ord.payment_status === 'refund_due'
            ? 'ring-2 ring-red-500'
            : 'ring-1 ring-black/10'
      }`}
    >
      {/* Card Top: Order ID + Amount Due + Payment Badge */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display text-2xl leading-none uppercase text-[#17120F]">
              {ord.id}
            </span>
            <span className="rounded-full bg-[#17120F] px-3 py-1 text-xs font-extrabold text-[#F2B400]">
              {ord.order_mode}
              {ord.table_number ? ` · ${ord.table_number}` : ''}
              {ord.guest_count > 1 ? ` · ${ord.guest_count} People` : ''}
              {ord.dining_preference ? ` · ${ord.dining_preference}` : ''}
            </span>
            {ord.is_eggless_order && (
              <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-extrabold text-white uppercase">
                100% Eggless
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs font-bold text-[#665B54]">
            {new Date(ord.created_at).toLocaleTimeString('en-IN', {
              timeZone: 'Asia/Kolkata',
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            · Step: <span className="uppercase text-[#17120F]">{ord.order_status}</span>
          </p>
        </div>

        <div className="text-right">
          <p className="font-display text-3xl leading-none text-[#17120F]">₹{dueAmount}</p>
          {dueAmount < ord.subtotal && (
            <p className="mt-0.5 text-[11px] font-bold text-[#665B54]">
              of ₹{ord.subtotal} total
            </p>
          )}
          <span
            className={`mt-1.5 inline-block rounded-full px-3 py-1 text-xs font-extrabold uppercase ${payBadge.cls}`}
          >
            {payBadge.label}
          </span>
        </div>
      </div>

      {/* Items List */}
      <div className="mt-4 rounded-[18px] bg-[#F6F2EB] p-3.5">
        <p className="text-[11px] font-extrabold tracking-wider text-[#665B54] uppercase">
          Items
        </p>
        <ul className="mt-1.5 space-y-1.5 text-sm font-bold text-[#17120F]">
          {(ord.items || []).map((it, idx) => (
            <li key={`${ord.id}-it-${idx}`} className="flex items-start justify-between gap-2">
              <span>
                <span className="mr-1.5 inline-block rounded bg-[#17120F] px-1.5 py-0.5 text-xs text-white">
                  {it.qty}×
                </span>
                {it.name}
                {it.selectedSize ? ` (${it.selectedSize})` : ''}
                {it.selectedVariant ? ` · ${it.selectedVariant}` : ''}
                {it.personalNote ? ` — "${it.personalNote}"` : ''}
              </span>
              {it.unitPrice > 0 && (
                <span className="shrink-0 text-xs text-[#665B54]">
                  ₹{it.unitPrice * (it.qty || 1)}
                </span>
              )}
            </li>
          ))}
        </ul>
        {ord.notes && (
          <p className="mt-2 rounded-[10px] bg-white px-2.5 py-1.5 text-xs font-bold text-[#A05D29]">
            Note: {ord.notes}
          </p>
        )}
      </div>

      {/* Customer, Phone & Address */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-black/8 px-3.5 py-2.5 text-xs">
        <div className="min-w-0">
          <p className="text-sm font-extrabold text-[#17120F]">{ord.customer_name}</p>
          {ord.delivery_address ? (
            <p className="mt-0.5 flex items-start gap-1 font-semibold text-[#4B423D]">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              <span>{ord.delivery_address}</span>
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] font-semibold text-[#665B54]">
              {ord.order_mode}
              {ord.pickup_date ? ` · Pickup ${ord.pickup_date} (${ord.pickup_slot})` : ''}
            </p>
          )}
          {ord.upi_utr && (
            <p className="mt-1 font-mono text-[11px] font-extrabold text-[#17120F]">
              Customer UTR: {ord.upi_utr}
            </p>
          )}
        </div>

        <div className="flex flex-wrap shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => printThermalOrderSlip(ord, storeSettings)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#17120F] px-3.5 text-xs font-extrabold text-[#F2B400]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>58mm Slip</span>
          </button>
          {ord.customer_phone && (
            <a
              href={`tel:${ord.customer_phone}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#F6F2EB] px-3.5 text-xs font-extrabold text-[#17120F]"
            >
              <Phone className="h-3.5 w-3.5" />
              <span>{ord.customer_phone}</span>
            </a>
          )}
          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-extrabold text-white"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>WhatsApp</span>
            </a>
          )}
        </div>
      </div>

      {/* Inline Payment Received Drawer (Cash or Bank UTR Check) */}
      {payOpen && !isPaid && (
        <div className="mt-3 rounded-[18px] border-2 border-[#17120F] bg-[#FFFBEB] p-3.5 text-xs">
          {isUpi && !isPaid ? (
            <div className="space-y-2.5">
              <p className="font-extrabold text-[#17120F]">
                Match Bank App Credit (Expected: ₹{dueAmount}, Customer UTR: {ord.upi_utr || 'not submitted'})
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="number"
                  value={bankAmount}
                  onChange={(e) => setBankAmount(e.target.value)}
                  placeholder="Bank ₹ received"
                  className="min-h-[44px] rounded-[12px] bg-white px-3 text-sm font-extrabold ring-1 ring-black/15"
                />
                <input
                  type="text"
                  value={bankUtr}
                  onChange={(e) => setBankUtr(e.target.value)}
                  placeholder="UTR seen in bank app"
                  className="min-h-[44px] rounded-[12px] bg-white px-3 font-mono text-sm font-extrabold uppercase ring-1 ring-black/15"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await onRunAction({
                      action: 'verify_upi_payment',
                      orderId: ord.id,
                      enteredAmount: Number(bankAmount),
                      enteredUtr: bankUtr,
                    });
                    if (ok) setPayOpen(false);
                  }}
                  className="min-h-[44px] flex-1 rounded-full bg-emerald-600 px-4 text-xs font-extrabold text-white"
                >
                  Confirm Bank Match
                </button>
                <button
                  type="button"
                  onClick={() => setPayOpen(false)}
                  className="min-h-[44px] rounded-full bg-white px-4 text-xs font-bold ring-1 ring-black/15"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="font-extrabold text-[#17120F]">
                Record Cash Received at Counter (Remaining Due: ₹{remainingCashDue || dueAmount})
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="number"
                  value={cashAmount}
                  onChange={(e) => setCashAmount(e.target.value)}
                  className="min-h-[44px] w-36 rounded-[12px] bg-white px-3 text-sm font-extrabold ring-1 ring-black/15"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await onRunAction({
                      action: 'record_cash_payment',
                      orderId: ord.id,
                      enteredAmount: Number(cashAmount),
                    });
                    if (ok) setPayOpen(false);
                  }}
                  className="min-h-[44px] flex-1 rounded-full bg-emerald-600 px-4 text-xs font-extrabold text-white"
                >
                  Confirm Cash ₹{cashAmount}
                </button>
                <button
                  type="button"
                  onClick={() => setPayOpen(false)}
                  className="min-h-[44px] rounded-full bg-white px-4 text-xs font-bold ring-1 ring-black/15"
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Cancel Drawer */}
      {cancelOpen && (
        <div className="mt-3 rounded-[18px] border border-red-300 bg-red-50 p-3 text-xs">
          <p className="font-extrabold text-red-900">Reason to Cancel / Reject:</p>
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            className="mt-1.5 min-h-[42px] w-full rounded-[12px] bg-white px-3 text-xs font-bold ring-1 ring-red-200"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const ok = await onRunAction({
                  action: 'update_order',
                  orderId: ord.id,
                  orderStatus: 'cancelled',
                  rejectReason: cancelReason,
                });
                if (ok) setCancelOpen(false);
              }}
              className="min-h-[40px] flex-1 rounded-full bg-red-600 px-4 font-extrabold text-white"
            >
              Confirm Cancel
            </button>
            <button
              type="button"
              onClick={() => setCancelOpen(false)}
              className="min-h-[40px] rounded-full bg-white px-4 font-bold"
            >
              Back
            </button>
          </div>
        </div>
      )}

      {/* Four Big Counter Action Buttons */}
      {ord.order_status !== 'completed' && ord.order_status !== 'cancelled' && (
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {/* 1. CONFIRM */}
          <button
            type="button"
            disabled={busy || !canConfirmOrder}
            onClick={() =>
              onRunAction({
                action: 'update_order',
                orderId: ord.id,
                orderStatus: 'accepted',
              })
            }
            className="flex min-h-[54px] items-center justify-center gap-1.5 rounded-[16px] bg-[#17120F] px-3 text-sm font-extrabold text-[#F2B400] shadow disabled:cursor-not-allowed disabled:opacity-35"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Confirm</span>
          </button>

          {/* 2. PAYMENT RECEIVED */}
          <button
            type="button"
            disabled={busy || isFullyPaid || isAwaitingUpi}
            onClick={() => setPayOpen((v) => !v)}
            className={`flex min-h-[54px] items-center justify-center gap-1.5 rounded-[16px] px-3 text-sm font-extrabold shadow disabled:cursor-not-allowed disabled:opacity-40 ${
              isFullyPaid
                ? 'bg-emerald-100 text-emerald-900'
                : 'bg-[#F2B400] text-[#17120F]'
            }`}
          >
            <span>
              {isFullyPaid
                ? 'Paid Full'
                : isPaid && remainingCashDue > 0
                  ? `Collect Balance ₹${remainingCashDue}`
                  : 'Payment Received'}
            </span>
          </button>

          {/* 3. READY */}
          <button
            type="button"
            disabled={busy || !canMarkReady}
            onClick={() =>
              onRunAction({
                action: 'update_order',
                orderId: ord.id,
                orderStatus: 'ready',
              })
            }
            className="flex min-h-[54px] items-center justify-center gap-1.5 rounded-[16px] bg-blue-600 px-3 text-sm font-extrabold text-white shadow disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChefHat className="h-4 w-4 shrink-0" />
            <span>Ready</span>
          </button>

          {/* 4. HANDED OVER */}
          <button
            type="button"
            disabled={busy || !canHandOver}
            onClick={() =>
              onRunAction({
                action: 'update_order',
                orderId: ord.id,
                orderStatus: 'completed',
              })
            }
            className="flex min-h-[54px] items-center justify-center gap-1.5 rounded-[16px] bg-emerald-600 px-3 text-sm font-extrabold text-white shadow disabled:cursor-not-allowed disabled:opacity-35"
          >
            <PackageCheck className="h-4 w-4 shrink-0" />
            <span>Handed Over</span>
          </button>
        </div>
      )}

      {ord.order_status !== 'completed' && ord.order_status !== 'cancelled' && (
        <div className="mt-2.5 space-y-2">
          {['accepted', 'preparing', 'ready'].includes(ord.order_status) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[#FFFBEB] px-3 py-2 text-xs ring-1 ring-[#F2B400]/45">
              <span className="font-bold text-[#17120F]">
                {guestAlertStatus
                  ? guestAlertStatus.sent > 0
                    ? `Sent phone notification to ${ord.customer_name}!`
                    : 'Guest did not enable phone alerts — send WhatsApp ready alert:'
                  : 'Alert customer that their order is ready / being served:'}
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const res = await onRunAction({
                      action: 'notify_customer_order',
                      orderId: ord.id,
                    });
                    const token = String(ord.id || '').slice(-4);
                    const digits = String(ord.customer_phone || '').replace(/\D/g, '').slice(-10);
                    const isTable =
                      ord.order_mode === 'Dine-In' && ord.dining_preference !== 'Takeaway Parcel';
                    const msg = isTable
                      ? `Hi ${ord.customer_name}, your Order #${token} is READY! Bringing it to ${ord.table_number || 'your table'} now!`
                      : `Hi ${ord.customer_name}, your Order #${token} is READY for pickup at the Indian Bakery Counter!`;
                    const waReady =
                      digits.length === 10
                        ? `https://wa.me/91${digits}?text=${encodeURIComponent(msg)}`
                        : null;
                    setGuestAlertStatus({
                      sent: Number(res?.sent || 0),
                      message: res?.message || msg,
                      fallbackWaUrl: waReady,
                    });
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#17120F] px-3.5 text-[11px] font-extrabold text-[#F2B400]"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  <span>{busy ? 'Sending...' : 'Alert Guest (Ready)'}</span>
                </button>
                {guestAlertStatus?.fallbackWaUrl && (
                  <a
                    href={guestAlertStatus.fallbackWaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-emerald-600 px-3 text-[11px] font-extrabold text-white"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>WhatsApp Ready</span>
                  </a>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between text-[11px] font-bold text-[#665B54]">
            <span>
              {ord.order_status === 'ready' && !isFullyPaid
                ? `Collect full ₹${ord.subtotal} ("Payment Received") to unlock Handed Over.`
                : isUpi && !isPaid && ord.order_status === 'new'
                  ? 'Tap "Payment Received" to check Bank UTR first.'
                  : ''}
            </span>
            <button
              type="button"
              onClick={() => setCancelOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-red-700 hover:underline"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

export default function CounterPwa({
  user,
  authMeta = { authConfigured: true, ownerConfigured: true },
  onAuthChange,
  onBackToStore,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [savingId, setSavingId] = useState('');
  const [view, setView] = useState('orders'); // 'orders' | 'stock'
  const [filterMode, setFilterMode] = useState('active'); // 'active' | 'new' | 'all'
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [lastSyncAt, setLastSyncAt] = useState('');

  // Screen Wake Lock
  const [wakeActive, setWakeActive] = useState(false);
  const [wakeSupported, setWakeSupported] = useState(true);
  const wakeSentinelRef = useRef(null);

  // Repeating alarm until accepted
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [silencedSignature, setSilencedSignature] = useState('');
  const [soundBlockedHint, setSoundBlockedHint] = useState(false);

  // Push notifications & install modal
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [installOpen, setInstallOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const hasAccess = Boolean(user?.isOwner || user?.isStaff);

  const fetchSnapshot = async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setErr('');
    }
    try {
      const res = await fetch('/api/admin', { credentials: 'include', cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIsOffline(true);
        if (!silent) setErr(json.error || `Server error ${res.status}`);
        return;
      }
      setIsOffline(false);
      setLastSyncAt(new Date().toISOString());
      setData(json);
    } catch {
      setIsOffline(true);
      if (!silent) setErr('Network error connecting to Bakery Counter server.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Register Counter SW + listen for beforeinstallprompt
  useEffect(() => {
    registerAppServiceWorker({ swPath: '/counter-sw.js', scope: '/counter' }).then((reg) => {
      reg?.pushManager?.getSubscription().then((s) => {
        if (s) setPushSubscribed(true);
      });
    });

    const onPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  // Keep Counter screen awake while visible
  useEffect(() => {
    if (!hasAccess) return undefined;
    let active = true;
    const acquire = async () => {
      const res = await requestCounterWakeLock();
      if (!active) return;
      setWakeSupported(res.supported);
      wakeSentinelRef.current = res.sentinel;
      setWakeActive(Boolean(res.sentinel));
      res.sentinel?.addEventListener?.('release', () => {
        setWakeActive(false);
      });
    };
    acquire();

    const onVis = () => {
      if (document.visibilityState === 'visible') {
        acquire();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
      wakeSentinelRef.current?.release?.().catch(() => {});
    };
  }, [hasAccess]);

  // Network listeners + 15s live poll + 30s counter heartbeat
  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      if (hasAccess) fetchSnapshot({ silent: true });
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [hasAccess]);

  useEffect(() => {
    if (!hasAccess) {
      setLoading(false);
      return undefined;
    }
    fetchSnapshot();
    const sendHeartbeat = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      try {
        const hb = await fetch('/api/admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ action: 'heartbeat', appKind: 'counter' }),
        });
        if (hb.ok) {
          setIsOffline(false);
          setLastSyncAt(new Date().toISOString());
        } else {
          setIsOffline(true);
        }
      } catch {
        setIsOffline(true);
      }
    };
    const pollId = setInterval(() => {
      if (document.visibilityState === 'visible') fetchSnapshot({ silent: true });
    }, 5000);
    sendHeartbeat();
    const stopHbTimer = startBackgroundHeartbeatTimer(sendHeartbeat, 25000);
    const onVisHb = () => {
      if (document.visibilityState === 'visible') sendHeartbeat();
    };
    const onGestureUnlock = () => {
      unlockOrderChime().then((ok) => {
        if (ok) setSoundBlockedHint(false);
      });
    };
    document.addEventListener('visibilitychange', onVisHb);
    window.addEventListener('pointerdown', onGestureUnlock, { passive: true });
    return () => {
      clearInterval(pollId);
      stopHbTimer();
      document.removeEventListener('visibilitychange', onVisHb);
      window.removeEventListener('pointerdown', onGestureUnlock);
    };
  }, [hasAccess]);

  // Confirmable new orders + repeating sound until someone accepts
  const confirmableNewOrders = useMemo(
    () => getConfirmableNewOrders(data?.orders || []),
    [data?.orders]
  );
  const newSignature = useMemo(
    () => confirmableNewOrders.map((o) => o.id).join(','),
    [confirmableNewOrders]
  );
  const alarmShouldRing = useMemo(
    () =>
      soundEnabled &&
      shouldAlarmRingForOrders(data?.orders || []) &&
      newSignature !== '' &&
      newSignature !== silencedSignature,
    [soundEnabled, data?.orders, newSignature, silencedSignature]
  );

  // Re-arm automatically if another brand new order arrives after muting a previous batch
  useEffect(() => {
    if (silencedSignature && newSignature && newSignature !== silencedSignature) {
      const prevSet = new Set(silencedSignature.split(','));
      const hasAddedOrder = confirmableNewOrders.some((o) => !prevSet.has(o.id));
      if (hasAddedOrder) setSilencedSignature('');
    } else if (!newSignature && silencedSignature) {
      setSilencedSignature('');
    }
  }, [newSignature, silencedSignature, confirmableNewOrders]);

  useEffect(() => {
    if (!alarmShouldRing) return undefined;
    const ringOnce = () => {
      const ok = playOrderChime();
      if (!ok) setSoundBlockedHint(true);
      else setSoundBlockedHint(false);
    };
    ringOnce();
    const timer = setInterval(ringOnce, 4500);
    return () => clearInterval(timer);
  }, [alarmShouldRing]);

  const runAction = async (payload) => {
    const key = payload.orderId || payload.itemId || 'action';
    setSavingId(key);
    setErr('');
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json.error || 'Counter action failed on server.');
        return false;
      }
      await fetchSnapshot({ silent: true });
      return json || true;
    } catch {
      setErr('Network error running counter action.');
      return false;
    } finally {
      setSavingId('');
    }
  };

  const filteredOrders = useMemo(() => {
    const list = data?.orders || [];
    if (filterMode === 'new') {
      return list.filter((o) => o.order_status === 'new');
    }
    if (filterMode === 'active') {
      return list.filter(
        (o) =>
          ['new', 'accepted', 'preparing', 'ready'].includes(o.order_status) ||
          o.payment_status === 'refund_due'
      );
    }
    return list;
  }, [data?.orders, filterMode]);

  if (!user || !hasAccess) {
    return (
      <div className="min-h-screen bg-[#0B2219] px-4 py-12 text-white">
        <div className="mx-auto max-w-md rounded-[28px] border border-emerald-500/35 bg-[#102E22] p-6 text-center shadow-2xl">
          <img
            src="/icons/counter-192.png"
            alt="IB Counter"
            className="mx-auto h-16 w-16 rounded-2xl shadow-lg"
          />
          <h1 className="font-display mt-3 text-2xl uppercase">IB Counter App</h1>
          <p className="mt-2 text-xs leading-relaxed text-white/80">
            {!authMeta.ownerConfigured
              ? 'Server OWNER_EMAIL is missing.'
              : user
                ? `Signed in as ${user.email}, which is not authorized Counter Staff or Owner.`
                : 'Sign in with your authorized Bakery Counter Staff or Owner Google account.'}
          </p>
          <div className="mt-5 flex flex-col items-center gap-3">
            <GoogleOneTap user={user} onAuthChange={onAuthChange} promptEnabled={!user} />
            {user && (
              <button
                type="button"
                onClick={async () => {
                  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
                  onAuthChange(null);
                }}
                className="min-h-[42px] rounded-full bg-emerald-500 px-5 text-xs font-extrabold text-[#0B2219]"
              >
                Switch Google Account
              </button>
            )}
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex min-h-[42px] items-center gap-1.5 text-xs font-bold text-white/75 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Customer Storefront</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={() => {
        unlockOrderChime().then((unlocked) => {
          if (unlocked) {
            if (soundEnabled && soundBlockedHint) {
              playOrderChime();
            }
            setSoundBlockedHint(false);
          }
        });
      }}
      className="min-h-screen bg-[#F3F5F2] pb-20 text-[#17120F]"
    >
      <header className="sticky top-0 z-30 bg-[#0B2219] px-3 py-3 text-white shadow-lg sm:px-5">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/counter-192.png"
              alt="IB Counter"
              className="h-10 w-10 rounded-xl ring-1 ring-white/20"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg uppercase leading-none">IB Counter</h1>
                <span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-extrabold text-[#0B2219] uppercase">
                  {user.isOwner ? 'Owner' : 'Staff'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-white/70">
                {lastSyncAt
                  ? `Live · ${new Date(lastSyncAt).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : 'Syncing...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Screen Awake Indicator */}
            <button
              type="button"
              onClick={async () => {
                const res = await requestCounterWakeLock();
                wakeSentinelRef.current = res.sentinel;
                setWakeActive(Boolean(res.sentinel));
              }}
              className={`inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-[11px] font-extrabold ${
                wakeActive ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/40' : 'bg-white/12 text-white/80'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              <span>
                {!wakeSupported ? 'Awake N/A' : wakeActive ? 'Screen Awake' : 'Tap Awake'}
              </span>
            </button>

            {/* Repeating Alarm Control */}
            <button
              type="button"
              onClick={() => {
                if (alarmShouldRing) {
                  setSilencedSignature(newSignature);
                } else {
                  setSoundEnabled((v) => !v);
                  playOrderChime();
                }
              }}
              className={`inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-[11px] font-extrabold ${
                alarmShouldRing
                  ? 'animate-pulse bg-[#F2B400] text-[#17120F]'
                  : soundEnabled
                    ? 'bg-white/15 text-white'
                    : 'bg-red-500/30 text-red-100'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span>
                {alarmShouldRing
                  ? `Ringing (${confirmableNewOrders.length}) · Mute`
                  : soundEnabled
                    ? 'Alarm ON'
                    : 'Alarm OFF'}
              </span>
            </button>

            {/* Push Alerts Button */}
            <button
              type="button"
              onClick={async () => {
                const res = await subscribeDevicePush({
                  swPath: '/counter-sw.js',
                  scope: '/counter',
                  appKind: 'counter',
                  publicVapidKey: data?.pushMeta?.publicKey || import.meta.env.VITE_VAPID_PUBLIC_KEY || '',
                });
                if (res.ok) {
                  setPushSubscribed(true);
                  setPushMsg('Push alerts active on this counter device!');
                } else {
                  setPushMsg(res.error);
                }
              }}
              className={`inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-[11px] font-extrabold ${
                pushSubscribed ? 'bg-emerald-600 text-white' : 'bg-white/15 text-white'
              }`}
            >
              {pushSubscribed ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
              <span>{pushSubscribed ? 'Push ON' : 'Push Alerts'}</span>
            </button>

            {/* Install PWA Button */}
            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-white px-3 text-[11px] font-extrabold text-[#0B2219]"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Install App</span>
            </button>

            <button
              type="button"
              onClick={() => fetchSnapshot()}
              aria-label="Refresh counter orders"
              className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-white/15 text-white"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Sub-Nav Bar */}
        <div className="mx-auto mt-3 flex max-w-5xl items-center justify-between gap-2">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setView('orders')}
              className={`min-h-[40px] rounded-full px-4 text-xs font-extrabold ${
                view === 'orders' ? 'bg-emerald-500 text-[#0B2219]' : 'bg-white/12 text-white'
              }`}
            >
              Orders ({(data?.orders || []).filter((o) => ['new', 'accepted', 'preparing', 'ready'].includes(o.order_status)).length})
            </button>
            <button
              type="button"
              onClick={() => setView('stock')}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-extrabold ${
                view === 'stock' ? 'bg-emerald-500 text-[#0B2219]' : 'bg-white/12 text-white'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Sold-Out Toggle</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-2 text-[11px] font-extrabold text-white hover:bg-white/25"
            >
              <QrCode className="h-3.5 w-3.5 text-[#F2B400]" />
              <span>
                All Table QRs ({Array.isArray(data?.settings?.saved_table_qrs) ? data.settings.saved_table_qrs.length : 0})
              </span>
            </button>
            <a
              href="/token"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-2 text-[11px] font-extrabold text-white"
            >
              <Monitor className="h-3.5 w-3.5 text-[#F2B400]" />
              <span>TV Token Board</span>
            </a>
            {user.isOwner && (
              <a
                href="/owner"
                className="min-h-[38px] rounded-full bg-[#F2B400] px-3.5 py-2 text-[11px] font-extrabold text-[#17120F]"
              >
                Open IB Owner
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3 pt-4 sm:px-5">
        {/* Big Red Offline Warning */}
        {isOffline && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-red-600 px-5 py-4 text-white shadow-xl"
          >
            <div className="flex items-start gap-3">
              <WifiOff className="mt-0.5 h-6 w-6 shrink-0" />
              <div>
                <p className="font-display text-xl uppercase">Offline · Not Receiving Orders</p>
                <p className="mt-0.5 text-xs font-bold">
                  Last update:{' '}
                  {lastSyncAt
                    ? new Date(lastSyncAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
                    : 'Not synced yet'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => fetchSnapshot()}
              className="min-h-[42px] rounded-full bg-white px-4 text-xs font-extrabold text-red-700"
            >
              Retry
            </button>
          </div>
        )}

        {pushMsg && (
          <div className="mb-3 flex items-center justify-between rounded-[16px] bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 ring-1 ring-emerald-200">
            <span>{pushMsg}</span>
            <button type="button" onClick={() => setPushMsg('')} className="underline">
              OK
            </button>
          </div>
        )}

        {err && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded-[18px] bg-red-50 px-4 py-3 text-xs font-extrabold text-red-800 ring-1 ring-red-300"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {err}
            </span>
            <button type="button" onClick={() => setErr('')} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {soundBlockedHint && soundEnabled && (
          <button
            type="button"
            onClick={async () => {
              const ok = await unlockOrderChime();
              if (ok) {
                playOrderChime();
                setSoundBlockedHint(false);
              }
            }}
            className="mb-4 flex w-full items-center justify-between gap-3 rounded-[20px] border-2 border-[#F2B400] bg-[#17120F] px-4 py-3 text-left text-xs font-extrabold text-[#F2B400] shadow-lg"
          >
            <span className="inline-flex items-center gap-2">
              <Volume2 className="h-4 w-4 shrink-0 animate-bounce" />
              <span>Browser paused ringtone autoplay — Tap here once to turn ON loud New-Order Alarm!</span>
            </span>
            <span className="shrink-0 rounded-full bg-[#F2B400] px-3 py-1 text-[11px] text-[#17120F]">
              Enable Bell
            </span>
          </button>
        )}

        {/* Prominent New Customer Order Alert Banner */}
        {confirmableNewOrders.length > 0 && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[24px] border-2 border-[#F2B400] bg-[#2D1F08] px-5 py-4 text-white shadow-xl"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 animate-pulse items-center justify-center rounded-full bg-[#F2B400] text-[#17120F]">
                <BellRing className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
                  New Customer Order Arrived ({confirmableNewOrders.length})
                </p>
                <p className="truncate text-sm font-extrabold">
                  Token #{String(confirmableNewOrders[0].id || '').slice(-4)} ·{' '}
                  {confirmableNewOrders[0].table_number || confirmableNewOrders[0].order_mode} ·{' '}
                  {confirmableNewOrders[0].customer_name} · ₹{confirmableNewOrders[0].subtotal}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={savingId === confirmableNewOrders[0].id}
                onClick={async () => {
                  await unlockOrderChime();
                  runAction({
                    action: 'update_order',
                    orderId: confirmableNewOrders[0].id,
                    status: 'accepted',
                  });
                }}
                className="min-h-[42px] rounded-full bg-emerald-500 px-4 text-xs font-extrabold text-white shadow"
              >
                Confirm Order Now ✓
              </button>
              <button
                type="button"
                onClick={() => setSilencedSignature(newSignature)}
                className="min-h-[42px] rounded-full bg-white/15 px-4 text-xs font-bold text-white"
              >
                Mute Bell
              </button>
            </div>
          </div>
        )}

        {/* Today's Birthdays 1-Tap Counter Strip (Free Daily Birthday Alerts) */}
        {Array.isArray(data?.todaysBirthdays) && data.todaysBirthdays.length > 0 && (
          <div className="mb-4 rounded-[22px] border border-[#F2B400] bg-[#17120F] p-4 text-white shadow-md">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#F2B400] uppercase">
              <Cake className="h-4 w-4" />
              <span>Today&apos;s Birthdays ({data.todaysBirthdays.length})</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {data.todaysBirthdays.map((b) => {
                const digits = String(b.phone || '').replace(/\D/g, '').slice(-10);
                const msg = `Happy Birthday ${b.name}! Your birthday treat & fresh celebration cakes are waiting at INDIAN BAKERY, Padmavathi Colony!`;
                return (
                  <div
                    key={b.sub}
                    className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs"
                  >
                    <span className="font-bold">{b.name}</span>
                    {digits.length === 10 && (
                      <a
                        href={`https://wa.me/91${digits}?text=${encodeURIComponent(msg)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-extrabold text-white"
                      >
                        <MessageCircle className="h-3 w-3" />
                        <span>Send Wish</span>
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick Fresh-Batch Live Countdown Controls */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[18px] bg-white px-4 py-2.5 text-xs shadow-sm ring-1 ring-black/8">
          <div className="flex items-center gap-1.5 font-extrabold text-[#17120F]">
            <Flame className="h-4 w-4 text-amber-600" />
            <span>
              {data?.settings?.fresh_batch_label &&
              data?.settings?.fresh_batch_until &&
              new Date(data.settings.fresh_batch_until).getTime() > Date.now()
                ? `Live Batch: ${data.settings.fresh_batch_label}`
                : 'Live Batch Banner: OFF'}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: 'Hot Chicken Puffs Ready in 15 mins!', mins: 15, text: 'Hot Puffs 15m' },
              { label: 'Fresh Chocolate Brownies Just Baked!', mins: 25, text: 'Fresh Brownies' },
              { label: '', mins: 0, text: 'Clear' },
            ].map((p) => (
              <button
                key={p.text}
                type="button"
                disabled={savingId === 'fresh_batch'}
                onClick={() =>
                  runAction({ action: 'set_fresh_batch', label: p.label, minutes: p.mins })
                }
                className="min-h-[32px] rounded-full bg-[#F6F2EB] px-3 text-[11px] font-extrabold text-[#17120F] hover:bg-[#EBE4D8]"
              >
                {p.text}
              </button>
            ))}
          </div>
        </div>

        {view === 'orders' ? (
          <>
            <div className="mb-5">
              <LiveTableFloorBoard
                orders={data?.orders || []}
                savedTableQrs={data?.settings?.saved_table_qrs || []}
                savingKey={savingId}
                allowQuickActions={true}
                onRunAction={runAction}
                onSelectOrder={() => setFilterMode('all')}
              />
            </div>

            <div className="mb-4 flex flex-wrap gap-2">
              {[
                { id: 'active', label: 'Active Queue' },
                { id: 'new', label: `New (${(data?.orders || []).filter((o) => o.order_status === 'new').length})` },
                { id: 'all', label: 'All Recent' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setFilterMode(pill.id)}
                  className={`min-h-[40px] rounded-full px-4 text-xs font-extrabold ${
                    filterMode === pill.id
                      ? 'bg-[#17120F] text-[#F2B400]'
                      : 'bg-white text-[#17120F] ring-1 ring-black/10'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="rounded-[26px] bg-white p-8 text-center shadow-sm">
                <Clock className="mx-auto h-8 w-8 text-emerald-600" />
                <p className="mt-2 font-display text-xl uppercase">Counter Queue Is Clear</p>
                <p className="mt-1 text-xs text-[#665B54]">
                  New orders ring automatically and keep the screen awake while this app is open.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredOrders.map((ord) => (
                  <LargeCounterOrderCard
                    key={ord.id}
                    ord={ord}
                    storeSettings={data?.settings}
                    savingKey={savingId}
                    onRunAction={runAction}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <AdminMenuTab
            menuItems={data?.menuItems || []}
            isOwner={false}
            savingKey={savingId}
            onRunAction={runAction}
          />
        )}
      </main>

      {qrModalOpen && (
        <TableQrGalleryModal
          savedTableQrs={Array.isArray(data?.settings?.saved_table_qrs) ? data.settings.saved_table_qrs : []}
          tableQrEpoch={Number(data?.settings?.table_qr_epoch || 1)}
          shopName={data?.settings?.shop_name || 'INDIAN BAKERY'}
          isOwner={false}
          onClose={() => setQrModalOpen(false)}
        />
      )}

      {installOpen && (
        <PwaInstallGuideModal
          appName="IB Counter"
          appRoute="/counter"
          deferredPrompt={deferredPrompt}
          onTriggerNativeInstall={async () => {
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            await deferredPrompt.userChoice.catch(() => {});
            setDeferredPrompt(null);
            setInstallOpen(false);
          }}
          onClose={() => setInstallOpen(false)}
        />
      )}
    </div>
  );
}
