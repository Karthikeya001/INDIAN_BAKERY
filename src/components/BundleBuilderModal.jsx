import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, ArrowRight, Check, CheckCircle2, Copy, Lock, MessageCircle, Minus, Plus, Ticket, Trash2, X } from 'lucide-react';
import { STORE_INFO } from '../data/bakeryData';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';
import RollingNumber from './RollingNumber';
import VegMark from './VegMark';

const DISCOUNTS = [
  { label: 'None', pct: 0 },
  { label: '10%', pct: 10 },
  { label: '15%', pct: 15 },
  { label: '20%', pct: 20 },
];

const ORDER_MODES = ['Dine-In', 'Counter Pickup', '5km Delivery'];

export default function BundleBuilderModal({
  products,
  cart,
  user,
  storeStatus,
  onUpdateQty,
  onAddProduct,
  onClearCart,
  onRequestWhatsApp,
  onClose,
  onProceedToOrder,
}) {
  const prefersReduced = useReducedMotion();
  const [discountPct, setDiscountPct] = useState(0);
  const [orderMode, setOrderMode] = useState('Counter Pickup');

  // Required customer details for WhatsApp order (auto-filled if signed in via Google One Tap)
  const [customerName, setCustomerName] = useState(user?.name || '');

  useEffect(() => {
    if (user?.name && !customerName) {
      setCustomerName(user.name);
    }
  }, [user, customerName]);
  const [tableNumber, setTableNumber] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [formError, setFormError] = useState('');
  const [copiedOrder, setCopiedOrder] = useState(false);

  // Suggested pairable items if cart has fewer than 2 items
  const bundleCatalog = useMemo(() => {
    const idsInCart = new Set(cart.map((c) => c.id));
    const cartCards = cart.map((c) => ({ ...c, inCart: true }));
    const extras = products
      .filter((p) => !idsInCart.has(p.id) && p.inStock)
      .slice(0, Math.max(0, 4 - cartCards.length))
      .map((p) => ({
        ...p,
        cartKey: `${p.id}-default`,
        unitPrice: p.price,
        qty: 0,
        selectedSize: p.sizes[0].label,
        selectedVariant: p.variants[0],
        inCart: false,
      }));
    return [...cartCards, ...extras];
  }, [cart, products]);

  const totalItems = cart.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
  const discountedTotal = Math.round(subtotal * (1 - discountPct / 100));

  const dynamicTitle = useMemo(() => {
    if (cart.length === 0) return 'Add dishes or pick a quick pairing';
    const parts = cart.slice(0, 3).map((c) => `${c.qty}× ${c.name.split(' ')[0]}`);
    const more = cart.length > 3 ? ` + ${cart.length - 3} more` : '';
    return `Your ${parts.join(' + ')}${more} Order`;
  }, [cart]);

  const isStoreOpen = storeStatus?.isOpen !== false;

  const buildOrderMessage = (verifiedUser = user) => {
    const finalName = customerName.trim() || verifiedUser?.name || 'Customer';
    const locationLine =
      orderMode === 'Dine-In'
        ? `Table / Counter #: ${tableNumber.trim() || 'Counter'}`
        : orderMode === '5km Delivery'
          ? `Delivery Address: ${deliveryAddress.trim() || 'Mahbubnagar'}`
          : 'Pickup: INDIAN BAKERY Counter (Padmavathi Colony)';

    const lines = cart.map(
      (c) =>
        `• ${c.qty}× ${c.name} (${c.selectedSize}, ${c.selectedVariant}) — ₹${c.unitPrice * c.qty}${
          c.personalNote ? ` [Note: ${c.personalNote}]` : ''
        }`
    );

    const discountLine =
      discountPct > 0
        ? `\nSubtotal: ₹${subtotal}\nRequested Combo Tier (${discountPct}%, subject to counter confirmation): -₹${subtotal - discountedTotal}`
        : '';

    return `Hi INDIAN BAKERY! New *${orderMode}* order from *${finalName}*:\n\n${lines.join(
      '\n'
    )}${discountLine}\n*Total: ₹${discountedTotal}*\n${locationLine}${
      orderNote.trim() ? `\nNote: ${orderNote.trim()}` : ''
    }\n\n_(Please confirm availability & prep time on WhatsApp)_`;
  };

  const validateAndBuildWhatsAppUrl = (verifiedUser = user) => {
    const effectiveName = customerName.trim() || verifiedUser?.name || '';
    if (!effectiveName) {
      setFormError('Please enter your name so the counter knows whose order this is.');
      return null;
    }
    if (orderMode === 'Dine-In' && !tableNumber.trim()) {
      setFormError('Please enter your table or counter token number for Dine-In.');
      return null;
    }
    if (orderMode === '5km Delivery' && !deliveryAddress.trim()) {
      setFormError('Please enter your delivery address in Mahbubnagar (within 5 km).');
      return null;
    }
    setFormError('');
    return `https://wa.me/${STORE_INFO.whatsappNumber}?text=${encodeURIComponent(
      buildOrderMessage(verifiedUser)
    )}`;
  };

  const handleCopyOrder = async () => {
    if (cart.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildOrderMessage());
      setCopiedOrder(true);
      setTimeout(() => setCopiedOrder(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSendWhatsApp = () => {
    if (cart.length === 0 || !isStoreOpen) return;
    // Check non-name required fields first so user sees validation immediately
    if (orderMode === 'Dine-In' && !tableNumber.trim()) {
      setFormError('Please enter your table or counter token number for Dine-In.');
      return;
    }
    if (orderMode === '5km Delivery' && !deliveryAddress.trim()) {
      setFormError('Please enter your delivery address in Mahbubnagar (within 5 km).');
      return;
    }
    if (!user) {
      setFormError('');
      if (onRequestWhatsApp) {
        onRequestWhatsApp((verifiedUser) => validateAndBuildWhatsAppUrl(verifiedUser));
      }
      return;
    }
    const url = validateAndBuildWhatsAppUrl(user);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/55 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tray, Bundle Builder and WhatsApp Checkout"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: '100%' }}
        animate={{ y: 0 }}
        exit={prefersReduced ? { opacity: 0 } : { y: '100%' }}
        transition={{ duration: 0.5, ease: EASE_OUT }}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-[32px] bg-[var(--canvas)] p-5 text-[var(--ink)] shadow-2xl sm:rounded-[32px] sm:p-7"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 py-1 text-xs font-bold uppercase">
              <Ticket className="h-3.5 w-3.5" />
              <span>Your Tray & WhatsApp Order</span>
            </span>
            <h2 className="font-display mt-2 text-2xl leading-tight uppercase sm:text-3xl">
              {dynamicTitle}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {cart.length > 0 && (
              <motion.button
                whileTap={PRESS_TAP}
                onClick={onClearCart}
                aria-label="Clear tray"
                title="Clear tray"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--card)] text-[var(--ink-muted)] soft-card-shadow hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </motion.button>
            )}
            <motion.button
              whileTap={PRESS_TAP}
              onClick={onClose}
              aria-label="Close tray"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--card)] text-[var(--ink)] soft-card-shadow"
            >
              <X className="h-5 w-5" />
            </motion.button>
          </div>
        </div>

        {/* Closed Banner if outside 10 AM - 12 AM IST */}
        {!isStoreOpen && (
          <div className="mt-4 flex items-center gap-2.5 rounded-[18px] bg-amber-500/15 px-4 py-3 text-xs font-bold text-amber-800 dark:text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              INDIAN BAKERY is currently closed (Hours: 10:00 AM – 12:00 AM IST). Your tray is saved on
              this device—sending opens at 10:00 AM.
            </span>
          </div>
        )}

        {/* Order Mode Toggle: Dine-In / Counter Pickup / 5km Delivery */}
        <div className="mt-4 flex gap-1.5 rounded-full bg-[var(--surface)] p-1">
          {ORDER_MODES.map((mode) => {
            const active = orderMode === mode;
            return (
              <button
                key={mode}
                onClick={() => {
                  setOrderMode(mode);
                  setFormError('');
                }}
                className="relative min-h-[42px] flex-1 rounded-full px-2 text-xs font-bold transition"
              >
                {active && (
                  <motion.span
                    layoutId="bundle-mode-pill"
                    transition={{ duration: 0.25, ease: EASE_OUT }}
                    className="absolute inset-0 rounded-full bg-[#0E0C0E]"
                  />
                )}
                <span className={`relative z-10 ${active ? 'text-white' : 'text-[var(--ink)]'}`}>
                  {mode}
                </span>
              </button>
            );
          })}
        </div>

        {/* Coloured Product Cards with Quantity Steppers */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {bundleCatalog.map((item, idx) => (
            <motion.div
              key={item.cartKey || item.id}
              initial={prefersReduced ? {} : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.05, duration: 0.35, ease: EASE_OUT }}
              className="flex items-center justify-between gap-3 rounded-[20px] p-3.5 text-white shadow-md"
              style={{
                background: `radial-gradient(circle at 25% 25%, ${item.colourWorld.light}, ${item.colourWorld.dark})`,
              }}
            >
              <div className="flex min-w-0 items-center gap-3">
                <img
                  src={item.sceneImage}
                  alt={item.name}
                  className="h-14 w-14 shrink-0 rounded-[14px] object-cover ring-2 ring-white/20"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <VegMark veg={item.veg} />
                    <div className="truncate text-sm font-bold">{item.name}</div>
                  </div>
                  <div className="mt-0.5 text-[11px] text-white/75">
                    {item.selectedSize} · ₹{item.unitPrice}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/35 p-1">
                {item.qty > 0 ? (
                  <>
                    <motion.button
                      whileTap={PRESS_TAP}
                      onClick={() => onUpdateQty(item.cartKey, item.qty - 1)}
                      aria-label={`Decrease ${item.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </motion.button>
                    <span className="w-5 text-center text-xs font-bold tabular-nums">
                      {item.qty}
                    </span>
                    <motion.button
                      whileTap={PRESS_TAP}
                      onClick={() => onUpdateQty(item.cartKey, item.qty + 1)}
                      aria-label={`Increase ${item.name}`}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#0E0C0E]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </motion.button>
                  </>
                ) : (
                  <motion.button
                    whileTap={PRESS_TAP}
                    onClick={() =>
                      onAddProduct({
                        ...item,
                        unitPrice: item.price,
                        selectedSize: item.sizes[0].label,
                        selectedVariant: item.variants[0],
                        personalNote: '',
                      })
                    }
                    className="flex h-9 items-center gap-1 rounded-full bg-white px-3 text-xs font-bold text-[#0E0C0E]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </motion.button>
                )}
              </div>
            </motion.div>
          ))}
        </div>

        {/* Customer Details Form (Name always; Table for Dine-In; Address for Delivery) */}
        <div className="mt-5 space-y-3 rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
          <p className="text-xs font-bold tracking-wider text-[var(--ink-muted)] uppercase">
            Order Details ({orderMode})
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="order-name" className="mb-1 block text-[11px] font-bold">
                Your Name *
              </label>
              <input
                id="order-name"
                type="text"
                maxLength={60}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Aarav / Priya"
                className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
              />
            </div>

            {orderMode === 'Dine-In' && (
              <div>
                <label htmlFor="order-table" className="mb-1 block text-[11px] font-bold">
                  Table / Counter # *
                </label>
                <input
                  id="order-table"
                  type="text"
                  maxLength={20}
                  value={tableNumber}
                  onChange={(e) => setTableNumber(e.target.value)}
                  placeholder="e.g. Table 4"
                  className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
                />
              </div>
            )}

            {orderMode === '5km Delivery' && (
              <div>
                <label htmlFor="order-address" className="mb-1 block text-[11px] font-bold">
                  Mahbubnagar Address (within 5 km) *
                </label>
                <input
                  id="order-address"
                  type="text"
                  maxLength={160}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="House no, street, landmark..."
                  className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
                />
              </div>
            )}

            {orderMode === 'Counter Pickup' && (
              <div>
                <label htmlFor="order-note" className="mb-1 block text-[11px] font-bold">
                  Kitchen / Pickup Note (Optional)
                </label>
                <input
                  id="order-note"
                  type="text"
                  maxLength={120}
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder="e.g. Picking up in 15 mins, eggless"
                  className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
                />
              </div>
            )}
          </div>

          {orderMode !== 'Counter Pickup' && (
            <div>
              <label htmlFor="order-note-extra" className="mb-1 block text-[11px] font-bold">
                Kitchen / Spice Note (Optional)
              </label>
              <input
                id="order-note-extra"
                type="text"
                maxLength={120}
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="e.g. Less spicy, extra sauce, or birthday candles"
                className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
              />
            </div>
          )}

          {formError && (
            <p className="text-xs font-bold text-red-600" role="alert">
              {formError}
            </p>
          )}
          <p className="text-[11px] text-[var(--ink-muted)]">
            Privacy: Used only to pre-fill your WhatsApp order—nothing is stored on any server.
          </p>
        </div>

        {/* Promo / Bundle Tier Preview */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase">
            <span className="text-[var(--ink-muted)]">Counter Promo / Combo Tier</span>
            <span className="text-[var(--accent)]">Subject to counter confirmation</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {DISCOUNTS.map((d) => {
              const active = discountPct === d.pct;
              return (
                <button
                  key={d.label}
                  onClick={() => setDiscountPct(d.pct)}
                  className="relative min-h-[44px] rounded-full bg-[var(--card)] text-xs font-bold soft-card-shadow"
                >
                  {active && (
                    <motion.span
                      layoutId="discount-chip-pill"
                      transition={{ duration: 0.25, ease: EASE_OUT }}
                      className="absolute inset-0 rounded-full bg-[#0E0C0E]"
                    />
                  )}
                  <span className={`relative z-10 ${active ? 'text-white' : 'text-[var(--ink)]'}`}>
                    {d.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Dark Ticket-Shaped Card with Side Notches & Dashed Tear Line */}
        <div className="relative mt-5 overflow-hidden rounded-[24px] bg-[var(--luxury-card)] p-5 text-[var(--luxury-ink)] shadow-xl">
          <span
            aria-hidden="true"
            className="absolute top-1/2 -left-3 h-6 w-6 -translate-y-1/2 rounded-full bg-[var(--canvas)]"
          />
          <span
            aria-hidden="true"
            className="absolute top-1/2 -right-3 h-6 w-6 -translate-y-1/2 rounded-full bg-[var(--canvas)]"
          />

          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-white/60 uppercase">
                {totalItems} {totalItems === 1 ? 'Item' : 'Items'} · {orderMode}
              </p>
              <p className="mt-1 text-xs text-white/70">
                Pay at counter or COD/UPI · No online fee
              </p>
            </div>
            <div className="text-right">
              {discountPct > 0 && subtotal > 0 && (
                <span className="block text-sm text-white/45 line-through">₹{subtotal}</span>
              )}
              <RollingNumber value={discountedTotal} className="font-display text-4xl text-white" />
            </div>
          </div>

          {/* Dashed Tear Line */}
          <div className="my-4 border-t-2 border-dashed border-white/20" />

          {/* Signed-in Status Banner */}
          <div
            className={`mb-3 flex items-center gap-2 rounded-[14px] px-3.5 py-2 text-xs font-bold ${
              user
                ? 'bg-emerald-500/18 text-emerald-300'
                : 'bg-white/10 text-amber-200'
            }`}
          >
            {user ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span className="truncate">
                  Signed in as {user.name} ({user.email})
                </span>
              </>
            ) : (
              <>
                <Lock className="h-4 w-4 shrink-0 text-[#F2B400]" />
                <span>1-Tap Google Sign-In required before sending to WhatsApp</span>
              </>
            )}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <motion.button
              whileTap={PRESS_TAP}
              disabled={cart.length === 0 || !isStoreOpen}
              onClick={handleSendWhatsApp}
              className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MessageCircle className="h-4 w-4" />
              <span>
                {!isStoreOpen
                  ? 'Closed · Opens 10:00 AM'
                  : user
                    ? 'Send Order on WhatsApp'
                    : 'Sign in with Google & Send'}
              </span>
            </motion.button>

            <motion.button
              whileTap={PRESS_TAP}
              disabled={cart.length === 0}
              onClick={handleCopyOrder}
              className="flex min-h-[50px] items-center justify-center gap-1.5 rounded-full bg-white/14 px-4 py-3 text-xs font-bold text-white transition hover:bg-white/24 disabled:opacity-40"
            >
              {copiedOrder ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              <span>{copiedOrder ? 'Copied!' : 'Copy'}</span>
            </motion.button>

            <motion.button
              whileTap={PRESS_TAP}
              disabled={cart.length === 0}
              onClick={() =>
                onProceedToOrder({
                  subtotal,
                  discountedTotal,
                  discountPct,
                  orderMode,
                  customerName: customerName.trim() || 'Guest',
                })
              }
              className="flex min-h-[50px] items-center justify-center gap-2 rounded-full bg-white/14 px-4 py-3 text-xs font-bold text-white transition hover:bg-white/24 disabled:opacity-40"
            >
              <span>Ticket</span>
              <ArrowRight className="h-4 w-4" />
            </motion.button>
          </div>

          <p className="mt-3 text-center text-[11px] text-white/65">
            Your order counts only after INDIAN BAKERY confirms availability & prep time on WhatsApp.
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
}
