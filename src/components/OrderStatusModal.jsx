import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, MapPin, MessageCircle, Sparkles, X } from 'lucide-react';
import { STORE_INFO } from '../data/bakeryData';
import { EASE_OUT, PRESS_TAP, SPRING_POP } from '../utils/motion';
import RollingNumber from './RollingNumber';

const BURST_ANGLES = [
  { x: -120, y: -110, rot: -25 },
  { x: 115, y: -105, rot: 22 },
  { x: -140, y: 20, rot: -40 },
  { x: 135, y: 25, rot: 35 },
  { x: -75, y: -155, rot: 14 },
  { x: 80, y: -150, rot: -18 },
];

export default function OrderStatusModal({
  orderSummary,
  cart,
  user,
  onRequestWhatsApp,
  onClose,
  onResetOrder,
}) {
  const prefersReduced = useReducedMotion();
  const [customerName, setCustomerName] = useState(
    orderSummary?.customerName || user?.name || 'Aarav'
  );
  const [confirmed, setConfirmed] = useState(false);
  const [activeStep, setActiveStep] = useState(2); // 1, 2, 3

  const total = orderSummary?.discountedTotal ?? cart.reduce((s, c) => s + c.unitPrice * c.qty, 0);
  const mode = orderSummary?.orderMode ?? 'Counter Pickup';
  const eta = mode.includes('Delivery') ? '25–35 MIN' : '12–15 MIN';

  const burstIngredients = [
    '/assets/ingredients/mint-sprig.webp',
    '/assets/ingredients/orange-wedge.webp',
    '/assets/ingredients/chocolate-chunk.webp',
    '/assets/ingredients/hazelnut.webp',
    '/assets/ingredients/pineapple-cube.webp',
    '/assets/ingredients/arabian-date.webp',
  ];

  const handleConfirm = () => {
    setConfirmed(true);
    setActiveStep(3);
  };

  const whatsappConfirmUrl = `https://wa.me/${STORE_INFO.whatsappNumber}?text=${encodeURIComponent(
    `Hi INDIAN BAKERY! Order Ticket for ${customerName || 'Guest'} (${mode}):\n${cart
      .map((c) => `• ${c.qty}x ${c.name} (${c.selectedSize})`)
      .join('\n')}\nTotal: ₹${total}\nPickup/Drop: Padmavathi Colony, Mahbubnagar`
  )}`;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Order Status & Pickup Ticket"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: 40, scale: 0.96, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        exit={prefersReduced ? { opacity: 0 } : { y: 30, opacity: 0 }}
        transition={{ duration: 0.45, ease: EASE_OUT }}
        className="relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-[32px] bg-[var(--canvas)] p-5 text-[var(--ink)] shadow-2xl sm:rounded-[32px] sm:p-7"
      >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wider text-[var(--accent)] uppercase">
              Live Counter Ticket · #IB-408
            </p>
            <h2 className="font-display mt-1 text-3xl uppercase">
              Freshly Firing, {customerName || 'Friend'}!
            </h2>
          </div>
          <motion.button
            whileTap={PRESS_TAP}
            onClick={onClose}
            aria-label="Close order status"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--card)] soft-card-shadow"
          >
            <X className="h-5 w-5" />
          </motion.button>
        </div>

        {/* Editable Customer Name for Pitch / Demo */}
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor="guest-name" className="text-xs font-semibold text-[var(--ink-muted)]">
            Name on Ticket:
          </label>
          <input
            id="guest-name"
            type="text"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            className="rounded-full bg-[var(--card)] px-3 py-1.5 text-xs font-bold text-[var(--ink)] soft-card-shadow focus:outline-2 focus:outline-[var(--accent)]"
          />
        </div>

        {/* Dark Card with Pickup/Delivery Time in Huge Type */}
        <div className="mt-4 rounded-[24px] bg-[var(--luxury-card)] p-5 text-white shadow-xl">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                {mode}
              </p>
              <div className="font-display mt-1 text-[44px] leading-none tracking-tight sm:text-[56px]">
                {eta}
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs text-white/60 uppercase">Payable</p>
              <RollingNumber value={total} className="font-display text-3xl text-amber-300" />
            </div>
          </div>

          {/* 3-Step Progress Line */}
          <div className="mt-5">
            <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/15">
              <motion.div
                initial={{ width: '0%' }}
                animate={{ width: activeStep === 3 ? '100%' : '66%' }}
                transition={{ duration: 0.8, ease: EASE_OUT }}
                className="h-full rounded-full bg-emerald-400"
              />
            </div>
            <div className="mt-2.5 flex justify-between text-[11px] font-bold">
              <span className="text-emerald-300">1. Received</span>
              <span className={activeStep >= 2 ? 'text-emerald-300' : 'text-white/50'}>
                2. Baking / Packing
              </span>
              <span className={activeStep >= 3 ? 'text-emerald-300' : 'text-white/50'}>
                3. Ready!
              </span>
            </div>
          </div>
        </div>

        {/* Location Card + QR Card in Dashed Box */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent)] uppercase">
              <MapPin className="h-4 w-4" />
              <span>Counter Location</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed font-medium text-[var(--ink)]">
              {STORE_INFO.address}
            </p>
            <p className="mt-2 text-[11px] text-[var(--ink-muted)]">
              Beside Himalayan Restaurant · Free street parking
            </p>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-[20px] border-2 border-dashed border-[var(--ink-muted)]/35 bg-[var(--card)] p-4">
            <div>
              <p className="text-xs font-bold uppercase">Counter QR</p>
              <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                Show at Indian Bakery counter for express pickup or UPI scan.
              </p>
            </div>
            {/* Crisp SVG QR Ticket Pattern */}
            <svg
              viewBox="0 0 64 64"
              className="h-16 w-16 shrink-0 rounded-lg bg-white p-1.5 text-[#0E0C0E]"
              aria-hidden="true"
            >
              <rect x="4" y="4" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="4" />
              <rect x="10" y="10" width="6" height="6" fill="currentColor" />
              <rect x="42" y="4" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="4" />
              <rect x="48" y="10" width="6" height="6" fill="currentColor" />
              <rect x="4" y="42" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="4" />
              <rect x="10" y="48" width="6" height="6" fill="currentColor" />
              <path
                d="M28 8h6v6h-6zM28 20h10v6H28zM28 32h6v6h-6zM40 32h18v6H40zM28 44h12v6H28zM46 44h14v14H46z"
                fill="currentColor"
              />
            </svg>
          </div>
        </div>

        {/* Rewards Progress Bar */}
        <div className="mt-4 rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <span>Bakery Loyalty Stamp</span>
            </span>
            <span className="text-[var(--accent)]">4 / 5 Visits → Free ₹25 Pastry</span>
          </div>
          <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface)]">
            <motion.div
              initial={{ width: '0%' }}
              animate={{ width: '80%' }}
              transition={{ duration: 0.8, ease: EASE_OUT }}
              className="h-full rounded-full bg-[var(--accent)]"
            />
          </div>
        </div>

        {/* Final Confirm Button with Loud Celebratory Burst */}
        <div className="relative mt-6 flex flex-col items-center gap-3">
          {/* Celebratory Ingredient Burst */}
          <AnimatePresence>
            {confirmed && !prefersReduced && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                {BURST_ANGLES.map((pos, i) => (
                  <motion.img
                    key={i}
                    src={burstIngredients[i % burstIngredients.length]}
                    alt=""
                    initial={{ x: 0, y: 0, scale: 0.2, opacity: 1 }}
                    animate={{
                      x: pos.x,
                      y: pos.y,
                      rotate: pos.rot,
                      scale: [0.3, 1.15, 0.85],
                      opacity: [1, 1, 0],
                    }}
                    transition={{ duration: 1.6, ease: EASE_OUT }}
                    className="ingredient-shadow absolute h-12 w-12 object-contain"
                  />
                ))}
              </div>
            )}
          </AnimatePresence>

          <motion.button
            whileTap={PRESS_TAP}
            onClick={handleConfirm}
            animate={
              confirmed && !prefersReduced
                ? { width: 58, borderRadius: 999 }
                : { width: '100%', borderRadius: 999 }
            }
            transition={SPRING_POP}
            className={`flex min-h-[52px] items-center justify-center gap-2 font-bold text-white shadow-xl ${
              confirmed ? 'bg-emerald-600' : 'bg-[#0E0C0E]'
            }`}
          >
            {confirmed ? (
              <Check className="h-6 w-6" />
            ) : (
              <span>Confirm Order & Celebrate</span>
            )}
          </motion.button>

          <div className="flex w-full gap-2.5">
            <button
              onClick={() =>
                onRequestWhatsApp
                  ? onRequestWhatsApp(whatsappConfirmUrl)
                  : window.open(whatsappConfirmUrl, '_blank', 'noopener,noreferrer')
              }
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-500"
            >
              <MessageCircle className="h-4 w-4" />
              <span>{user ? 'Send Ticket via WhatsApp' : 'Sign in & Send via WhatsApp'}</span>
            </button>
            {confirmed && (
              <button
                onClick={onResetOrder}
                className="min-h-[46px] rounded-full bg-[var(--surface)] px-4 py-2.5 text-xs font-bold text-[var(--ink)]"
              >
                New Order
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
