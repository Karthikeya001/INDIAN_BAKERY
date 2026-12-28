import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  BellRing,
  Cake,
  CheckCircle2,
  ExternalLink,
  Gift,
  MessageCircle,
  PackageCheck,
  Plus,
  Send,
  ShoppingBag,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';
import { subscribeCustomerOfferPush } from '../utils/pwaInstall';
import { resolveStoreMeta } from '../utils/storeDisplay';
import AnimatedLoyaltyCard from './AnimatedLoyaltyCard';

const MONTHS = [
  ['01', 'Jan'], ['02', 'Feb'], ['03', 'Mar'], ['04', 'Apr'],
  ['05', 'May'], ['06', 'Jun'], ['07', 'Jul'], ['08', 'Aug'],
  ['09', 'Sep'], ['10', 'Oct'], ['11', 'Nov'], ['12', 'Dec'],
];

function getLocalFlag(key) {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function setLocalFlag(key) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, '1');
  } catch {
    // ignore storage limits
  }
}

export default function PostOrderExperienceModal({
  order = null,
  waUrl = '',
  initialStep = null, // 'reward' | 'loyalty' | 'birthday' | 'alerts' | 'review'
  user,
  storeSettings,
  pushMeta = { configured: false, publicKey: '' },
  quickUpsellProducts = [],
  onQuickAddUpsell,
  onOpenMyOrders,
  onOrderMore,
  onClose,
}) {
  const prefersReduced = useReducedMotion();
  const meta = resolveStoreMeta(storeSettings);

  const bdayFlagKey = `ib_bday_done_${user?.sub || 'guest'}`;
  const alertFlagKey = `ib_alerts_done_${user?.sub || 'guest'}`;
  const reviewDoneKey = order?.id ? `ib_paid_review_done_${order.id}` : '';
  const isPaidOrder = order?.payment_status === 'paid';

  const [profileLoaded, setProfileLoaded] = useState(!user);
  const [loyalty, setLoyalty] = useState(null);
  const [birthdayOptIn, setBirthdayOptIn] = useState(() => getLocalFlag(bdayFlagKey));
  const [birthdayMonth, setBirthdayMonth] = useState('01');
  const [birthdayDay, setBirthdayDay] = useState('01');
  const [birthdaySaving, setBirthdaySaving] = useState(false);
  const [birthdayDone, setBirthdayDone] = useState(false);

  const [custPushOn, setCustPushOn] = useState(() => getLocalFlag(alertFlagKey));
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState('');
  const [pushDone, setPushDone] = useState(false);

  // Private owner message state (shown ONLY after payment succeeds)
  const [rating, setRating] = useState(5);
  const [category, setCategory] = useState('Food & Taste');
  const [privMessage, setPrivMessage] = useState('');
  const [privBusy, setPrivBusy] = useState(false);
  const [privSent, setPrivSent] = useState(false);
  const [privError, setPrivError] = useState('');

  const [step, setStep] = useState(() => initialStep || 'reward');

  useEffect(() => {
    let active = true;
    if (!user) {
      setProfileLoaded(true);
      return undefined;
    }

    Promise.all([
      fetch('/api/orders', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? navigator.serviceWorker
            .getRegistration('/')
            .then((reg) => reg?.pushManager?.getSubscription())
            .catch(() => null)
        : Promise.resolve(null),
    ]).then(([data, existingSub]) => {
      if (!active) return;
      if (data?.loyalty) setLoyalty(data.loyalty);
      if (data?.customerProfile) {
        const hasMmdd = Boolean(String(data.customerProfile.birthdayMmdd || '').trim());
        const opted = Boolean(data.customerProfile.birthdayOptIn) || hasMmdd;
        if (opted) {
          setBirthdayOptIn(true);
          setLocalFlag(bdayFlagKey);
        }
        const parts = String(data.customerProfile.birthdayMmdd || '').split('-');
        if (parts.length === 2) {
          setBirthdayMonth(parts[0]);
          setBirthdayDay(parts[1]);
        }
      }
      if (existingSub) {
        setCustPushOn(true);
        setLocalFlag(alertFlagKey);
      }
      setProfileLoaded(true);
    });

    return () => {
      active = false;
    };
  }, [user, bdayFlagKey, alertFlagKey]);

  const orderedSteps = useMemo(() => {
    if (initialStep === 'loyalty') return ['loyalty'];
    if (initialStep === 'birthday') return ['birthday'];
    if (initialStep === 'alerts') return ['alerts'];
    if (initialStep === 'review') return ['review'];

    const list = ['reward'];
    if (profileLoaded) {
      if (user && !birthdayOptIn) list.push('birthday');
      if (pushMeta?.configured && !custPushOn) list.push('alerts');
    }
    list.push('encore');
    return list;
  }, [initialStep, profileLoaded, user, birthdayOptIn, pushMeta?.configured, custPushOn]);

  const currentIdx = Math.max(0, orderedSteps.indexOf(step));
  const totalSteps = orderedSteps.length;

  const markReviewSeenAndClose = () => {
    if (reviewDoneKey && (step === 'review' || (step === 'encore' && isPaidOrder))) {
      setLocalFlag(reviewDoneKey);
    }
    onClose();
  };

  const goNext = () => {
    const nextIdx = currentIdx + 1;
    if (nextIdx < orderedSteps.length) {
      setStep(orderedSteps[nextIdx]);
    } else {
      markReviewSeenAndClose();
    }
  };

  const handleUnlockBirthday = async () => {
    if (!user || birthdaySaving) return;
    setBirthdaySaving(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'save_birthday',
          birthdayMmdd: `${birthdayMonth}-${birthdayDay}`,
          birthdayOptIn: true,
        }),
      });
      if (res.ok) {
        setBirthdayDone(true);
        setBirthdayOptIn(true);
        setLocalFlag(bdayFlagKey);
        setTimeout(() => {
          if (initialStep === 'birthday') onClose();
          else setStep(pushMeta?.configured && !custPushOn ? 'alerts' : 'encore');
        }, 700);
      }
    } finally {
      setBirthdaySaving(false);
    }
  };

  const handleUnlockAlerts = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushError('');
    const result = await subscribeCustomerOfferPush({
      publicVapidKey: pushMeta?.publicKey || import.meta.env.VITE_VAPID_PUBLIC_KEY || '',
    });
    setPushBusy(false);
    if (result.ok) {
      setCustPushOn(true);
      setLocalFlag(alertFlagKey);
      setPushDone(true);
      setTimeout(() => {
        if (initialStep === 'alerts') onClose();
        else setStep('encore');
      }, 700);
    } else {
      setPushError(result.error || 'Could not turn on notifications.');
    }
  };

  const handlePrivateFeedbackSubmit = async (e) => {
    e.preventDefault();
    if (privBusy) return;
    setPrivError('');
    if (privMessage.trim().length < 5) {
      setPrivError('Please write a short note (at least 5 characters).');
      return;
    }
    setPrivBusy(true);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          rating,
          category,
          message: privMessage.trim(),
          orderId: order?.id || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPrivError(data.error || 'Could not send private message.');
        return;
      }
      setPrivSent(true);
      setPrivMessage('');
      if (reviewDoneKey) setLocalFlag(reviewDoneKey);
    } catch {
      setPrivError('Network error sending message.');
    } finally {
      setPrivBusy(false);
    }
  };

  const shortToken = order?.id ? String(order.id).slice(-4) : '';
  const loyaltyObj = loyalty?.enabled
    ? loyalty
    : {
        enabled: true,
        minOrderSubtotal: 200,
        targetVisits: 5,
        progressInCycle: 0,
        completedVisits: 0,
        rewardText: storeSettings?.loyalty_reward_text || 'Free Pastry of your choice at the Counter',
        rewardReady: false,
        walletConfigured: false,
        walletEligible: false,
      };

  const showPaidReviewView = step === 'review' || (step === 'encore' && isPaidOrder);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label="Order Celebration and VIP Rewards"
      className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-[#120D0A] text-white"
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-white/10 bg-[#120D0A]/90 px-4 py-3.5 backdrop-blur-md sm:px-7">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F2B400] text-[#17120F]">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <p className="text-[10px] font-extrabold tracking-widest text-[#F2B400] uppercase">
              {meta.shopName} · {showPaidReviewView ? 'Payment Successful' : 'VIP Experience'}
            </p>
            {totalSteps > 1 && (
              <div className="mt-1 flex items-center gap-1.5">
                {orderedSteps.map((s, i) => (
                  <span
                    key={s}
                    className={`h-1.5 rounded-full transition-all ${
                      i <= currentIdx ? 'w-7 bg-[#F2B400]' : 'w-3 bg-white/20'
                    }`}
                  />
                ))}
                <span className="ml-1 text-[10px] font-bold text-white/60">
                  {currentIdx + 1} / {totalSteps}
                </span>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={markReviewSeenAndClose}
          aria-label="Close popup"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 text-white hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      {/* Main Centered Stage */}
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-6 sm:px-6 sm:py-10">
        <AnimatePresence mode="wait">
          {(step === 'reward' || step === 'loyalty') && (
            <motion.section
              key="step-reward"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -16 }}
              transition={{ duration: 0.35, ease: EASE_OUT }}
              className="space-y-5"
            >
              {step === 'reward' && order ? (
                <div className="text-center">
                  <motion.div
                    initial={prefersReduced ? {} : { scale: 0.6 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 18 }}
                    className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-[0_0_32px_rgba(16,185,129,0.5)]"
                  >
                    <CheckCircle2 className="h-8 w-8" />
                  </motion.div>

                  {/* BIG UNMISTAKABLE ORDER TOKEN */}
                  <div className="mt-4 inline-flex flex-col items-center rounded-[24px] border-2 border-[#F2B400] bg-[#1E1610] px-7 py-3 shadow-xl">
                    <span className="text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
                      Your Order Token Number
                    </span>
                    <span className="font-display text-4xl tracking-wider text-white sm:text-5xl">
                      #{shortToken}
                    </span>
                    <span className="mt-0.5 text-[11px] font-bold text-white/60">
                      Order ID: {order.id} · ₹{order.subtotal}
                    </span>
                  </div>

                  <p className="mt-3 text-xs font-bold text-white/80 sm:text-sm">
                    {order.order_mode}
                    {order.table_number ? ` · ${order.table_number}` : ''} ·{' '}
                    {order.dining_preference || 'Counter'} ·{' '}
                    {order.payment_method === 'UPI_UTR'
                      ? 'Bank UTR submitted for quick check'
                      : 'Pay at the counter'}
                  </p>
                </div>
              ) : (
                <div className="text-center">
                  <span className="inline-block rounded-full bg-[#F2B400]/15 px-3.5 py-1 text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
                    Your Digital Bakery Pass
                  </span>
                  <h2 className="font-display mt-2 text-3xl uppercase sm:text-4xl">
                    My Loyalty Card &amp; Stamps
                  </h2>
                </div>
              )}

              {/* HERO ANIMATED LOYALTY CARD */}
              <AnimatedLoyaltyCard
                loyalty={loyaltyObj}
                pendingOrderSubtotal={Number(order?.subtotal || 0)}
                pendingStampNotice={Boolean(
                  order &&
                    order.payment_status !== 'paid' &&
                    Number(order.subtotal || 0) >= Number(loyaltyObj.minOrderSubtotal || 200)
                )}
              />

              {waUrl && (
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 text-sm font-extrabold text-white shadow-lg transition hover:bg-emerald-500"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Send Order Copy on WhatsApp</span>
                </a>
              )}

              {quickUpsellProducts.length > 0 && onQuickAddUpsell && (
                <div className="rounded-[24px] border border-white/12 bg-white/6 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold tracking-wider text-[#F2B400] uppercase">
                      Add One More Treat While You Wait?
                    </p>
                    <span className="text-[11px] font-semibold text-white/65">
                      Ready fast at counter
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                    {quickUpsellProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onQuickAddUpsell(p)}
                        className="flex items-center gap-2.5 rounded-[18px] bg-white p-2.5 text-left text-[#17120F] shadow transition hover:scale-[1.02]"
                      >
                        <img
                          src={p.sceneImage}
                          alt={p.name}
                          className="h-11 w-11 shrink-0 rounded-[12px] object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-extrabold">{p.name}</p>
                          <p className="text-[11px] font-bold text-[#A05D29]">+ Add · ₹{p.price}</p>
                        </div>
                        <Plus className="h-4 w-4 shrink-0 text-emerald-600" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1">
                {step === 'loyalty' ? (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {onOrderMore && (
                      <button
                        type="button"
                        onClick={onOrderMore}
                        className="flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-[#F2B400] px-5 text-xs font-extrabold text-[#17120F]"
                      >
                        <ShoppingBag className="h-4 w-4" />
                        <span>Order ₹200+ to Earn Stamp</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onOpenMyOrders || onClose}
                      className="min-h-[50px] rounded-full bg-white/15 px-5 text-xs font-extrabold text-white hover:bg-white/25"
                    >
                      Open Current Orders
                    </button>
                  </div>
                ) : (
                  <>
                    <motion.button
                      whileTap={PRESS_TAP}
                      type="button"
                      onClick={goNext}
                      className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#F2B400] px-6 text-sm font-extrabold text-[#17120F] shadow-xl transition hover:brightness-105"
                    >
                      <span>
                        {orderedSteps.includes('birthday')
                          ? 'Unlock Your Free Birthday Gift →'
                          : orderedSteps.includes('alerts')
                            ? 'Get Fresh-Batch Hot Alerts →'
                            : 'Continue →'}
                      </span>
                    </motion.button>
                    <button
                      type="button"
                      onClick={onOpenMyOrders || onClose}
                      className="min-h-[40px] text-xs font-bold text-white/65 hover:text-white"
                    >
                      Open Current Orders Instead
                    </button>
                  </>
                )}
              </div>
            </motion.section>
          )}

          {step === 'birthday' && (
            <motion.section
              key="step-birthday"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -24 }}
              transition={{ duration: 0.32, ease: EASE_OUT }}
              className="mx-auto w-full max-w-lg rounded-[32px] border border-[#F2B400]/35 bg-[#1B1410] p-6 text-center shadow-2xl sm:p-8"
            >
              <motion.div
                animate={prefersReduced ? undefined : { y: [0, -6, 0] }}
                transition={{ duration: 2.2, repeat: Infinity }}
                className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#F2B400] text-[#17120F] shadow-lg"
              >
                <Gift className="h-8 w-8" />
              </motion.div>

              <span className="mt-4 inline-block rounded-full bg-white/10 px-3.5 py-1 text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
                Free Annual Birthday Surprise
              </span>

              <h2 className="font-display mt-3 text-3xl leading-tight uppercase sm:text-4xl">
                When Can We Send Your Birthday Cake Treat?
              </h2>
              <p className="mt-2.5 text-xs leading-relaxed text-white/75 sm:text-sm">
                Pick just the month &amp; day once — every year before your birthday, Indian Bakery
                prepares a VIP birthday surprise for you in Padmavathi Colony.
              </p>

              <div className="mt-6 grid grid-cols-2 gap-3">
                <div className="text-left">
                  <label className="mb-1.5 block text-[11px] font-extrabold tracking-wider text-white/65 uppercase">
                    Month
                  </label>
                  <select
                    aria-label="Birthday Month"
                    value={birthdayMonth}
                    onChange={(e) => setBirthdayMonth(e.target.value)}
                    className="min-h-[54px] w-full rounded-[18px] bg-white px-4 text-base font-extrabold text-[#17120F] shadow"
                  >
                    {MONTHS.map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="text-left">
                  <label className="mb-1.5 block text-[11px] font-extrabold tracking-wider text-white/65 uppercase">
                    Day
                  </label>
                  <select
                    aria-label="Birthday Day"
                    value={birthdayDay}
                    onChange={(e) => setBirthdayDay(e.target.value)}
                    className="min-h-[54px] w-full rounded-[18px] bg-white px-4 text-base font-extrabold text-[#17120F] shadow"
                  >
                    {Array.from({ length: 31 }).map((_, i) => {
                      const d = String(i + 1).padStart(2, '0');
                      return (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {birthdayDone ? (
                <div className="mt-6 flex min-h-[54px] items-center justify-center gap-2 rounded-full bg-emerald-600 text-sm font-extrabold text-white">
                  <CheckCircle2 className="h-5 w-5" />
                  <span>Birthday Gift Unlocked!</span>
                </div>
              ) : (
                <motion.button
                  whileTap={PRESS_TAP}
                  type="button"
                  disabled={birthdaySaving}
                  onClick={handleUnlockBirthday}
                  className="mt-6 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full bg-[#F2B400] px-6 text-sm font-extrabold text-[#17120F] shadow-xl disabled:opacity-50"
                >
                  <Cake className="h-5 w-5" />
                  <span>
                    {birthdaySaving ? 'Unlocking Your Gift...' : 'Unlock My Birthday Treat →'}
                  </span>
                </motion.button>
              )}

              <button
                type="button"
                onClick={() => {
                  setLocalFlag(bdayFlagKey);
                  goNext();
                }}
                className="mt-3 min-h-[40px] text-xs font-bold text-white/55 hover:text-white"
              >
                Skip for now →
              </button>
            </motion.section>
          )}

          {step === 'alerts' && (
            <motion.section
              key="step-alerts"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -24 }}
              transition={{ duration: 0.32, ease: EASE_OUT }}
              className="mx-auto w-full max-w-lg rounded-[32px] border border-[#F2B400]/35 bg-[#1B1410] p-6 text-center shadow-2xl sm:p-8"
            >
              <motion.div
                animate={prefersReduced ? undefined : { rotate: [0, -10, 10, -8, 8, 0] }}
                transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 1.5 }}
                className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#F2B400] text-[#17120F] shadow-lg"
              >
                <BellRing className="h-8 w-8" />
              </motion.div>

              <span className="mt-4 inline-block rounded-full bg-white/10 px-3.5 py-1 text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
                Fresh Out of the Oven · Zero Spam
              </span>

              <h2 className="font-display mt-3 text-3xl leading-tight uppercase sm:text-4xl">
                Want First Dibs on Hot Puffs &amp; Order Ready Alerts?
              </h2>
              <p className="mt-2.5 text-xs leading-relaxed text-white/75 sm:text-sm">
                Tap Allow once — get pinged the instant your order is ready at the counter or when
                hot evening puffs &amp; brownies come out of the oven.
              </p>

              {pushError && (
                <p className="mt-4 rounded-[16px] bg-red-500/20 px-4 py-2.5 text-xs font-bold text-red-200 ring-1 ring-red-400/40">
                  {pushError}
                </p>
              )}

              {pushDone ? (
                <div className="mt-6 flex min-h-[54px] items-center justify-center gap-2 rounded-full bg-emerald-600 text-sm font-extrabold text-white">
                  <CheckCircle2 className="h-5 w-5" />
                  <span>Phone Alerts Enabled!</span>
                </div>
              ) : (
                <motion.button
                  whileTap={PRESS_TAP}
                  type="button"
                  disabled={pushBusy}
                  onClick={handleUnlockAlerts}
                  className="mt-6 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full bg-[#F2B400] px-6 text-sm font-extrabold text-[#17120F] shadow-xl disabled:opacity-50"
                >
                  <BellRing className="h-5 w-5" />
                  <span>{pushBusy ? 'Checking Browser (max 5s)...' : 'Yes, Turn On Phone Alerts →'}</span>
                </motion.button>
              )}

              <button
                type="button"
                onClick={() => {
                  setLocalFlag(alertFlagKey);
                  goNext();
                }}
                className="mt-3 min-h-[40px] text-xs font-bold text-white/55 hover:text-white"
              >
                Maybe later →
              </button>
            </motion.section>
          )}

          {/* Review + Private Owner Message ONLY AFTER Payment Succeeds */}
          {showPaidReviewView && (
            <motion.section
              key="step-paid-review"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -24 }}
              transition={{ duration: 0.32, ease: EASE_OUT }}
              className="mx-auto w-full max-w-lg space-y-4 rounded-[32px] border border-emerald-400/35 bg-[#1B1410] p-6 shadow-2xl sm:p-8"
            >
              <div className="text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-[0_0_24px_rgba(16,185,129,0.5)]">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <span className="mt-3 inline-block rounded-full bg-emerald-500/20 px-3 py-1 text-[11px] font-extrabold tracking-widest text-emerald-300 uppercase">
                  Payment Successful {shortToken ? `· Token #${shortToken}` : ''}
                </span>
                <h2 className="font-display mt-2 text-2xl uppercase sm:text-3xl">
                  Thank You! How Was Everything?
                </h2>
                <p className="mt-1 text-xs text-white/75">
                  Share an honest Google Review or message Indian Bakery’s owner privately below.
                </p>
              </div>

              <a
                href={meta.googleReviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  if (reviewDoneKey) setLocalFlag(reviewDoneKey);
                }}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#F2B400] px-6 text-sm font-extrabold text-[#17120F] shadow-lg"
              >
                <ExternalLink className="h-4 w-4" />
                <span>Leave an Honest Google Review</span>
              </a>

              {/* Private Direct Message to Owner */}
              <form
                onSubmit={handlePrivateFeedbackSubmit}
                className="rounded-[24px] border border-white/12 bg-white/6 p-4 text-left"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-white">
                      Message the Owner Privately
                    </h3>
                    <p className="text-[11px] text-white/65">
                      Goes directly to the owner’s private inbox.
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
                            n <= rating ? 'fill-[#F2B400] text-[#F2B400]' : 'text-white/30'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {['Food & Taste', 'Packaging / Eggless', 'Counter Service', 'Cleanliness'].map(
                    (cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                          category === cat
                            ? 'bg-[#F2B400] text-[#17120F]'
                            : 'bg-white/10 text-white/80 hover:bg-white/20'
                        }`}
                      >
                        {cat}
                      </button>
                    )
                  )}
                </div>

                <textarea
                  rows={2}
                  maxLength={500}
                  value={privMessage}
                  onChange={(e) => {
                    setPrivMessage(e.target.value);
                    setPrivSent(false);
                  }}
                  placeholder="Share honest feedback, praise, or any issue privately with the owner..."
                  className="mt-2.5 w-full rounded-[14px] bg-black/35 p-3 text-xs font-medium text-white placeholder:text-white/45 focus:outline-2 focus:outline-[#F2B400]"
                />

                {privError && <p className="mt-1.5 text-xs font-bold text-red-300">{privError}</p>}

                {privSent ? (
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-extrabold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Sent privately to the owner’s inbox. Thank you!</span>
                  </p>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <a
                      href={`https://wa.me/${meta.whatsappNumber}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 hover:underline"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>Urgent? WhatsApp Counter</span>
                    </a>
                    <button
                      type="submit"
                      disabled={privBusy}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-extrabold text-[#17120F] disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{privBusy ? 'Sending...' : 'Send Privately'}</span>
                    </button>
                  </div>
                )}
              </form>

              <div className="grid gap-2 sm:grid-cols-2">
                {onOrderMore && (
                  <button
                    type="button"
                    onClick={() => {
                      if (reviewDoneKey) setLocalFlag(reviewDoneKey);
                      onOrderMore();
                    }}
                    className="flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-white/12 px-4 text-xs font-extrabold text-white hover:bg-white/20"
                  >
                    <ShoppingBag className="h-4 w-4 text-[#F2B400]" />
                    <span>Order Another Treat</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={markReviewSeenAndClose}
                  className="min-h-[46px] rounded-full bg-emerald-600 px-4 text-xs font-extrabold text-white hover:bg-emerald-500"
                >
                  Done · Close
                </button>
              </div>
            </motion.section>
          )}

          {/* Unpaid wrap-up (does NOT ask for Google Review before payment succeeds!) */}
          {step === 'encore' && !isPaidOrder && (
            <motion.section
              key="step-encore-unpaid"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: 28 }}
              animate={{ opacity: 1, x: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -24 }}
              transition={{ duration: 0.32, ease: EASE_OUT }}
              className="mx-auto w-full max-w-lg space-y-4 rounded-[32px] border border-white/15 bg-[#1B1410] p-6 text-center shadow-2xl sm:p-8"
            >
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                <PackageCheck className="h-8 w-8" />
              </div>

              <h2 className="font-display text-3xl uppercase sm:text-4xl">
                Order Sent to {meta.shopName}!
              </h2>
              <p className="text-xs leading-relaxed text-white/75 sm:text-sm">
                Watch your live kitchen progress under Current Orders. Once payment is confirmed at
                the counter, you can rate your experience or message the owner privately!
              </p>

              <div className="grid gap-3 pt-2">
                <button
                  type="button"
                  onClick={onOpenMyOrders || onClose}
                  className="flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#F2B400] px-6 text-sm font-extrabold text-[#17120F] shadow-lg"
                >
                  <PackageCheck className="h-4 w-4" />
                  <span>Open Current Orders</span>
                </button>

                {onOrderMore && (
                  <button
                    type="button"
                    onClick={onOrderMore}
                    className="flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-white px-6 text-sm font-extrabold text-[#17120F]"
                  >
                    <ShoppingBag className="h-4 w-4 text-[#A05D29]" />
                    <span>Browse &amp; Order Another Treat</span>
                  </button>
                )}
              </div>
            </motion.section>
          )}
        </AnimatePresence>
      </main>
    </motion.div>
  );
}
