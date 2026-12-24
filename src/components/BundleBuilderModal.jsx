import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { STORE_INFO } from '../data/bakeryData';
import { computeClientZone, requestCustomerLocation } from '../utils/location';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';
import { resolveStoreMeta } from '../utils/storeDisplay';
import RollingNumber from './RollingNumber';
import UpiQrCard from './UpiQrCard';
import VegMark from './VegMark';

const ORDER_MODES = ['Dine-In', 'Counter Pickup', '5km Delivery'];

export default function BundleBuilderModal({
  products,
  cart,
  user,
  storeStatus,
  storeSettings,
  tableQrCode = '',
  tableSig = '',
  onUpdateQty,
  onAddProduct,
  onClearCart,
  onRequireSignIn,
  onOrderCreated,
  onClose,
  onProceedToOrder,
}) {
  const prefersReduced = useReducedMotion();
  const [orderMode, setOrderMode] = useState(tableQrCode ? 'Dine-In' : 'Counter Pickup');
  const [customerName, setCustomerName] = useState(user?.name || '');
  const [customerPhone, setCustomerPhone] = useState('');
  const [tableNumber, setTableNumber] = useState(tableQrCode ? `Table ${tableQrCode}` : '');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('COD');
  const [upiUtr, setUpiUtr] = useState('');

  const [gps, setGps] = useState(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsMsg, setGpsMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [copiedOrder, setCopiedOrder] = useState(false);

  useEffect(() => {
    if (user?.name && !customerName) {
      setCustomerName(user.name);
    }
  }, [user, customerName]);

  useEffect(() => {
    if (tableQrCode) {
      setOrderMode('Dine-In');
      setTableNumber(`Table ${tableQrCode}`);
    }
  }, [tableQrCode]);

  const zoneInfo = useMemo(
    () =>
      computeClientZone({
        orderMode,
        viaTableQr: Boolean(tableQrCode && orderMode === 'Dine-In'),
        gps,
        settings: storeSettings,
      }),
    [orderMode, tableQrCode, gps, storeSettings]
  );

  // Automatically enforce UPI Prepay whenever COD is disallowed by zone rules
  useEffect(() => {
    if (!zoneInfo.codAllowed && paymentMethod === 'COD') {
      setPaymentMethod('UPI_UTR');
    }
  }, [zoneInfo.codAllowed, paymentMethod]);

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
  const hasEggless = cart.some(
    (c) => /eggless/i.test(c.selectedVariant || '') || /eggless/i.test(c.personalNote || '')
  );

  const isStoreOpen = storeStatus?.isOpen !== false;
  const isDeliveryOpen = storeStatus?.isDeliveryOpen !== false;
  const deliveryBlockedByZoneOrHour =
    orderMode === '5km Delivery' && (!isDeliveryOpen || !zoneInfo.deliveryAllowed);

  const dynamicTitle = useMemo(() => {
    if (cart.length === 0) return 'Add dishes or pick a quick pairing';
    const parts = cart.slice(0, 3).map((c) => `${c.qty}× ${c.name.split(' ')[0]}`);
    const more = cart.length > 3 ? ` + ${cart.length - 3} more` : '';
    return `Your ${parts.join(' + ')}${more} Order`;
  }, [cart]);

  const handleDetectGps = async () => {
    setGpsBusy(true);
    setGpsMsg('');
    try {
      const coords = await requestCustomerLocation();
      setGps(coords);
      setGpsMsg(`GPS locked (±${coords.accuracy} m)`);
    } catch (err) {
      setGpsMsg(err.message || 'Location unavailable.');
    } finally {
      setGpsBusy(false);
    }
  };

  const buildOrderMessage = (orderId = '', verifiedUser = user) => {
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

    const egglessAlert =
      hasEggless || /eggless/i.test(orderNote)
        ? '⚠️ 100% EGGLESS ORDER REQUIRED\n\n'
        : '';

    const payLine =
      paymentMethod === 'UPI_UTR'
        ? `Payment: ✅ PREPAID UPI (UTR: ${upiUtr})`
        : 'Payment: COD / Pay at Counter';

    const distLine =
      zoneInfo.distanceKm !== null ? `GPS Distance: ${zoneInfo.distanceKm} km from shop\n` : '';

    return `${egglessAlert}Hi INDIAN BAKERY!${
      orderId ? ` Verified Order *${orderId}*` : ''
    }\nMode: *${orderMode}*\nCustomer: *${finalName}* (${customerPhone.trim() || 'No phone'})\n${distLine}${payLine}\n\n${lines.join(
      '\n'
    )}\n\n*Total: ₹${subtotal}*\n${locationLine}${
      orderNote.trim() ? `\nNote: ${orderNote.trim()}` : ''
    }`;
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

  const handleSubmitOrder = async () => {
    if (cart.length === 0 || !isStoreOpen || submitting) return;

    const cleanName = customerName.trim() || user?.name || '';
    const digitsPhone = customerPhone.replace(/\D/g, '').replace(/^91(\d{10})$/, '$1');
    if (cleanName.length < 2) {
      setFormError('Please enter your name.');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(digitsPhone)) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (orderMode === 'Dine-In' && !tableNumber.trim()) {
      setFormError('Please enter your table or counter token number for Dine-In.');
      return;
    }
    if (orderMode === '5km Delivery') {
      if (!isDeliveryOpen) {
        setFormError('5 km Delivery runs 8 AM – 9 PM. Counter Pickup & Dine-In are open till 12 AM.');
        return;
      }
      if (!zoneInfo.deliveryAllowed) {
        setFormError(`Delivery is limited to ${storeSettings?.prepayRadiusKm ?? 15} km. Switch to Counter Pickup.`);
        return;
      }
      if (deliveryAddress.trim().length < 8) {
        setFormError('Please enter a complete Mahbubnagar delivery address.');
        return;
      }
    }
    if (paymentMethod === 'COD' && !zoneInfo.codAllowed) {
      setFormError(`${zoneInfo.label}. Please verify GPS within 5 km or pay via UPI.`);
      return;
    }
    if (paymentMethod === 'UPI_UTR' && !/^[A-Za-z0-9]{10,22}$/.test(upiUtr.trim())) {
      setFormError('Please pay via UPI and enter the valid 12-digit UTR / Ref number.');
      return;
    }

    if (!user) {
      setFormError('');
      if (onRequireSignIn) onRequireSignIn();
      return;
    }

    setFormError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          orderMode,
          customerName: cleanName,
          customerPhone: digitsPhone,
          tableNumber: tableNumber.trim(),
          deliveryAddress: deliveryAddress.trim(),
          notes: orderNote.trim(),
          viaTableQr: Boolean(tableQrCode && orderMode === 'Dine-In'),
          tableSig: tableQrCode && orderMode === 'Dine-In' ? tableSig : '',
          gpsLat: gps?.lat ?? null,
          gpsLng: gps?.lng ?? null,
          paymentMethod,
          upiUtr: paymentMethod === 'UPI_UTR' ? upiUtr.trim() : '',
          items: cart.map((c) => ({
            id: c.id,
            qty: c.qty,
            selectedSize: c.selectedSize,
            selectedVariant: c.selectedVariant,
            personalNote: c.personalNote || '',
          })),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        setFormError(data.error || 'Could not place order. Please check your details.');
        return;
      }

      if (onOrderCreated) onOrderCreated(data.order);

      const meta = resolveStoreMeta(storeSettings);
      const waUrl = `https://wa.me/${meta.whatsappNumber}?text=${encodeURIComponent(
        buildOrderMessage(data.order.id, user)
      )}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');

      if (onProceedToOrder) {
        onProceedToOrder({
          order: data.order,
          subtotal: data.order.subtotal,
          orderMode,
          customerName: cleanName,
        });
      }
    } catch {
      setFormError('Network error while saving your verified order. Please try again.');
    } finally {
      setSubmitting(false);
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
      aria-label="Tray, Location Check and Verified Checkout"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: '100%' }}
        animate={{ y: 0 }}
        exit={prefersReduced ? { opacity: 0 } : { y: '100%' }}
        transition={{ duration: 0.45, ease: EASE_OUT }}
        className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-[32px] bg-[var(--canvas)] p-5 text-[var(--ink)] shadow-2xl sm:rounded-[32px] sm:p-7"
      >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-block rounded-full bg-[var(--surface)] px-3 py-1 text-[11px] font-bold tracking-wider text-[var(--accent)] uppercase">
              Verified Counter Checkout
            </span>
            <h2 className="font-display mt-2 text-2xl leading-tight uppercase sm:text-3xl">
              {dynamicTitle}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {cart.length > 0 && (
              <button
                onClick={onClearCart}
                title="Clear tray"
                aria-label="Clear tray"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink-muted)] hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <motion.button
              whileTap={PRESS_TAP}
              onClick={onClose}
              aria-label="Close bundle tray"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--card)] soft-card-shadow"
            >
              <X className="h-5 w-5" />
            </motion.button>
          </div>
        </div>

        {/* Store Closed Alert */}
        {!isStoreOpen && (
          <div className="mt-4 flex items-center gap-2.5 rounded-[16px] bg-amber-500/15 px-4 py-3 text-xs font-semibold text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              Counter is currently closed (10 AM – 12 AM). You can pre-order a Custom Cake anytime
              via Full Menu → Custom Cake Studio.
            </span>
          </div>
        )}

        {/* Order Mode Segmented Switcher */}
        <div className="mt-5 flex gap-1.5 rounded-full bg-[var(--surface)] p-1.5">
          {ORDER_MODES.map((mode) => {
            const active = orderMode === mode;
            const disabledDelivery = mode === '5km Delivery' && !isDeliveryOpen;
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
                <span
                  className={`relative z-10 ${
                    active ? 'text-white' : disabledDelivery ? 'text-[var(--ink-muted)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {mode}
                  {disabledDelivery ? ' (9 PM)' : ''}
                </span>
              </button>
            );
          })}
        </div>

        {/* Cart Cards */}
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
                    <span className="w-5 text-center text-xs font-bold tabular-nums">{item.qty}</span>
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

        {/* Zone & GPS Verification Card */}
        <div className="mt-5 rounded-[20px] border border-black/10 bg-[var(--card)] p-4 soft-card-shadow">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MapPin
                className={`h-4 w-4 shrink-0 ${
                  zoneInfo.codAllowed ? 'text-emerald-600' : 'text-amber-600'
                }`}
              />
              <span className="text-xs font-extrabold">{zoneInfo.label}</span>
            </div>

            {!(tableQrCode && orderMode === 'Dine-In') && (
              <button
                type="button"
                onClick={handleDetectGps}
                disabled={gpsBusy}
                className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0E0C0E] px-3.5 text-[11px] font-bold text-white transition hover:opacity-85 disabled:opacity-50"
              >
                <Navigation className="h-3 w-3 text-[#F2B400]" />
                <span>
                  {gpsBusy
                    ? 'Locating...'
                    : gps
                      ? 'Refresh GPS'
                      : `Verify GPS for ${storeSettings?.codRadiusKm ?? 5}km COD`}
                </span>
              </button>
            )}
          </div>
          {gpsMsg && <p className="mt-1.5 text-[11px] font-semibold text-[var(--ink-muted)]">{gpsMsg}</p>}
          <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
            0–{storeSettings?.codRadiusKm ?? 5} km: COD or UPI · {storeSettings?.codRadiusKm ?? 5}–
            {storeSettings?.prepayRadiusKm ?? 15} km (or GPS off): UPI Prepay required.
          </p>
        </div>

        {/* Customer Details Form */}
        <div className="mt-4 space-y-3 rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
          <p className="text-xs font-bold tracking-wider text-[var(--ink-muted)] uppercase">
            Customer & Order Details ({orderMode})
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
                placeholder="Full name"
                className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
              />
            </div>

            <div>
              <label htmlFor="order-phone" className="mb-1 block text-[11px] font-bold">
                Mobile Number (10 digits) *
              </label>
              <input
                id="order-phone"
                type="tel"
                inputMode="numeric"
                maxLength={14}
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="e.g. 9848012345"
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
                  readOnly={Boolean(tableQrCode)}
                  onChange={(e) => setTableNumber(e.target.value)}
                  placeholder="e.g. Table 4"
                  className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] read-only:opacity-80 focus:outline-2 focus:outline-[var(--accent)]"
                />
              </div>
            )}

            {orderMode === '5km Delivery' && (
              <div>
                <label htmlFor="order-address" className="mb-1 block text-[11px] font-bold">
                  Mahbubnagar Address *
                </label>
                <input
                  id="order-address"
                  type="text"
                  maxLength={180}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="House no, street, landmark..."
                  className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
                />
              </div>
            )}

            <div className={orderMode === 'Counter Pickup' ? 'sm:col-span-2' : ''}>
              <label htmlFor="order-note" className="mb-1 block text-[11px] font-bold">
                Kitchen / Dietary Note (Optional)
              </label>
              <input
                id="order-note"
                type="text"
                maxLength={160}
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder="e.g. 100% eggless, less spicy, extra ketchup"
                className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
              />
            </div>
          </div>
        </div>

        {/* Payment Method Switcher: COD (Zone 1 Only) vs UPI + UTR */}
        <div className="mt-4 space-y-3">
          <div className="flex gap-2 rounded-full bg-[var(--surface)] p-1.5">
            <button
              type="button"
              disabled={!zoneInfo.codAllowed}
              onClick={() => setPaymentMethod('COD')}
              className={`min-h-[42px] flex-1 rounded-full px-3 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                paymentMethod === 'COD' ? 'bg-[#0E0C0E] text-white shadow' : 'text-[var(--ink)]'
              }`}
            >
              {zoneInfo.codAllowed ? 'COD / Pay at Counter' : 'COD (Within 5km GPS Only)'}
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('UPI_UTR')}
              className={`min-h-[42px] flex-1 rounded-full px-3 text-xs font-bold transition ${
                paymentMethod === 'UPI_UTR' ? 'bg-[#0E0C0E] text-white shadow' : 'text-[var(--ink)]'
              }`}
            >
              Prepay Now (UPI + UTR)
            </button>
          </div>

          {paymentMethod === 'UPI_UTR' && subtotal > 0 && (
            <UpiQrCard
              upiId={storeSettings?.upiId}
              upiName={storeSettings?.upiName}
              amount={subtotal}
              note={`IB ${orderMode}`}
              utr={upiUtr}
              onUtrChange={setUpiUtr}
            />
          )}
        </div>

        {formError && (
          <p
            className="mt-3 rounded-[14px] bg-red-500/12 px-3.5 py-2.5 text-xs font-bold text-red-700"
            role="alert"
          >
            {formError}
          </p>
        )}

        {/* Dark Ticket Summary Bar */}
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
              <p className="mt-1 text-xs text-white/75">
                {paymentMethod === 'UPI_UTR'
                  ? 'Prepaid UPI · UTR checked at counter'
                  : 'COD / Counter Pay · Zero platform fee'}
              </p>
            </div>
            <RollingNumber value={subtotal} className="font-display text-4xl text-white" />
          </div>

          <div className="my-4 border-t-2 border-dashed border-white/20" />

          {/* Google Verification Status */}
          <div
            className={`mb-3 flex items-center gap-2 rounded-[14px] px-3.5 py-2 text-xs font-bold ${
              user ? 'bg-emerald-500/18 text-emerald-300' : 'bg-white/10 text-amber-200'
            }`}
          >
            {user ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span className="truncate">
                  Verified Customer: {user.name} ({user.email})
                </span>
              </>
            ) : (
              <>
                <Lock className="h-4 w-4 shrink-0 text-[#F2B400]" />
                <span>1-Tap Google Sign-In required to confirm real customer orders</span>
              </>
            )}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <motion.button
              whileTap={PRESS_TAP}
              disabled={cart.length === 0 || !isStoreOpen || deliveryBlockedByZoneOrHour || submitting}
              onClick={handleSubmitOrder}
              className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MessageCircle className="h-4 w-4" />
              <span>
                {!isStoreOpen
                  ? 'Closed · Opens 10:00 AM'
                  : deliveryBlockedByZoneOrHour
                    ? 'Delivery Closed / Out of Range'
                    : submitting
                      ? 'Saving Verified Order...'
                      : user
                        ? 'Confirm Order & Send on WhatsApp'
                        : 'Sign in with Google & Confirm'}
              </span>
            </motion.button>

            <motion.button
              whileTap={PRESS_TAP}
              disabled={cart.length === 0}
              onClick={handleCopyOrder}
              className="flex min-h-[50px] items-center justify-center gap-1.5 rounded-full bg-white/14 px-4 py-3 text-xs font-bold text-white transition hover:bg-white/24 disabled:opacity-40"
            >
              {copiedOrder ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              <span>{copiedOrder ? 'Copied' : 'Copy'}</span>
            </motion.button>

            <motion.button
              whileTap={PRESS_TAP}
              onClick={() => onProceedToOrder && onProceedToOrder(null)}
              className="flex min-h-[50px] items-center justify-center gap-1.5 rounded-full bg-white/14 px-4 py-3 text-xs font-bold text-white transition hover:bg-white/24"
            >
              <ShieldCheck className="h-4 w-4 text-[#F2B400]" />
              <span>My Orders</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </motion.button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
