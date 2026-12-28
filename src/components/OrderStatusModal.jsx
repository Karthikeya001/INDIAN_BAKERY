import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Award,
  Bell,
  BellRing,
  Cake,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  MessageCircle,
  PackageCheck,
  Plus,
  RefreshCw,
  Repeat,
  Send,
  Star,
  Wallet,
  X,
} from 'lucide-react';
import { STORE_INFO } from '../data/bakeryData';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';
import { subscribeCustomerOfferPush } from '../utils/pwaInstall';
import { resolveStoreMeta } from '../utils/storeDisplay';
import AnimatedLoyaltyCard from './AnimatedLoyaltyCard';
import UpiQrCard from './UpiQrCard';

const STATUS_BADGES = {
  new: { label: 'Received by Counter', cls: 'bg-amber-500/20 text-amber-800' },
  accepted: { label: 'Confirmed by Counter', cls: 'bg-blue-500/20 text-blue-800' },
  preparing: { label: 'Baking / Packing', cls: 'bg-purple-500/20 text-purple-800' },
  ready: { label: 'Ready for Pickup / Dispatch', cls: 'bg-emerald-500/20 text-emerald-800' },
  completed: { label: 'Completed', cls: 'bg-emerald-600 text-white' },
  cancelled: { label: 'Cancelled', cls: 'bg-red-500/20 text-red-700' },
};

const PAY_BADGES = {
  paid: { label: 'UPI Verified & Paid', cls: 'bg-emerald-500/20 text-emerald-800' },
  awaiting_upi_payment: { label: 'Awaiting UPI Payment', cls: 'bg-amber-500/20 text-amber-800' },
  pending_upi_verification: { label: 'UTR Unverified · Checking Bank', cls: 'bg-amber-500/20 text-amber-800' },
  unpaid_cod: { label: 'Pay at Counter', cls: 'bg-neutral-500/15 text-[var(--ink)]' },
  rejected: { label: 'UTR Not Matched', cls: 'bg-red-500/20 text-red-700' },
  refund_due: { label: 'Cancelled · Refund Due', cls: 'bg-amber-600 text-white' },
  refunded: { label: 'Refund Sent', cls: 'bg-emerald-600 text-white' },
};

export default function OrderStatusModal({
  user,
  storeSettings,
  pushMeta = { configured: false, publicKey: '' },
  quickUpsellProducts = [],
  onRequireSignIn,
  onReorder,
  onQuickAddUpsell,
  onOpenVipStep,
  onClose,
}) {
  const prefersReduced = useReducedMotion();
  const meta = resolveStoreMeta(storeSettings);
  const [orders, setOrders] = useState([]);
  const [loyalty, setLoyalty] = useState(null);
  const [custPushOn, setCustPushOn] = useState(false);
  const [custPushMsg, setCustPushMsg] = useState('');
  const [custPushBusy, setCustPushBusy] = useState(false);
  const [birthdayMonth, setBirthdayMonth] = useState('01');
  const [birthdayDay, setBirthdayDay] = useState('01');
  const [birthdayOptIn, setBirthdayOptIn] = useState(false);
  const [birthdaySaving, setBirthdaySaving] = useState(false);
  const [birthdaySavedMsg, setBirthdaySavedMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [utrDrafts, setUtrDrafts] = useState({});
  const [utrBusyId, setUtrBusyId] = useState('');
  const [utrErrorMap, setUtrErrorMap] = useState({});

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

  // Private feedback form ("Tell the owner privately" — available to everyone)
  const [rating, setRating] = useState(5);
  const [category, setCategory] = useState('Food & Taste');
  const [message, setMessage] = useState('');
  const [fbSent, setFbSent] = useState(false);
  const [fbError, setFbError] = useState('');

  const loadOrders = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetch('/api/orders', { credentials: 'include' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.orders)) {
        setOrders(data.orders);
        if (data.loyalty) setLoyalty(data.loyalty);
        if (data.customerProfile) {
          setBirthdayOptIn(Boolean(data.customerProfile.birthdayOptIn));
          const parts = String(data.customerProfile.birthdayMmdd || '').split('-');
          if (parts.length === 2) {
            setBirthdayMonth(parts[0]);
            setBirthdayDay(parts[1]);
          }
        }
      }
    } catch {
      // ignore offline
    } finally {
      setLoading(false);
    }
  };

  const handleSaveBirthday = async (nextOptIn = true) => {
    if (!user || birthdaySaving) return;
    setBirthdaySaving(true);
    setBirthdaySavedMsg('');
    try {
      const mmdd = `${birthdayMonth}-${birthdayDay}`;
      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'save_birthday',
          birthdayMmdd: mmdd,
          birthdayOptIn: nextOptIn,
        }),
      });
      if (res.ok) {
        setBirthdayOptIn(nextOptIn);
        setBirthdaySavedMsg(
          nextOptIn ? 'Birthday reminder saved for bakery offers!' : 'Birthday reminder turned off.'
        );
      }
    } catch {
      // ignore network error
    } finally {
      setBirthdaySaving(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, [user]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .getRegistration('/')
      .then((reg) => reg?.pushManager?.getSubscription())
      .then((sub) => {
        if (sub) setCustPushOn(true);
      })
      .catch(() => {});
  }, []);

  const handleEnableCustomerPush = async () => {
    if (custPushBusy) return;
    setCustPushBusy(true);
    setCustPushMsg('');
    const result = await subscribeCustomerOfferPush({
      publicVapidKey: pushMeta?.publicKey || import.meta.env.VITE_VAPID_PUBLIC_KEY || '',
    });
    setCustPushBusy(false);
    if (result.ok) {
      setCustPushOn(true);
      setCustPushMsg('Offer & fresh-batch phone alerts enabled!');
    } else {
      setCustPushMsg(result.error || 'Could not enable alerts right now.');
    }
  };

  const handleFeedbackSubmit = async (e) => {
    e.preventDefault();
    setFbError('');
    if (!user) {
      if (onRequireSignIn) onRequireSignIn();
      return;
    }
    if (message.trim().length < 5) {
      setFbError('Please write a short note (at least 5 characters).');
      return;
    }
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          rating,
          category,
          message: message.trim(),
          orderId: orders[0]?.id || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFbError(data.error || 'Could not send note.');
        return;
      }
      setFbSent(true);
      setMessage('');
    } catch {
      setFbError('Network error sending private feedback.');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Live Orders and Private Feedback"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: 40, scale: 0.96, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        exit={prefersReduced ? { opacity: 0 } : { y: 30, opacity: 0 }}
        transition={{ duration: 0.4, ease: EASE_OUT }}
        className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-[32px] bg-[var(--canvas)] p-5 text-[var(--ink)] shadow-2xl sm:rounded-[32px] sm:p-7"
      >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wider text-[var(--accent)] uppercase">
              Verified Order Tracker
            </p>
            <h2 className="font-display mt-1 text-2xl uppercase sm:text-3xl">
              {user ? `Hi, ${user.givenName || user.name}` : 'Track Your Orders'}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <button
                onClick={loadOrders}
                aria-label="Refresh orders"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)]"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <motion.button
              whileTap={PRESS_TAP}
              onClick={onClose}
              aria-label="Close order tracker"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--card)] soft-card-shadow"
            >
              <X className="h-5 w-5" />
            </motion.button>
          </div>
        </div>

        {/* Live Owner-Controlled Animated Customer Loyalty Stamp Card */}
        {user && loyalty?.enabled && (
          <div className="mt-4">
            <AnimatedLoyaltyCard loyalty={loyalty} compact />
          </div>
        )}

        {/* Waiting-Table Dessert / Drink Upsell While Order Prepares */}
        {user &&
          orders.some((o) => ['new', 'accepted', 'preparing'].includes(o.order_status)) &&
          quickUpsellProducts.length > 0 &&
          onQuickAddUpsell && (
            <div className="mt-4 rounded-[20px] border border-[#F2B400]/50 bg-[#FFF9E6] p-3.5 text-xs text-[#17120F]">
              <p className="font-extrabold uppercase text-[#A05D29]">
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
              See real-time counter status (Received → Baking → Ready) and UPI UTR verification.
            </p>
            <button
              onClick={onRequireSignIn}
              className="mt-4 min-h-[42px] rounded-full bg-[#0E0C0E] px-6 text-xs font-bold text-white"
            >
              Sign in with Google
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="mt-5 rounded-[22px] bg-[var(--card)] p-5 text-center soft-card-shadow">
            <Clock className="mx-auto h-8 w-8 text-[var(--ink-muted)]" />
            <p className="mt-2 text-sm font-bold">No verified orders yet on this account</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Once you submit a Tray or Custom Cake order, its live kitchen status appears here.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {orders.map((ord) => {
              const st = STATUS_BADGES[ord.order_status] || STATUS_BADGES.new;
              const py = PAY_BADGES[ord.payment_status] || PAY_BADGES.unpaid_cod;
              const shortToken = String(ord.id || '').slice(-4);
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
                      {onReorder && Array.isArray(ord.items) && ord.items.length > 0 && ord.order_mode !== 'Custom Cake' && (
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

        {/* Clean Single VIP Perks Launcher (opens focused full-screen popups one by one) */}
        {user && (
          <div className="mt-4 rounded-[22px] bg-[#17120F] p-4 text-white shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-extrabold tracking-wider text-[#F2B400] uppercase">
                  VIP Rewards &amp; Birthday Treat
                </p>
                <p className="mt-0.5 text-xs text-white/80">
                  {birthdayOptIn
                    ? 'Birthday gift active · Get hot-batch alerts & free annual cake surprises.'
                    : 'Unlock your free annual birthday cake treat & fresh-batch alerts in 1 tap.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {onOpenVipStep ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenVipStep('birthday')}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F]"
                    >
                      <Cake className="h-3.5 w-3.5" />
                      <span>{birthdayOptIn ? 'Birthday Treat ✓' : 'Claim Birthday Gift'}</span>
                    </button>
                    {pushMeta?.configured && (
                      <button
                        type="button"
                        onClick={() => onOpenVipStep('alerts')}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-extrabold ${
                          custPushOn
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white/15 text-white hover:bg-white/25'
                        }`}
                      >
                        {custPushOn ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
                        <span>{custPushOn ? 'Oven Alerts ON ✓' : 'Hot-Batch Alerts'}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={custPushBusy}
                    onClick={handleEnableCustomerPush}
                    className="min-h-[38px] rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F]"
                  >
                    {custPushBusy ? 'Enabling...' : custPushOn ? 'Alerts ON ✓' : 'Allow Offers'}
                  </button>
                )}
              </div>
            </div>
            {custPushMsg && (
              <p className="mt-2 text-[11px] font-bold text-[#F2B400]">{custPushMsg}</p>
            )}
          </div>
        )}

        {/* Pickup Location + Maps + Honest Google Review Link */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)] uppercase">
              <MapPin className="h-3.5 w-3.5" />
              <span>Indian Bakery Counter · Padmavathi Colony</span>
            </div>
            <p className="mt-1 text-xs text-[var(--ink)]">{meta.shopAddress}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={meta.googleReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F2B400] px-4 py-2 text-xs font-extrabold text-[#17120F]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Google Review</span>
            </a>
            <a
              href={meta.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] shrink-0 rounded-full bg-[#0E0C0E] px-4 py-2 text-xs font-bold text-white"
            >
              Open Maps
            </a>
          </div>
        </div>

        {/* Google-Compliant Private Feedback Box ("Tell the owner privately") */}
        <form
          onSubmit={handleFeedbackSubmit}
          className="mt-5 rounded-[22px] bg-[var(--card)] p-4 soft-card-shadow"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold">Tell the Owner Privately</h3>
              <p className="text-[11px] text-[var(--ink-muted)]">
                Direct note to Indian Bakery’s owner about quality, hygiene, or service.
              </p>
            </div>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  aria-label={`${n} stars`}
                  className="p-0.5"
                >
                  <Star
                    className={`h-4 w-4 ${
                      n <= rating ? 'fill-[#F2B400] text-[#F2B400]' : 'text-neutral-400'
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {['Food & Taste', 'Packaging / Eggless', 'Delivery Speed', 'Counter Service'].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                  category === cat ? 'bg-[#0E0C0E] text-white' : 'bg-[var(--surface)] text-[var(--ink)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <textarea
            rows={2}
            maxLength={500}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setFbSent(false);
            }}
            placeholder="Share honest feedback or any order issue directly with the owner..."
            className="mt-2.5 w-full rounded-[14px] bg-[var(--surface)] p-3 text-xs font-medium text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
          />

          {fbError && <p className="mt-1.5 text-xs font-bold text-red-600">{fbError}</p>}

          <AnimatePresence>
            {fbSent && (
              <motion.p
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="mt-1.5 flex items-center gap-1.5 text-xs font-bold text-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Sent privately to the owner’s Admin Inbox. Thank you!</span>
              </motion.p>
            )}
          </AnimatePresence>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <a
              href={`https://wa.me/${meta.whatsappNumber}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Need urgent help? WhatsApp Counter</span>
            </a>

            <button
              type="submit"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#0E0C0E] px-4 text-xs font-bold text-white"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send Note Privately</span>
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  );
}
