import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Plus,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  clearCheckoutDraft,
  clearPendingOrderAttempt,
  loadCheckoutDraft,
  loadPendingOrderAttempt,
  loadSavedCustomerProfile,
  saveCheckoutDraft,
  savePendingOrderAttempt,
  saveSavedCustomerProfile,
} from '../utils/checkoutStorage';
import { computeClientZone, requestCustomerLocation } from '../utils/location';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';
import { buildDraftCopyMessage, buildWhatsAppOrderMessage } from '../utils/orderMessages';
import { resolveStoreMeta } from '../utils/storeDisplay';
import RollingNumber from './RollingNumber';
import UpiQrCard from './UpiQrCard';
import VegMark from './VegMark';

const TABLE_QUICK_PICKS = [
  'Table 1',
  'Table 2',
  'Table 3',
  'Table 4',
  'Table 5',
  'Table 6',
  'Table 7',
  'Table 8',
];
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
  const savedProfile = useMemo(() => loadSavedCustomerProfile() || {}, []);
  const initialDraft = useMemo(() => loadCheckoutDraft('tray') || {}, []);
  const initialPending = useMemo(() => loadPendingOrderAttempt('tray'), []);

  const [step, setStep] = useState(() => {
    const s = initialDraft.step;
    return ['tray', 'location', 'dining', 'details'].includes(s) && cart.length > 0 ? s : 'tray';
  }); // 'tray' | 'location' | 'dining' | 'details'
  const [flightState, setFlightState] = useState('idle'); // 'idle' | 'sending' | 'sent'
  const [orderMode, setOrderMode] = useState(() => {
    if (tableQrCode) return 'Dine-In';
    return initialDraft.orderMode === 'Dine-In' ? 'Dine-In' : 'Counter Pickup';
  });
  const [customerName, setCustomerName] = useState(
    initialDraft.customerName || savedProfile.name || user?.name || ''
  );
  const [customerPhone, setCustomerPhone] = useState(
    initialDraft.customerPhone || savedProfile.phone || ''
  );
  const [editingContact, setEditingContact] = useState(
    () => !((savedProfile.name || user?.name) && /^\d{10}$/.test(savedProfile.phone || ''))
  );
  const [tableNumber, setTableNumber] = useState(
    tableQrCode
      ? tableQrCode === 'COUNTER'
        ? 'Counter'
        : `Table ${tableQrCode}`
      : initialDraft.tableNumber || ''
  );
  const [guestCount, setGuestCount] = useState(() => Math.max(1, Number(initialDraft.guestCount || 2)));
  const [diningPreference, setDiningPreference] = useState(
    () =>
      initialDraft.diningPreference ||
      (tableQrCode && tableQrCode !== 'COUNTER' ? 'Eat at Table' : 'Takeaway Parcel')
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
      if (tableQrCode === 'COUNTER') {
        setOrderMode('Counter Pickup');
        setTableNumber('Counter');
        setDiningPreference('Takeaway Parcel');
      } else {
        setOrderMode('Dine-In');
        setTableNumber(`Table ${tableQrCode}`);
        setDiningPreference('Eat at Table');
      }
    }
  }, [tableQrCode]);

  useEffect(() => {
    saveCheckoutDraft('tray', {
      step,
      orderMode,
      customerName,
      customerPhone,
      tableNumber,
      guestCount,
      diningPreference,
      orderNote,
    });
  }, [step, orderMode, customerName, customerPhone, tableNumber, guestCount, diningPreference, orderNote]);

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
  const hasScannedTableQr = Boolean(tableQrCode && tableSig && zoneInfo.tableSignatureValid !== false);
  const isLoyaltyOn = Boolean(storeSettings?.loyaltyEnabled ?? storeSettings?.loyalty_enabled);
  const minLoyaltyAmt = 200;
  const shortByLoyalty = Math.max(0, minLoyaltyAmt - subtotal);

  const stepList = ['tray', 'location', 'dining', 'details'];
  const stepIndex = stepList.indexOf(step);

  const stepHeading = useMemo(() => {
    if (readyWhatsAppOrder) return `Order Sent · #${String(readyWhatsAppOrder.order.id).slice(-4)}`;
    if (pendingUpiOrder) return `Complete Payment · #${String(pendingUpiOrder.id).slice(-4)}`;
    if (step === 'tray') return '1. Check Your Tray';
    if (step === 'location') return hasScannedTableQr ? '2. Table Confirmed' : '2. Confirm You’re Inside';
    if (step === 'dining') return '3. Eat Here or Take Away?';
    return '4. Confirm & Send to Counter';
  }, [step, hasScannedTableQr, readyWhatsAppOrder, pendingUpiOrder]);

  const handleDetectGps = async () => {
    setGpsBusy(true);
    setGpsMsg('Reading your device location (GPS + Wi-Fi)...');
    setFormError('');
    try {
      const coords = await requestCustomerLocation();
      setGps(coords);
      const km = computeClientZone({
        orderMode,
        viaTableQr: false,
        tableVerified: false,
        gps: coords,
        settings: storeSettings,
      })?.distanceKm;
      const srcLabel = coords.source === 'network' ? 'Wi-Fi location' : 'GPS';
      setGpsMsg(
        `Detected via ${srcLabel}: ${coords.lat}, ${coords.lng} (±${coords.accuracy}m) · ${km ?? '?'} km from Indian Bakery`
      );
    } catch (err) {
      setGpsMsg(err.message || 'Location unavailable. Please allow Location in your browser.');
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
      setFormError('Please select which table to serve your order to.');
      setStep('dining');
      return;
    }
    if (!zoneInfo.inShopAllowed) {
      setFormError('Please confirm your bakery location first.');
      setStep('location');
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

      saveSavedCustomerProfile({ name: cleanName, phone: digitsPhone });

      if (data.order.payment_method === 'UPI_UTR') {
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
        setFlightState('sending');
        setTimeout(() => {
          setFlightState('sent');
          setTimeout(() => {
            setFlightState('idle');
            onCelebrateOrder({ order: data.order, waUrl });
          }, 550);
        }, 450);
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
        setFlightState('sending');
        setTimeout(() => {
          setFlightState('sent');
          setTimeout(() => {
            setFlightState('idle');
            onCelebrateOrder({ order: data.order, waUrl });
          }, 550);
        }, 450);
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
      className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tray, Location Check and Order Checkout"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: '100%' }}
        animate={{ y: 0 }}
        exit={prefersReduced ? { opacity: 0 } : { y: '100%' }}
        transition={{ duration: 0.4, ease: EASE_OUT }}
        className="relative max-h-[94vh] w-full max-w-2xl overflow-x-hidden overflow-y-auto overscroll-contain rounded-t-[32px] bg-[var(--canvas)] p-4 text-[var(--ink)] shadow-2xl sm:rounded-[32px] sm:p-7"
      >
        {/* Top Row + Step Indicator */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {!pendingUpiOrder && !readyWhatsAppOrder && (
              <div className="flex items-center gap-1.5">
                {stepList.map((s, idx) => (
                  <span
                    key={s}
                    className={`h-1.5 rounded-full transition-all ${
                      idx <= stepIndex ? 'w-7 bg-[#17120F]' : 'w-3 bg-black/15'
                    }`}
                  />
                ))}
                <span className="ml-1 text-[10px] font-extrabold text-[var(--ink-muted)] uppercase">
                  Step {stepIndex + 1} of {stepList.length}
                </span>
              </div>
            )}
            <div className="mt-1.5 flex items-center gap-2">
              {step !== 'tray' && !pendingUpiOrder && !readyWhatsAppOrder && (
                <button
                  type="button"
                  onClick={() => {
                    setFormError('');
                    setStep(stepList[Math.max(0, stepIndex - 1)]);
                  }}
                  aria-label="Go back a step"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink)] hover:bg-black/10"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <h2 className="font-display text-2xl leading-tight uppercase sm:text-3xl">
                {stepHeading}
              </h2>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {step === 'tray' && !pendingUpiOrder && cart.length > 0 && (
              <button
                onClick={onClearCart}
                title="Clear tray"
                aria-label="Clear tray"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--ink-muted)] hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <motion.button
              whileTap={PRESS_TAP}
              onClick={onClose}
              aria-label="Close bundle tray"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--card)] soft-card-shadow"
            >
              <X className="h-5 w-5" />
            </motion.button>
          </div>
        </div>

        {/* Store Closed Alert */}
        {!isStoreOpen && !pendingUpiOrder && !readyWhatsAppOrder && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-amber-500/15 px-4 py-3 text-xs font-semibold text-amber-900">
            <div className="flex min-w-0 items-center gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                {storeStatus?.orderingPaused
                  ? storeStatus.statusText
                  : 'Counter is currently closed (10 AM – 12 AM). You can pre-order a Custom Cake anytime via Full Menu → Custom Cake Studio.'}
              </span>
            </div>
          </div>
        )}

        {/* Fallback Ready WhatsApp Screen */}
        {flightState !== 'idle' ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            className="mt-6 rounded-[28px] bg-[#17120F] p-8 text-center text-white shadow-2xl ring-2 ring-[#F2B400]"
          >
            <motion.div
              animate={
                flightState === 'sending'
                  ? { y: [0, -8, 0], scale: [1, 1.12, 1] }
                  : { scale: [0.7, 1.1, 1] }
              }
              transition={{
                duration: 0.5,
                repeat: flightState === 'sending' ? Infinity : 0,
              }}
              className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full shadow-lg ${
                flightState === 'sent'
                  ? 'bg-emerald-500 text-white'
                  : 'bg-[#F2B400] text-[#17120F]'
              }`}
            >
              {flightState === 'sent' ? (
                <CheckCircle2 className="h-9 w-9" />
              ) : (
                <ShoppingBag className="h-8 w-8" />
              )}
            </motion.div>
            <h3 className="font-display mt-4 text-3xl uppercase">
              {flightState === 'sent'
                ? 'Sent to Bakery Counter!'
                : 'Sending Order to Counter...'}
            </h3>
            <p className="mt-1.5 text-xs font-semibold text-white/75">
              {flightState === 'sent'
                ? 'Opening your Token Number & VIP Loyalty Card...'
                : 'Ringing counter alarm & locking your order token'}
            </p>
          </motion.div>
        ) : readyWhatsAppOrder ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-[22px] border border-emerald-600/35 bg-emerald-500/12 p-5 text-xs">
              <p className="flex items-center gap-2 text-sm font-extrabold text-emerald-900">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <span>Token #{String(readyWhatsAppOrder.order.id).slice(-4)} Created!</span>
              </p>
              <p className="mt-1.5 leading-relaxed text-[var(--ink-muted)]">
                Your order is saved on the server for ₹{readyWhatsAppOrder.order.subtotal}.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <a
                href={readyWhatsAppOrder.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-extrabold text-white shadow-lg"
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
                Order Token #{String(pendingUpiOrder.id).slice(-4)} · Total ₹{pendingUpiOrder.subtotal}
              </p>
              <p className="mt-1 text-[var(--ink-muted)]">
                Pay the exact server amount below via UPI, then submit your 12-digit UTR.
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
                className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-lg"
              >
                <MessageCircle className="h-4 w-4" />
                <span>{submitting ? 'Submitting UTR...' : 'Submit UTR & Notify Counter'}</span>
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
          <AnimatePresence mode="wait">
            {/* STEP 1: CLEAN TRAY REVIEW */}
            {step === 'tray' && (
              <motion.div
                key="step-tray"
                initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -20 }}
                transition={{ duration: 0.25, ease: EASE_OUT }}
                className="mt-5 space-y-4"
              >
                {cartItemsList.length === 0 ? (
                  <div className="rounded-[24px] border border-dashed border-black/20 bg-[var(--surface)] p-6 text-center">
                    <ShoppingBag className="mx-auto h-9 w-9 text-[var(--ink-muted)]" />
                    <p className="mt-2 text-sm font-extrabold">Your tray is empty</p>
                    <p className="mt-1 text-xs text-[var(--ink-muted)]">
                      Tap <strong>+ Add</strong> on any quick snack below or browse the menu.
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {cartItemsList.map((item) => (
                      <div
                        key={item.cartKey || item.id}
                        className="flex min-w-0 items-center justify-between gap-2.5 rounded-[20px] p-3 text-white shadow-md sm:p-3.5"
                        style={{
                          background: `radial-gradient(circle at 25% 25%, ${item.colourWorld.light}, ${item.colourWorld.dark})`,
                        }}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <img
                            src={item.sceneImage}
                            alt={item.name}
                            className="h-12 w-12 shrink-0 rounded-[12px] object-cover ring-2 ring-white/20"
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
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.cartKey, item.qty - 1)}
                            aria-label={`Decrease ${item.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-5 text-center text-xs font-bold tabular-nums">{item.qty}</span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.cartKey, item.qty + 1)}
                            aria-label={`Increase ${item.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#0E0C0E]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Loyalty ₹200+ Stamp Progress Hint */}
                {isLoyaltyOn && subtotal > 0 && (
                  <div
                    className={`flex items-center gap-2.5 rounded-[18px] px-4 py-3 text-xs font-bold ${
                      shortByLoyalty > 0
                        ? 'bg-[#FFF7DC] text-[#5E4200] ring-1 ring-[#F2B400]/50'
                        : 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200'
                    }`}
                  >
                    <Award className="h-4 w-4 shrink-0 text-[#A05D29]" />
                    <span>
                      {shortByLoyalty > 0
                        ? `Add ₹${shortByLoyalty} more to cross ₹200 and unlock a VIP Loyalty Stamp & Google Wallet Pass!`
                        : `Your ₹${subtotal} order qualifies for +1 VIP Loyalty Stamp & Google Wallet Pass!`}
                    </span>
                  </div>
                )}

                {/* Optional Suggestions */}
                {optionalAddOns.length > 0 && (
                  <div className="rounded-[20px] border border-dashed border-black/15 bg-[var(--surface)]/75 p-3.5">
                    <div className="mb-2.5 flex flex-wrap items-center justify-between gap-1">
                      <p className="text-[11px] font-extrabold tracking-wide text-[var(--ink)] uppercase">
                        Popular Pairings (+ Add)
                      </p>
                      <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
                        Optional — tap to include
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
                              className="h-10 w-10 shrink-0 rounded-[10px] object-cover"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <VegMark veg={item.veg} />
                                <div className="truncate text-xs font-extrabold">{item.name}</div>
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-[#665B54]">
                                ₹{item.unitPrice}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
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
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Subtotal Bar & Next Step */}
                <div className="rounded-[24px] bg-[#17120F] p-5 text-white shadow-xl">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold text-white/65 uppercase">
                        {totalItems} {totalItems === 1 ? 'Item' : 'Items'} Selected
                      </p>
                      <p className="text-xs text-[#F2B400]">Pay at Counter after confirmation</p>
                    </div>
                    <RollingNumber value={subtotal} className="font-display text-4xl text-white" />
                  </div>
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <motion.button
                      whileTap={PRESS_TAP}
                      type="button"
                      disabled={cart.length === 0 || !isStoreOpen}
                      onClick={() => setStep('location')}
                      className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-[#F2B400] px-6 text-sm font-extrabold text-[#17120F] shadow-lg disabled:opacity-40"
                    >
                      <span>{!isStoreOpen ? 'Shop Currently Closed' : 'Proceed to Order →'}</span>
                    </motion.button>
                    <button
                      type="button"
                      disabled={cart.length === 0}
                      onClick={handleCopyOrder}
                      className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-full bg-white/12 px-4 text-xs font-bold text-white disabled:opacity-40"
                    >
                      {copiedOrder ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                      <span>{copiedOrder ? 'Copied' : 'Copy List'}</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* STEP 2: DEDICATED SHOP LOCATION / TABLE QR CONFIRMATION POPUP */}
            {step === 'location' && (
              <motion.div
                key="step-location"
                initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -24 }}
                transition={{ duration: 0.28, ease: EASE_OUT }}
                className="mt-5 space-y-5"
              >
                {hasScannedTableQr ? (
                  <div className="rounded-[28px] border-2 border-emerald-500 bg-emerald-50 p-6 text-center text-[#17120F]">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg">
                      <QrCode className="h-7 w-7" />
                    </div>
                    <span className="mt-3 inline-block rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-extrabold text-white uppercase">
                      Table QR Verified
                    </span>
                    <h3 className="font-display mt-2 text-3xl uppercase">
                      {tableQrCode === 'COUNTER'
                        ? 'You Are at Counter Desk'
                        : `You Are at Table ${tableQrCode}`}
                    </h3>
                    <p className="mt-1.5 text-sm font-semibold text-[#4B423D]">
                      {tableQrCode === 'COUNTER'
                        ? 'Your order will be prepared fresh for counter pickup.'
                        : `Your order will be served directly to Table ${tableQrCode}!`}
                    </p>
                  </div>
                ) : (
                  <div
                    className={`rounded-[28px] border-2 p-6 text-center ${
                      zoneInfo.inShopAllowed
                        ? 'border-emerald-500 bg-emerald-50 text-[#17120F]'
                        : 'border-[#F2B400] bg-[#17120F] text-white shadow-xl'
                    }`}
                  >
                    <div
                      className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${
                        zoneInfo.inShopAllowed
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#F2B400] text-[#17120F]'
                      }`}
                    >
                      <MapPin className="h-7 w-7" />
                    </div>
                    <h3 className="font-display mt-3 text-2xl uppercase sm:text-3xl">
                      {zoneInfo.inShopAllowed
                        ? 'Verified Inside Indian Bakery ✓'
                        : 'Are You Inside Indian Bakery?'}
                    </h3>
                    <p
                      className={`mx-auto mt-2 max-w-md text-xs leading-relaxed sm:text-sm ${
                        zoneInfo.inShopAllowed ? 'text-[#4B423D]' : 'text-white/80'
                      }`}
                    >
                      {zoneInfo.inShopAllowed
                        ? zoneInfo.label
                        : 'We serve only dine-in tables and guests at the Padmavathi Colony counter. Tap once below to verify your shop GPS.'}
                    </p>

                    <button
                      type="button"
                      disabled={gpsBusy}
                      onClick={handleDetectGps}
                      className={`mt-5 inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full px-6 text-sm font-extrabold shadow-lg sm:w-auto ${
                        zoneInfo.inShopAllowed
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#F2B400] text-[#17120F]'
                      }`}
                    >
                      <Navigation className="h-4 w-4" />
                      <span>
                        {gpsBusy
                          ? 'Checking Shop GPS...'
                          : zoneInfo.inShopAllowed
                            ? 'Shop GPS Verified ✓'
                            : 'Yes, Confirm My Bakery GPS →'}
                      </span>
                    </button>

                    {gpsMsg && (
                      <p
                        className={`mt-3 text-xs font-bold ${
                          zoneInfo.inShopAllowed ? 'text-emerald-700' : 'text-amber-300'
                        }`}
                      >
                        {gpsMsg}
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={!zoneInfo.inShopAllowed}
                  onClick={() => setStep('dining')}
                  className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#17120F] px-6 text-sm font-extrabold text-[#F2B400] shadow-lg disabled:opacity-35"
                >
                  <span>Continue to Choose Table or Takeaway</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </motion.div>
            )}

            {/* STEP 3: BIG CLEAR EAT HERE VS TAKE AWAY + TABLE PICKER */}
            {step === 'dining' && (
              <motion.div
                key="step-dining"
                initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -24 }}
                transition={{ duration: 0.28, ease: EASE_OUT }}
                className="mt-5 space-y-4"
              >
                {hasScannedTableQr && tableQrCode !== 'COUNTER' && (
                  <div className="flex items-center gap-2.5 rounded-[18px] border border-emerald-500 bg-emerald-50 px-4 py-3 text-xs font-extrabold text-emerald-900">
                    <QrCode className="h-4 w-4 shrink-0 text-emerald-700" />
                    <span>
                      You scanned Table {tableQrCode} — your order will be served directly to Table {tableQrCode}!
                    </span>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setOrderMode('Dine-In');
                      setDiningPreference('Eat at Table');
                      setFormError('');
                    }}
                    className={`flex flex-col items-start gap-2 rounded-[24px] border-2 p-5 text-left transition ${
                      orderMode === 'Dine-In'
                        ? 'border-[#17120F] bg-[#17120F] text-white shadow-xl'
                        : 'border-black/10 bg-white text-[#17120F] hover:border-black/30'
                    }`}
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F2B400] text-[#17120F]">
                      <UtensilsCrossed className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="font-display text-xl uppercase">Eat at a Table</p>
                      <p
                        className={`mt-0.5 text-xs ${
                          orderMode === 'Dine-In' ? 'text-white/75' : 'text-[#665B54]'
                        }`}
                      >
                        Choose your Table # and we bring it right to you.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOrderMode('Counter Pickup');
                      setDiningPreference('Takeaway Parcel');
                      setFormError('');
                    }}
                    className={`flex flex-col items-start gap-2 rounded-[24px] border-2 p-5 text-left transition ${
                      orderMode === 'Counter Pickup'
                        ? 'border-[#17120F] bg-[#17120F] text-white shadow-xl'
                        : 'border-black/10 bg-white text-[#17120F] hover:border-black/30'
                    }`}
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-600 text-white">
                      <ShoppingBag className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="font-display text-xl uppercase">Take Away / Counter</p>
                      <p
                        className={`mt-0.5 text-xs ${
                          orderMode === 'Counter Pickup' ? 'text-white/75' : 'text-[#665B54]'
                        }`}
                      >
                        Packed neatly to pick up directly at the Counter.
                      </p>
                    </div>
                  </button>
                </div>

                {/* Big Table Number Selector & Guests Count When Dine-In Selected */}
                {orderMode === 'Dine-In' && (
                  <div className="space-y-4 rounded-[24px] bg-white p-5 soft-card-shadow">
                    <div>
                      <p className="text-xs font-extrabold tracking-wider text-[#A05D29] uppercase">
                        Select &amp; Confirm Your Table Number *
                      </p>
                      {hasScannedTableQr && tableQrCode !== 'COUNTER' ? (
                        <div className="mt-2 rounded-[16px] bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white">
                          Confirmed: Table {tableQrCode} (Locked via Table QR)
                        </div>
                      ) : (
                        <>
                          <div className="mt-2.5 grid grid-cols-4 gap-2">
                            {TABLE_QUICK_PICKS.map((tbl) => (
                              <button
                                key={tbl}
                                type="button"
                                onClick={() => setTableNumber(tbl)}
                                className={`min-h-[46px] rounded-[14px] text-xs font-extrabold transition ${
                                  tableNumber === tbl
                                    ? 'bg-[#17120F] text-[#F2B400] shadow-md'
                                    : 'bg-[#F6F2EB] text-[#17120F] hover:bg-[#EBE4D8]'
                                }`}
                              >
                                {tbl}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            maxLength={20}
                            value={tableNumber}
                            onChange={(e) => setTableNumber(e.target.value)}
                            placeholder="Or type another Table / Seat (e.g. Balcony 2)"
                            className="mt-2.5 min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-bold text-[#17120F]"
                          />
                        </>
                      )}
                    </div>

                    <div>
                      <p className="flex items-center gap-1.5 text-xs font-extrabold tracking-wider text-[#17120F] uppercase">
                        <Users className="h-3.5 w-3.5 text-[#A05D29]" />
                        <span>How Many People at Your Table?</span>
                      </p>
                      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {GUEST_QUICK_PICKS.map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setGuestCount(n)}
                            className={`min-h-[42px] rounded-[12px] text-xs font-extrabold transition ${
                              guestCount === n
                                ? 'bg-[#17120F] text-[#F2B400] shadow'
                                : 'bg-[#F6F2EB] text-[#17120F]'
                            }`}
                          >
                            {n === 6 ? '6+' : n}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {formError && (
                  <p className="rounded-[14px] bg-red-500/12 px-3.5 py-2.5 text-xs font-bold text-red-700" role="alert">
                    {formError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (orderMode === 'Dine-In' && !tableNumber.trim()) {
                      setFormError('Please select a Table Number above before continuing.');
                      return;
                    }
                    setFormError('');
                    setStep('details');
                  }}
                  className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-[#17120F] px-6 text-sm font-extrabold text-[#F2B400] shadow-lg"
                >
                  <span>
                    {orderMode === 'Dine-In' && tableNumber
                      ? `Confirm ${tableNumber} & Continue →`
                      : 'Confirm Counter Pickup & Continue →'}
                  </span>
                </button>
              </motion.div>
            )}

            {/* STEP 4: NAME, MOBILE & PLACE ORDER */}
            {step === 'details' && (
              <motion.div
                key="step-details"
                initial={prefersReduced ? { opacity: 1 } : { opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, x: -24 }}
                transition={{ duration: 0.28, ease: EASE_OUT }}
                className="mt-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] bg-emerald-50 px-4 py-3 text-xs font-extrabold text-emerald-950 ring-1 ring-emerald-200">
                  <span>
                    {orderMode === 'Dine-In'
                      ? `🍽️ Serving to ${tableNumber} (${guestCount} ${guestCount === 1 ? 'person' : 'people'})`
                      : '🛍️ Counter Pickup (Takeaway Parcel)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStep('dining')}
                    className="text-emerald-800 underline"
                  >
                    Change
                  </button>
                </div>

                <div className="space-y-3 rounded-[22px] bg-[var(--card)] p-4 soft-card-shadow">
                  {!editingContact &&
                  customerName.trim().length >= 2 &&
                  /^\d{10}$/.test(customerPhone.replace(/\D/g, '').slice(-10)) ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[var(--surface)] px-4 py-3">
                      <div>
                        <p className="text-[10px] font-extrabold tracking-wider text-emerald-700 uppercase">
                          Saved Guest Details ✓
                        </p>
                        <p className="text-sm font-extrabold text-[var(--ink)]">
                          {customerName} · {customerPhone.replace(/\D/g, '').slice(-10)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingContact(true)}
                        className="rounded-full bg-white px-3 py-1.5 text-xs font-extrabold text-[#17120F] shadow-sm ring-1 ring-black/10"
                      >
                        Edit
                      </button>
                    </div>
                  ) : (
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
                          className="min-h-[46px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)]"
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
                          className="min-h-[46px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)]"
                        />
                      </div>
                    </div>
                  )}
                  <div>
                    <label htmlFor="order-note" className="mb-1 block text-[11px] font-bold">
                      Special Request (Optional — Eggless, Less Spicy, Extra Plates)
                    </label>
                    <input
                      id="order-note"
                      type="text"
                      maxLength={160}
                      value={orderNote}
                      onChange={(e) => setOrderNote(e.target.value)}
                      placeholder="e.g. 100% eggless, less spicy"
                      className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--ink)]"
                    />
                  </div>
                </div>

                {formError && (
                  <p className="rounded-[14px] bg-red-500/12 px-3.5 py-2.5 text-xs font-bold text-red-700" role="alert">
                    {formError}
                  </p>
                )}

                <div className="rounded-[24px] bg-[#17120F] p-5 text-white shadow-xl">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-semibold text-white/65 uppercase">
                        Total ({totalItems} items · Pay at Counter)
                      </p>
                      <div
                        className={`mt-1.5 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
                          user ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-[#F2B400]'
                        }`}
                      >
                        {user ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Signed in: {user.name}</span>
                          </>
                        ) : (
                          <>
                            <Lock className="h-3.5 w-3.5" />
                            <span>Google Sign-In needed on tap</span>
                          </>
                        )}
                      </div>
                    </div>
                    <RollingNumber value={subtotal} className="font-display text-4xl text-white" />
                  </div>

                  <motion.button
                    whileTap={PRESS_TAP}
                    disabled={cart.length === 0 || !isStoreOpen || submitting}
                    onClick={handleSubmitOrder}
                    className="mt-4 flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 text-sm font-extrabold text-white shadow-lg transition hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>
                      {submitting
                        ? 'Sending Order to Counter...'
                        : !user
                          ? 'Sign in with Google & Place Order'
                          : `Place Order Now · ₹${subtotal}`}
                    </span>
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </motion.div>
    </motion.div>
  );
}
