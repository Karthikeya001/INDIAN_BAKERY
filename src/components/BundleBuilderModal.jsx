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
import {
  clearCheckoutDraft,
  clearPendingOrderAttempt,
  loadCheckoutDraft,
  loadPendingOrderAttempt,
  saveCheckoutDraft,
  savePendingOrderAttempt,
} from '../utils/checkoutStorage';
import { computeClientZone, requestCustomerLocation } from '../utils/location';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';
import { buildDraftCopyMessage, buildWhatsAppOrderMessage } from '../utils/orderMessages';
import { resolveStoreMeta } from '../utils/storeDisplay';
import RollingNumber from './RollingNumber';
import UpiQrCard from './UpiQrCard';
import VegMark from './VegMark';

const ORDER_MODES = ['Dine-In', 'Counter Pickup'];
const TABLE_QUICK_PICKS = ['Table 1', 'Table 2', 'Table 3', 'Table 4', 'Table 5', 'Table 6', 'Counter'];
const GUEST_QUICK_PICKS = [1, 2, 3, 4, 5, 6];

function makeClientIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ib-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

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
  onCelebrateOrder,
  onClose,
  onProceedToOrder,
}) {
  const prefersReduced = useReducedMotion();
  const initialDraft = useMemo(() => loadCheckoutDraft('tray') || {}, []);
  const initialPending = useMemo(() => loadPendingOrderAttempt('tray'), []);

  const [orderMode, setOrderMode] = useState(() => {
    if (tableQrCode) return 'Dine-In';
    return initialDraft.orderMode === 'Dine-In' ? 'Dine-In' : 'Counter Pickup';
  });
  const [customerName, setCustomerName] = useState(initialDraft.customerName || user?.name || '');
  const [customerPhone, setCustomerPhone] = useState(initialDraft.customerPhone || '');
  const [tableNumber, setTableNumber] = useState(
    tableQrCode ? `Table ${tableQrCode}` : initialDraft.tableNumber || ''
  );
  const [guestCount, setGuestCount] = useState(() => Math.max(1, Number(initialDraft.guestCount || 2)));
  const [diningPreference, setDiningPreference] = useState(
    () =>
      initialDraft.diningPreference ||
      (tableQrCode ? 'Eat at Table' : 'Takeaway Parcel')
  );
  const [orderNote, setOrderNote] = useState(initialDraft.orderNote || '');
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeClientIdempotencyKey());

  // Step 2 UPI state (persisted so reload / UPI app switch never loses pending payment)
  const [pendingUpiOrder, setPendingUpiOrder] = useState(() => initialPending?.order || null);
  const [serverPaymentQr, setServerPaymentQr] = useState(() => initialPending?.paymentQr || null);
  const [upiUtr, setUpiUtr] = useState(() => initialPending?.upiUtr || '');
  const [readyWhatsAppOrder, setReadyWhatsAppOrder] = useState(null);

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

  useEffect(() => {
    saveCheckoutDraft('tray', {
      orderMode,
      customerName,
      customerPhone,
      tableNumber,
      guestCount,
      diningPreference,
      orderNote,
    });
  }, [orderMode, customerName, customerPhone, tableNumber, guestCount, diningPreference, orderNote]);

  useEffect(() => {
    if (pendingUpiOrder) {
      savePendingOrderAttempt('tray', {
        order: pendingUpiOrder,
        paymentQr: serverPaymentQr,
        upiUtr,
      });
    } else {
      clearPendingOrderAttempt('tray');
    }
  }, [pendingUpiOrder, serverPaymentQr, upiUtr]);

  const cartSignature = useMemo(
    () => cart.map((c) => `${c.id}:${c.qty}:${c.selectedSize}:${c.selectedVariant}:${c.unitPrice}`).join('|'),
    [cart]
  );

  // Rotate idempotency key when user edits cart or switches order mode before creating an order
  useEffect(() => {
    if (!pendingUpiOrder) {
      setIdempotencyKey(makeClientIdempotencyKey());
    }
  }, [cartSignature, orderMode, pendingUpiOrder]);

  const isCounterMode = true;
  const paymentMethod = 'COD';

  const zoneInfo = useMemo(
    () =>
      computeClientZone({
        orderMode,
        viaTableQr: Boolean(tableQrCode),
        tableVerified: Boolean(tableQrCode && tableSig),
        gps,
        settings: storeSettings,
      }),
    [orderMode, tableQrCode, tableSig, gps, storeSettings]
  );

  const cartItemsList = useMemo(() => cart.map((c) => ({ ...c, inCart: true })), [cart]);
  const optionalAddOns = useMemo(() => {
    const idsInCart = new Set(cart.map((c) => c.id));
    return products
      .filter((p) => !idsInCart.has(p.id) && p.inStock)
      .slice(0, Math.max(0, 4 - cartItemsList.length))
      .map((p) => ({
        ...p,
        cartKey: `${p.id}-default`,
        unitPrice: p.price,
        qty: 0,
        selectedSize: p.sizes[0].label,
        selectedVariant: p.variants[0],
        inCart: false,
      }));
  }, [cart, cartItemsList.length, products]);

  const totalItems = cart.reduce((sum, item) => sum + item.qty, 0);
  const subtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);

  const isStoreOpen = storeStatus?.isOpen !== false && !storeStatus?.orderingPaused;
  const notAtCounterYet = !zoneInfo.inShopAllowed;

  const dynamicTitle = useMemo(() => {
    if (readyWhatsAppOrder) return `Order Sent · ${readyWhatsAppOrder.order.id}`;
    if (pendingUpiOrder) return `Complete Payment · ${pendingUpiOrder.id}`;
    if (cart.length === 0) return 'Add dishes or pick a quick pairing';
    const parts = cart.slice(0, 3).map((c) => `${c.qty}× ${c.name.split(' ')[0]}`);
    const more = cart.length > 3 ? ` + ${cart.length - 3} more` : '';
    return `Your ${parts.join(' + ')}${more} Order`;
  }, [cart, pendingUpiOrder, readyWhatsAppOrder]);

  const handleDetectGps = async () => {
    setGpsBusy(true);
    setGpsMsg('');
    try {
      const coords = await requestCustomerLocation();
      setGps(coords);
      setGpsMsg(`GPS claimed (±${coords.accuracy} m)`);
    } catch (err) {
      setGpsMsg(err.message || 'Location unavailable.');
    } finally {
      setGpsBusy(false);
    }
  };

  const handleCopyOrder = async () => {
    if (cart.length === 0) return;
    try {
      await navigator.clipboard.writeText(
        buildDraftCopyMessage({ cart, subtotal, orderMode })
      );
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
      setFormError('Please pick which table your order should be served to.');
      return;
    }
    if (!zoneInfo.inShopAllowed) {
      setFormError(
        'Ordering works only inside Indian Bakery (scan a Table/Counter QR or tap "Verify at Shop" GPS).'
      );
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
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        credentials: 'include',
        body: JSON.stringify({
          idempotencyKey,
          orderMode,
          customerName: cleanName,
          customerPhone: digitsPhone,
          tableNumber: tableNumber.trim(),
          guestCount: orderMode === 'Dine-In' ? guestCount : 1,
          diningPreference,
          notes: orderNote.trim(),
          viaTableQr: Boolean(tableQrCode),
          tableSig: tableQrCode ? tableSig : '',
          gpsLat: gps?.lat ?? null,
          gpsLng: gps?.lng ?? null,
          paymentMethod,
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

      if (data.order.payment_method === 'UPI_UTR') {
        // Order created FIRST on server -> now clear cart & show server's exact UPI amount QR!
        setPendingUpiOrder(data.order);
        setServerPaymentQr(data.paymentQr || null);
        if (onClearCart) onClearCart();
        return;
      }

      if (onOrderCreated) onOrderCreated(data.order);

      const meta = resolveStoreMeta(storeSettings);
      const waText = buildWhatsAppOrderMessage({
        order: data.order,
        customerName: cleanName,
        customerPhone: digitsPhone,
        tableNumber: tableNumber.trim(),
        guestCount: orderMode === 'Dine-In' ? guestCount : 1,
        diningPreference,
        locationClaim: zoneInfo.label,
      });
      const waUrl = `https://wa.me/${meta.whatsappNumber}?text=${encodeURIComponent(waText)}`;
      clearCheckoutDraft('tray');
      if (onCelebrateOrder) {
        onCelebrateOrder({ order: data.order, waUrl });
        return;
      }
      setReadyWhatsAppOrder({
        order: data.order,
        waUrl,
        summaryPayload: {
          order: data.order,
          subtotal: data.order.subtotal,
          orderMode,
          customerName: cleanName,
        },
      });
    } catch {
      setFormError('Network error while creating your order. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitUtr = async () => {
    if (!pendingUpiOrder || submitting) return;
    const cleanUtr = upiUtr.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]{10,22}$/.test(cleanUtr)) {
      setFormError('Please pay via UPI and enter the valid 10–22 character UTR / Ref number.');
      return;
    }

    setFormError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'submit_utr',
          orderId: pendingUpiOrder.id,
          upiUtr: cleanUtr,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        setFormError(data.error || 'Could not submit UTR. Please check and retry.');
        return;
      }

      if (onOrderCreated) onOrderCreated(data.order);
      const meta = resolveStoreMeta(storeSettings);
      const waText = buildWhatsAppOrderMessage({
        order: data.order,
        customerName: data.order.customer_name,
        customerPhone: data.order.customer_phone,
        tableNumber: data.order.table_number,
        guestCount: data.order.guest_count,
        diningPreference: data.order.dining_preference,
        locationClaim: zoneInfo.label,
      });
      const waUrl = `https://wa.me/${meta.whatsappNumber}?text=${encodeURIComponent(waText)}`;

      clearPendingOrderAttempt('tray');
      clearCheckoutDraft('tray');
      setPendingUpiOrder(null);
      setServerPaymentQr(null);
      setUpiUtr('');
      if (onCelebrateOrder) {
        onCelebrateOrder({ order: data.order, waUrl });
        return;
      }
      setReadyWhatsAppOrder({
        order: data.order,
        waUrl,
        summaryPayload: {
          order: data.order,
          subtotal: data.order.subtotal,
          orderMode: data.order.order_mode,
          customerName: data.order.customer_name,
        },
      });
    } catch {
      setFormError('Network error while attaching UTR. Please open My Orders to retry.');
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
      aria-label="Tray, Location Check and Order Checkout"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: '100%' }}
        animate={{ y: 0 }}
        exit={prefersReduced ? { opacity: 0 } : { y: '100%' }}
        transition={{ duration: 0.45, ease: EASE_OUT }}
        className="relative max-h-[92vh] w-full max-w-2xl overflow-x-hidden overflow-y-auto overscroll-contain rounded-t-[32px] bg-[var(--canvas)] p-4 text-[var(--ink)] shadow-2xl sm:rounded-[32px] sm:p-7"
      >
        {/* Top Row */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="inline-block rounded-full bg-[var(--surface)] px-3 py-1 text-[11px] font-bold tracking-wider text-[var(--accent)] uppercase">
              {pendingUpiOrder ? 'Step 2 · Pay Server Amount' : 'Server-Priced Checkout'}
            </span>
            <h2 className="font-display mt-2 text-2xl leading-tight uppercase sm:text-3xl">
              {dynamicTitle}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!pendingUpiOrder && cart.length > 0 && (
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

        {/* Step 3 View: Tap-to-Open WhatsApp Button (iPhone Safari Safe) */}
        {readyWhatsAppOrder ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-[22px] border border-emerald-600/35 bg-emerald-500/12 p-5 text-xs">
              <p className="flex items-center gap-2 text-sm font-extrabold text-emerald-900">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <span>Order {readyWhatsAppOrder.order.id} Created!</span>
              </p>
              <p className="mt-1.5 leading-relaxed text-[var(--ink-muted)]">
                Your order is saved on the server for ₹{readyWhatsAppOrder.order.subtotal}. Tap the
                green button below to open WhatsApp cleanly without iPhone or popup blockers.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <a
                href={readyWhatsAppOrder.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-lg hover:bg-emerald-500"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Tap to Open WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  const summary = readyWhatsAppOrder.summaryPayload;
                  setReadyWhatsAppOrder(null);
                  if (onProceedToOrder) onProceedToOrder(summary);
                }}
                className="min-h-[52px] rounded-full bg-[var(--surface)] px-5 text-xs font-extrabold text-[var(--ink)]"
              >
                Track in My Orders
              </button>
            </div>
          </div>
        ) : pendingUpiOrder ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-[20px] border border-emerald-600/30 bg-emerald-500/10 p-4 text-xs">
              <p className="font-extrabold text-emerald-800 uppercase">
                Order Saved on Server ({pendingUpiOrder.id}) · Total ₹{pendingUpiOrder.subtotal}
              </p>
              <p className="mt-1 text-[var(--ink-muted)]">
                Pay the exact server amount below via UPI, then submit your 12-digit UTR. Staff will
                confirm the bank credit before cooking begins.
              </p>
            </div>

            <UpiQrCard
              upiId={serverPaymentQr?.upiId || storeSettings?.upiId}
              upiName={serverPaymentQr?.upiName || storeSettings?.upiName}
              amount={serverPaymentQr?.amount || pendingUpiOrder.advance_due || pendingUpiOrder.subtotal}
              note={serverPaymentQr?.note || `IB ${pendingUpiOrder.id}`}
              utr={upiUtr}
              onUtrChange={setUpiUtr}
            />

            {formError && (
              <p className="rounded-[14px] bg-red-500/12 px-3.5 py-2.5 text-xs font-bold text-red-700" role="alert">
                {formError}
              </p>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <motion.button
                whileTap={PRESS_TAP}
                disabled={submitting}
                onClick={handleSubmitUtr}
                className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-lg hover:bg-emerald-500 disabled:opacity-50"
              >
                <MessageCircle className="h-4 w-4" />
                <span>{submitting ? 'Submitting UTR...' : 'Submit UTR & Notify on WhatsApp'}</span>
              </motion.button>
              <button
                type="button"
                onClick={() => {
                  setPendingUpiOrder(null);
                  setServerPaymentQr(null);
                  if (onProceedToOrder) onProceedToOrder(null);
                }}
                className="min-h-[50px] rounded-full bg-[var(--surface)] px-5 text-xs font-bold text-[var(--ink)]"
              >
                Pay Later in My Orders
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Store Closed / Counter Offline Alert */}
            {!isStoreOpen && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-amber-500/15 px-4 py-3 text-xs font-semibold text-amber-900">
                <div className="flex min-w-0 items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    {storeStatus?.orderingPaused
                      ? storeStatus.statusText
                      : 'Counter is currently closed (10 AM – 12 AM). You can pre-order a Custom Cake anytime via Full Menu → Custom Cake Studio.'}
                  </span>
                </div>
                {storeStatus?.orderingPaused && (
                  <a
                    href={resolveStoreMeta(storeSettings).telHref}
                    className="rounded-full bg-[#17120F] px-3 py-1.5 text-[11px] font-extrabold text-[#F2B400]"
                  >
                    Call {resolveStoreMeta(storeSettings).phoneDisplay}
                  </a>
                )}
              </div>
            )}

            {/* Order Mode Segmented Switcher (In-Shop Only: Dine-In or At Counter) */}
            <div className="mt-5 flex gap-1.5 rounded-full bg-[var(--surface)] p-1.5">
              {ORDER_MODES.map((mode) => {
                const active = orderMode === mode;
                return (
                  <button
                    key={mode}
                    onClick={() => {
                      setOrderMode(mode);
                      if (mode === 'Counter Pickup' && diningPreference === 'Eat at Table') {
                        setDiningPreference('Takeaway Parcel');
                      } else if (mode === 'Dine-In' && diningPreference === 'Takeaway Parcel' && !initialDraft.diningPreference) {
                        setDiningPreference('Eat at Table');
                      }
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
                        active ? 'text-white' : 'text-[var(--ink)]'
                      }`}
                    >
                      {mode === 'Dine-In' ? 'Dine-In (Table)' : 'At Counter / Takeaway'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* SECTION A: Items Actually In Customer's Tray (Only These Will Be Ordered) */}
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold tracking-wide text-[var(--ink)] uppercase">
                  In Your Tray ({totalItems} {totalItems === 1 ? 'item' : 'items'} · ₹{subtotal})
                </p>
                <span className="text-[11px] font-bold text-emerald-700">
                  Only these items are in your order
                </span>
              </div>

              {cartItemsList.length === 0 ? (
                <div className="rounded-[18px] border border-dashed border-black/20 bg-[var(--surface)] p-4 text-center text-xs font-semibold text-[var(--ink-muted)]">
                  Your tray is empty right now. Tap <strong>+ Add</strong> on any quick item below
                  or pick dishes from the menu.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {cartItemsList.map((item, idx) => (
                    <motion.div
                      key={item.cartKey || item.id}
                      initial={prefersReduced ? {} : { opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.05, duration: 0.35, ease: EASE_OUT }}
                      className="flex min-w-0 items-center justify-between gap-2.5 rounded-[20px] p-3 text-white shadow-md sm:p-3.5"
                      style={{
                        background: `radial-gradient(circle at 25% 25%, ${item.colourWorld.light}, ${item.colourWorld.dark})`,
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <img
                          src={item.sceneImage}
                          alt={item.name}
                          className="h-12 w-12 shrink-0 rounded-[12px] object-cover ring-2 ring-white/20 sm:h-14 sm:w-14"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <VegMark veg={item.veg} />
                            <div className="truncate text-sm font-bold">{item.name}</div>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-white/75">
                            {item.selectedSize} · ₹{item.unitPrice} each
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1 rounded-full bg-black/35 p-1">
                        <motion.button
                          whileTap={PRESS_TAP}
                          onClick={() => onUpdateQty(item.cartKey, item.qty - 1)}
                          aria-label={`Decrease ${item.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </motion.button>
                        <span className="w-5 text-center text-xs font-bold tabular-nums">{item.qty}</span>
                        <motion.button
                          whileTap={PRESS_TAP}
                          onClick={() => onUpdateQty(item.cartKey, item.qty + 1)}
                          aria-label={`Increase ${item.name}`}
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#0E0C0E]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </motion.button>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </div>

            {/* SECTION B: Optional Suggestions (Clearly Separate — NOT in Tray Unless Added) */}
            {optionalAddOns.length > 0 && (
              <div className="mt-4 rounded-[20px] border border-dashed border-black/15 bg-[var(--surface)]/75 p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-1">
                  <p className="text-[11px] font-extrabold tracking-wide text-[var(--ink)] uppercase">
                    Optional Quick Add-Ons
                  </p>
                  <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
                    Not in your order unless you tap <strong>+ Add</strong>
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {optionalAddOns.map((item) => (
                    <div
                      key={item.cartKey || item.id}
                      className="flex min-w-0 items-center justify-between gap-2 rounded-[16px] bg-white p-2.5 text-[#17120F] shadow-sm ring-1 ring-black/8"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <img
                          src={item.sceneImage}
                          alt={item.name}
                          className="h-10 w-10 shrink-0 rounded-[10px] object-cover ring-1 ring-black/10"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <VegMark veg={item.veg} />
                            <div className="truncate text-xs font-extrabold">{item.name}</div>
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-[#665B54]">
                            {item.selectedSize} · ₹{item.unitPrice}
                          </div>
                        </div>
                      </div>
                      <motion.button
                        whileTap={PRESS_TAP}
                        onClick={() =>
                          onAddProduct({
                            ...item,
                            unitPrice: Number(item.sizes?.[0]?.price ?? item.price),
                            selectedSize: item.sizes[0].label,
                            selectedVariant: item.variants[0],
                            personalNote: '',
                          })
                        }
                        className="flex h-8 shrink-0 items-center gap-1 rounded-full bg-[#17120F] px-3 text-xs font-extrabold text-[#F2B400]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </motion.button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* In-Shop Verification Card (Menu open everywhere; ordering at Dine-In / Counter only) */}
            <div
              className={`mt-5 rounded-[20px] border p-4 soft-card-shadow ${
                zoneInfo.inShopAllowed
                  ? 'border-emerald-600/30 bg-emerald-500/10'
                  : 'border-amber-500/40 bg-amber-500/12'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <MapPin
                    className={`h-4 w-4 shrink-0 ${
                      zoneInfo.inShopAllowed ? 'text-emerald-600' : 'text-amber-700'
                    }`}
                  />
                  <span className="text-xs font-extrabold">{zoneInfo.label}</span>
                </div>

                {!tableQrCode && (
                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={gpsBusy}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#0E0C0E] px-3.5 text-[11px] font-bold text-white transition hover:opacity-85 disabled:opacity-50"
                  >
                    <Navigation className="h-3 w-3 text-[#F2B400]" />
                    <span>
                      {gpsBusy
                        ? 'Checking Shop GPS...'
                        : zoneInfo.inShopAllowed
                          ? 'Refresh Shop GPS ✓'
                          : 'Verify I’m at Counter (GPS)'}
                    </span>
                  </button>
                )}
              </div>
              {gpsMsg && <p className="mt-1.5 text-[11px] font-semibold text-[var(--ink-muted)]">{gpsMsg}</p>}
              <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                Ordering is exclusively for guests inside Indian Bakery (Dine-In &amp; Counter).
                Scan your Table QR or confirm GPS at the shop to place your order.
              </p>
            </div>

            {/* Customer Details Form */}
            <div className="mt-4 space-y-3 rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
              <p className="text-xs font-bold tracking-wider text-[var(--ink-muted)] uppercase">
                Guest &amp; Service Details ({orderMode === 'Dine-In' ? 'Dine-In' : 'At Counter'})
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
                  <>
                    <div className="sm:col-span-2">
                      <span className="mb-1.5 block text-[11px] font-bold">
                        How Many People With You? *
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {GUEST_QUICK_PICKS.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setGuestCount(n)}
                            className={`min-h-[38px] min-w-[44px] rounded-full px-3 text-xs font-extrabold transition ${
                              guestCount === n
                                ? 'bg-[#0E0C0E] text-[#F2B400] shadow'
                                : 'bg-[var(--surface)] text-[var(--ink)]'
                            }`}
                          >
                            {n === 6 ? '6+ People' : `${n} ${n === 1 ? 'Person' : 'People'}`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="order-table" className="mb-1.5 block text-[11px] font-bold">
                        Serve to Which Table? *
                      </label>
                      {!tableQrCode && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {TABLE_QUICK_PICKS.map((tbl) => (
                            <button
                              key={tbl}
                              type="button"
                              onClick={() => setTableNumber(tbl)}
                              className={`min-h-[34px] rounded-full px-3 text-[11px] font-extrabold transition ${
                                tableNumber === tbl
                                  ? 'bg-[#0E0C0E] text-[#F2B400]'
                                  : 'bg-[var(--surface)] text-[var(--ink)]'
                              }`}
                            >
                              {tbl}
                            </button>
                          ))}
                        </div>
                      )}
                      <input
                        id="order-table"
                        type="text"
                        maxLength={20}
                        value={tableNumber}
                        readOnly={Boolean(tableQrCode)}
                        onChange={(e) => setTableNumber(e.target.value)}
                        placeholder="Tap a table above or type Table #"
                        className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] read-only:opacity-80 focus:outline-2 focus:outline-[var(--accent)]"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <span className="mb-1.5 block text-[11px] font-bold">
                    Eat Here or Take Away (Parcel)?
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {['Eat at Table', 'Takeaway Parcel'].map((pref) => (
                      <button
                        key={pref}
                        type="button"
                        onClick={() => setDiningPreference(pref)}
                        className={`min-h-[42px] rounded-[14px] px-3 text-xs font-extrabold transition ${
                          diningPreference === pref
                            ? 'bg-[#0E0C0E] text-[#F2B400] shadow'
                            : 'bg-[var(--surface)] text-[var(--ink)]'
                        }`}
                      >
                        {pref === 'Eat at Table' ? '🍽️ Eat at Table' : '🛍️ Take Away (Parcel)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="order-note" className="mb-1 block text-[11px] font-bold">
                    Anything Else? (Optional — Eggless, Spice, Extra Plates)
                  </label>
                  <input
                    id="order-note"
                    type="text"
                    maxLength={160}
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="e.g. 100% eggless, less spicy, extra plates / ketchup"
                    className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)] focus:outline-2 focus:outline-[var(--accent)]"
                  />
                </div>
              </div>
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
                    {isCounterMode
                      ? 'Pay at Counter after staff confirm your order'
                      : 'Step 1 checks stock & hours · Step 2 shows server UPI QR'}
                  </p>
                </div>
                <RollingNumber value={subtotal} className="font-display text-4xl text-white" />
              </div>

              <div className="my-4 border-t-2 border-dashed border-white/20" />

              <div
                className={`mb-3 flex items-center gap-2 rounded-[14px] px-3.5 py-2 text-xs font-bold ${
                  user ? 'bg-emerald-500/18 text-emerald-300' : 'bg-white/10 text-amber-200'
                }`}
              >
                {user ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                    <span className="truncate">
                      Signed in: {user.name} ({user.email})
                    </span>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4 shrink-0 text-[#F2B400]" />
                    <span>Google Sign-In required to place in-shop counter orders</span>
                  </>
                )}
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row">
                <motion.button
                  whileTap={PRESS_TAP}
                  disabled={cart.length === 0 || !isStoreOpen || notAtCounterYet || submitting}
                  onClick={handleSubmitOrder}
                  className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>
                    {storeStatus?.orderingPaused
                      ? `Paused · Call ${resolveStoreMeta(storeSettings).phoneDisplay}`
                      : !isStoreOpen
                        ? 'Closed · Opens 10:00 AM'
                        : notAtCounterYet
                          ? 'Scan Table QR or Verify Shop GPS'
                          : submitting
                            ? 'Checking Stock & Price...'
                            : !user
                              ? 'Sign in with Google & Continue'
                              : isCounterMode
                                ? 'Place Counter Order & Send WhatsApp'
                                : 'Create Order & Get UPI QR'}
                  </span>
                </motion.button>

                <motion.button
                  whileTap={PRESS_TAP}
                  disabled={cart.length === 0}
                  onClick={handleCopyOrder}
                  className="flex min-h-[50px] items-center justify-center gap-1.5 rounded-full bg-white/14 px-4 py-3 text-xs font-bold text-white transition hover:bg-white/24 disabled:opacity-40"
                >
                  {copiedOrder ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedOrder ? 'Draft Copied' : 'Copy Draft'}</span>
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
          </>
        )}
      </motion.div>
    </motion.div>
  );
}
