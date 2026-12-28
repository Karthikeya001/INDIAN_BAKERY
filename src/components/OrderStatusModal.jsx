import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Bell,
  Cake,
  CheckCircle2,
  Clock,
  History,
  MapPin,
  PackageCheck,
  Plus,
  RefreshCw,
  Repeat,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';
import { resolveStoreMeta } from '../utils/storeDisplay';
import AnimatedLoyaltyCard from './AnimatedLoyaltyCard';
import UpiQrCard from './UpiQrCard';

const STATUS_BADGES = {
  new: { label: 'Received by Counter', cls: 'bg-amber-500/20 text-amber-800' },
  accepted: { label: 'Confirmed by Counter', cls: 'bg-blue-500/20 text-blue-800' },
  preparing: { label: 'Baking / Packing', cls: 'bg-purple-500/20 text-purple-800' },
  ready: { label: 'Ready for Pickup / Table', cls: 'bg-emerald-500/20 text-emerald-800' },
  completed: { label: 'Completed', cls: 'bg-emerald-600 text-white' },
  cancelled: { label: 'Cancelled', cls: 'bg-red-500/20 text-red-700' },
};

const PAY_BADGES = {
  paid: { label: 'UPI / Cash Verified · Paid', cls: 'bg-emerald-500/20 text-emerald-800' },
  awaiting_upi_payment: { label: 'Awaiting UPI Payment', cls: 'bg-amber-500/20 text-amber-800' },
  pending_upi_verification: { label: 'UTR Unverified · Checking Bank', cls: 'bg-amber-500/20 text-amber-800' },
  unpaid_cod: { label: 'Pay at Counter', cls: 'bg-neutral-500/15 text-[var(--ink)]' },
  rejected: { label: 'UTR Not Matched', cls: 'bg-red-500/20 text-red-700' },
  refund_due: { label: 'Cancelled · Refund Due', cls: 'bg-amber-600 text-white' },
  refunded: { label: 'Refund Sent', cls: 'bg-emerald-600 text-white' },
};

function readLocalFlag(key) {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeLocalFlag(key) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, '1');
  } catch {
    // ignore storage limits
  }
}

function isCurrentOrder(ord) {
  if (!ord) return false;
  if (['new', 'accepted', 'preparing', 'ready'].includes(ord.order_status)) return true;
  if (ord.order_status === 'cancelled' && ord.payment_status === 'refund_due') return true;
  return false;
}

export default function OrderStatusModal({
  user,
  storeSettings,
  pushMeta = { configured: false, publicKey: '' },
  initialTab = 'current',
  quickUpsellProducts = [],
  onRequireSignIn,
  onReorder,
  onBrowseMenu,
  onQuickAddUpsell,
  onOpenVipStep,
  onOpenPostPaymentReview,
  onTabChange,
  onClose,
}) {
  const prefersReduced = useReducedMotion();
  const meta = resolveStoreMeta(storeSettings);
  const [activeTab, setActiveTab] = useState(() => (initialTab === 'past' ? 'past' : 'current'));
  const [orders, setOrders] = useState([]);
  const [loyalty, setLoyalty] = useState(null);
  const [custPushOn, setCustPushOn] = useState(false);
  const [birthdayOptIn, setBirthdayOptIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [utrDrafts, setUtrDrafts] = useState({});
  const [utrBusyId, setUtrBusyId] = useState('');
  const [utrErrorMap, setUtrErrorMap] = useState({});

  const bdayFlagKey = `ib_bday_done_${user?.sub || 'guest'}`;
  const alertFlagKey = `ib_alerts_done_${user?.sub || 'guest'}`;
  const [localBdayDone, setLocalBdayDone] = useState(() => readLocalFlag(bdayFlagKey));
  const [localAlertsDone, setLocalAlertsDone] = useState(() => readLocalFlag(alertFlagKey));

  const prevPayStatusRef = useRef(null);

  useEffect(() => {
    setLocalBdayDone(readLocalFlag(bdayFlagKey));
    setLocalAlertsDone(readLocalFlag(alertFlagKey));
  }, [bdayFlagKey, alertFlagKey]);

  useEffect(() => {
    if (initialTab === 'past' || initialTab === 'current') {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const switchTab = (next) => {
    setActiveTab(next);
    if (onTabChange) onTabChange(next);
  };

  const submitOrderUtr = async (ord) => {
    const cleanUtr = String(utrDrafts[ord.id] || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]{10,22}$/.test(cleanUtr)) {
      setUtrErrorMap((m) => ({ ...m, [ord.id]: 'Enter a valid 10–22 character UTR number.' }));
      return;
    }
    setUtrBusyId(ord.id);
    setUtrErrorMap((m) => ({ ...m, [ord.id]: '' }));
    try {
      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'submit_utr', orderId: ord.id, upiUtr: cleanUtr }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        setUtrErrorMap((m) => ({ ...m, [ord.id]: data.error || 'Could not submit UTR.' }));
        return;
      }
      setOrders((prev) => prev.map((o) => (o.id === ord.id ? data.order : o)));
    } catch {
      setUtrErrorMap((m) => ({ ...m, [ord.id]: 'Network error submitting UTR.' }));
    } finally {
      setUtrBusyId('');
    }
  };

  const loadOrders = useCallback(
    async ({ silent = false } = {}) => {
      if (!user) return;
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/orders', { credentials: 'include' });
        const data = await res.json().catch(() => ({}));
        if (res.ok && Array.isArray(data.orders)) {
          const prevMap = prevPayStatusRef.current;
          const nextMap = {};
          let newlyPaidOrder = null;
          for (const ord of data.orders) {
            nextMap[ord.id] = ord.payment_status;
            if (
              prevMap &&
              prevMap[ord.id] &&
              prevMap[ord.id] !== 'paid' &&
              ord.payment_status === 'paid' &&
              !readLocalFlag(`ib_paid_review_done_${ord.id}`)
            ) {
              newlyPaidOrder = ord;
            }
          }
          prevPayStatusRef.current = nextMap;
          setOrders(data.orders);
          if (data.loyalty) setLoyalty(data.loyalty);
          if (data.customerProfile) {
            const opted = Boolean(data.customerProfile.birthdayOptIn);
            setBirthdayOptIn(opted);
            if (opted) {
              writeLocalFlag(bdayFlagKey);
              setLocalBdayDone(true);
            }
          }
          if (newlyPaidOrder && onOpenPostPaymentReview) {
            onOpenPostPaymentReview(newlyPaidOrder);
          }
        }
      } catch {
        // ignore offline
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user, bdayFlagKey, onOpenPostPaymentReview]
  );

  useEffect(() => {
    loadOrders();
    if (!user) return undefined;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadOrders({ silent: true });
    }, 8000);
    return () => clearInterval(timer);
  }, [user, loadOrders]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .getRegistration('/')
      .then((reg) => reg?.pushManager?.getSubscription())
      .then((sub) => {
        if (sub) {
          setCustPushOn(true);
          writeLocalFlag(alertFlagKey);
          setLocalAlertsDone(true);
        }
      })
      .catch(() => {});
  }, [alertFlagKey]);

  const currentOrders = useMemo(() => orders.filter(isCurrentOrder), [orders]);
  const pastOrders = useMemo(() => orders.filter((o) => !isCurrentOrder(o)), [orders]);
  const displayedOrders = activeTab === 'past' ? pastOrders : currentOrders;

  const needsBirthdaySetup = Boolean(user && !birthdayOptIn && !localBdayDone);
  const needsAlertsSetup = Boolean(user && pushMeta?.configured && !custPushOn && !localAlertsDone);
  const showVipSetupCard = Boolean(onOpenVipStep && (needsBirthdaySetup || needsAlertsSetup));

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Current and Past Orders"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: 40, scale: 0.96, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        exit={prefersReduced ? { opacity: 0 } : { y: 30, opacity: 0 }}
        transition={{ duration: 0.35, ease: EASE_OUT }}
        className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-[32px] bg-[var(--canvas)] p-5 text-[var(--ink)] shadow-2xl sm:rounded-[32px] sm:p-7"
      >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wider text-[var(--accent)] uppercase">
              Live Order Tracker
            </p>
            <h2 className="font-display mt-1 text-2xl uppercase sm:text-3xl">
              {user ? `Hi, ${user.givenName || user.name}` : 'Your Orders'}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <button
                type="button"
                onClick={() => loadOrders()}
                aria-label="Refresh orders"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)]"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <motion.button
              whileTap={PRESS_TAP}
              onClick={onClose}
              aria-label="Close orders"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--card)] soft-card-shadow"
            >
              <X className="h-5 w-5" />
            </motion.button>
          </div>
        </div>

        {/* Dedicated Separate Buttons: Current Orders vs Past Orders */}
        {user && (
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-full bg-[var(--surface)] p-1.5">
            <button
              type="button"
              onClick={() => switchTab('current')}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-full px-3 text-xs font-extrabold transition ${
                activeTab === 'current'
                  ? 'bg-[#17120F] text-[#F2B400] shadow-md'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <PackageCheck className="h-4 w-4 shrink-0" />
              <span>Current Orders</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                  activeTab === 'current'
                    ? 'bg-[#F2B400] text-[#17120F]'
                    : 'bg-black/10 text-[var(--ink)]'
                }`}
              >
                {currentOrders.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => switchTab('past')}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-full px-3 text-xs font-extrabold transition ${
                activeTab === 'past'
                  ? 'bg-[#17120F] text-[#F2B400] shadow-md'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <History className="h-4 w-4 shrink-0" />
              <span>Past Orders</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                  activeTab === 'past'
                    ? 'bg-[#F2B400] text-[#17120F]'
                    : 'bg-black/10 text-[var(--ink)]'
                }`}
              >
                {pastOrders.length}
              </span>
            </button>
          </div>
        )}

        {/* Waiting-Table Dessert / Drink Upsell While Current Order Prepares */}
        {user &&
          activeTab === 'current' &&
          currentOrders.some((o) => ['new', 'accepted', 'preparing'].includes(o.order_status)) &&
          quickUpsellProducts.length > 0 &&
          onQuickAddUpsell && (
            <div className="mt-4 rounded-[20px] border border-[#F2B400]/50 bg-[#FFF9E6] p-3.5 text-xs text-[#17120F]">
              <p className="font-extrabold text-[#A05D29] uppercase">
                While Your Order Is Preparing
              </p>
              <p className="mt-0.5 text-[11px] text-[#665B54]">
                Want to add a quick pastry, ₹1 sweet, or cold shake to your table?
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {quickUpsellProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onQuickAddUpsell(p)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3 text-[11px] font-extrabold shadow-sm ring-1 ring-black/10"
                  >
                    <Plus className="h-3 w-3 text-emerald-600" />
                    <span>
                      {p.name} · ₹{p.price}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

        {/* Real Orders List */}
        {!user ? (
          <div className="mt-5 rounded-[22px] bg-[var(--card)] p-5 text-center soft-card-shadow">
            <PackageCheck className="mx-auto h-9 w-9 text-[var(--accent)]" />
            <p className="mt-2 text-sm font-bold">Sign in with Google to view your live orders</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Track Current Orders in real time or view Past Orders &amp; one-tap reorder.
            </p>
            <button
              type="button"
              onClick={onRequireSignIn}
              className="mt-4 min-h-[42px] rounded-full bg-[#0E0C0E] px-6 text-xs font-bold text-white"
            >
              Sign in with Google
            </button>
          </div>
        ) : displayedOrders.length === 0 ? (
          <div className="mt-5 rounded-[22px] bg-[var(--card)] p-6 text-center soft-card-shadow">
            {activeTab === 'current' ? (
              <>
                <Clock className="mx-auto h-9 w-9 text-[var(--accent)]" />
                <p className="mt-2 text-base font-extrabold">No active orders right now</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Completed orders are kept neatly in Past Orders so your live screen stays clean.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {onBrowseMenu && (
                    <button
                      type="button"
                      onClick={onBrowseMenu}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#17120F] px-5 text-xs font-extrabold text-[#F2B400]"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" />
                      <span>Browse Fresh Menu</span>
                    </button>
                  )}
                  {pastOrders.length > 0 && (
                    <button
                      type="button"
                      onClick={() => switchTab('past')}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--surface)] px-5 text-xs font-extrabold text-[var(--ink)]"
                    >
                      <History className="h-3.5 w-3.5" />
                      <span>View Past Orders ({pastOrders.length})</span>
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <History className="mx-auto h-9 w-9 text-[var(--ink-muted)]" />
                <p className="mt-2 text-base font-extrabold">No past orders yet</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  Finished orders will appear here for easy 1-tap repeat ordering.
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {displayedOrders.map((ord) => {
              const st = STATUS_BADGES[ord.order_status] || STATUS_BADGES.new;
              const py = PAY_BADGES[ord.payment_status] || PAY_BADGES.unpaid_cod;
              const shortToken = String(ord.id || '').slice(-4);
              const showPostPayReviewBtn =
                ord.payment_status === 'paid' &&
                !readLocalFlag(`ib_paid_review_done_${ord.id}`) &&
                Boolean(onOpenPostPaymentReview);

              return (
                <div
                  key={ord.id}
                  className="rounded-[22px] bg-[var(--card)] p-4 soft-card-shadow"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="rounded-xl bg-[#17120F] px-3 py-1 font-display text-xl tracking-wider text-[#F2B400] uppercase shadow">
                        #{shortToken}
                      </span>
                      <div>
                        <p className="text-[11px] font-extrabold text-[var(--ink-muted)] uppercase">
                          Token #{shortToken} · {ord.id}
                        </p>
                        <p className="text-xs font-bold text-[var(--ink)]">
                          {ord.order_mode}
                          {ord.table_number ? ` · ${ord.table_number}` : ''}
                          {ord.guest_count > 1 ? ` · ${ord.guest_count} People` : ''}
                          {ord.dining_preference ? ` · ${ord.dining_preference}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-[11px] font-bold ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>

                  <div className="mt-2 space-y-1 text-xs text-[var(--ink-muted)]">
                    {Array.isArray(ord.items) &&
                      ord.items.map((it, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span>
                            {it.qty}× {it.name} ({it.selectedSize}, {it.selectedVariant})
                          </span>
                          <span className="font-bold text-[var(--ink)]">₹{it.lineTotal}</span>
                        </div>
                      ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/8 pt-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${py.cls}`}>
                        {py.label}
                      </span>
                      {ord.is_eggless_order && (
                        <span className="rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          100% Eggless
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {onReorder &&
                        Array.isArray(ord.items) &&
                        ord.items.length > 0 &&
                        ord.order_mode !== 'Custom Cake' && (
                          <button
                            type="button"
                            onClick={() => onReorder(ord.items)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#0E0C0E] px-3 text-[11px] font-extrabold text-[#F2B400]"
                          >
                            <Repeat className="h-3 w-3" />
                            <span>Order Again</span>
                          </button>
                        )}
                      <span className="font-display text-lg">Total ₹{ord.subtotal}</span>
                    </div>
                  </div>

                  {/* Asked ONLY after payment is successful */}
                  {showPostPayReviewBtn && (
                    <button
                      type="button"
                      onClick={() => onOpenPostPaymentReview(ord)}
                      className="mt-3 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F] shadow-sm transition hover:brightness-105"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Payment Successful · Share Review / Message Owner →</span>
                    </button>
                  )}

                  {ord.reject_reason && (
                    <p className="mt-2.5 rounded-[12px] bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-700">
                      Counter Note: {ord.reject_reason}
                    </p>
                  )}

                  {ord.payment_method === 'UPI_UTR' &&
                    ord.order_status !== 'cancelled' &&
                    ['awaiting_upi_payment', 'rejected'].includes(ord.payment_status) && (
                      <div className="mt-3 space-y-2 border-t border-black/8 pt-3">
                        <UpiQrCard
                          upiId={storeSettings?.upiId}
                          upiName={storeSettings?.upiName}
                          amount={ord.advance_due > 0 ? ord.advance_due : ord.subtotal}
                          note={`IB ${ord.id}`}
                          utr={utrDrafts[ord.id] || ''}
                          onUtrChange={(v) => setUtrDrafts((d) => ({ ...d, [ord.id]: v }))}
                        />
                        {utrErrorMap[ord.id] && (
                          <p className="text-xs font-bold text-red-600">{utrErrorMap[ord.id]}</p>
                        )}
                        <button
                          type="button"
                          disabled={utrBusyId === ord.id}
                          onClick={() => submitOrderUtr(ord)}
                          className="min-h-[40px] w-full rounded-full bg-emerald-600 px-4 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {utrBusyId === ord.id ? 'Submitting UTR...' : 'Submit UTR for Counter Check'}
                        </button>
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        )}

        {/* Loyalty Card Summary (only in Current Orders when Loyalty is ON) */}
        {user && loyalty?.enabled && activeTab === 'current' && (
          <div className="mt-4">
            <AnimatedLoyaltyCard loyalty={loyalty} compact />
          </div>
        )}

        {/* Uncompleted VIP Setup ONLY (hides completely once entered/enabled) */}
        {showVipSetupCard && (
          <div className="mt-4 rounded-[22px] bg-[#17120F] p-4 text-white shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-extrabold tracking-wider text-[#F2B400] uppercase">
                  VIP Rewards &amp; Birthday Treat
                </p>
                <p className="mt-0.5 text-xs text-white/80">
                  Quick optional perk — shown only until you set or skip it once.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {needsBirthdaySetup && (
                  <button
                    type="button"
                    onClick={() => onOpenVipStep('birthday')}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F]"
                  >
                    <Cake className="h-3.5 w-3.5" />
                    <span>Claim Birthday Gift</span>
                  </button>
                )}
                {needsAlertsSetup && (
                  <button
                    type="button"
                    onClick={() => onOpenVipStep('alerts')}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/15 px-4 text-xs font-extrabold text-white hover:bg-white/25"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    <span>Hot-Batch Alerts</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Minimal Counter Location Footer */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)] uppercase">
              <MapPin className="h-3.5 w-3.5" />
              <span>Indian Bakery Counter · Padmavathi Colony</span>
            </div>
            <p className="mt-1 text-xs text-[var(--ink)]">{meta.shopAddress}</p>
          </div>
          <a
            href={meta.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] shrink-0 rounded-full bg-[#0E0C0E] px-4 py-2 text-xs font-bold text-white"
          >
            Open Maps
          </a>
        </div>
      </motion.div>
    </motion.div>
  );
}
