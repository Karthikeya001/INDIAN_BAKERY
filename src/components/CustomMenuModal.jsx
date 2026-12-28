import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  Cake,
  Check,
  CheckCircle2,
  ListFilter,
  MapPin,
  MessageCircle,
  Navigation,
  PackageCheck,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { FULL_MENU_DIRECTORY, STORE_INFO } from '../data/bakeryData';
import {
  clearCheckoutDraft,
  clearPendingOrderAttempt,
  loadCheckoutDraft,
  loadPendingOrderAttempt,
  saveCheckoutDraft,
  savePendingOrderAttempt,
} from '../utils/checkoutStorage';
import { computeClientZone, requestCustomerLocation } from '../utils/location';
import { EASE_OUT, PRESS_TAP, SPRING_POP } from '../utils/motion';
import { buildWhatsAppOrderMessage, getIstTodayDateString } from '../utils/orderMessages';
import { resolveStoreMeta } from '../utils/storeDisplay';
import RollingNumber from './RollingNumber';
import UpiQrCard from './UpiQrCard';
import VegMark from './VegMark';

const OCCASIONS = ['Birthday', 'Anniversary', 'Engagement', 'Kids Theme', 'Surprise Gift'];
const WEIGHTS = [
  { id: 'half', label: '½ Kg', serves: '4–6 guests', est: 450 },
  { id: 'one', label: '1 Kg', serves: '8–12 guests', est: 700 },
  { id: 'onehalf', label: '1.5 Kg', serves: '14–18 guests', est: 1050 },
  { id: 'two', label: '2 Kg+ Tier', serves: '20+ guests', est: 1450 },
];
const DIETARY_STYLES = ['100% Eggless', 'Classic', 'Sugar-Free'];
const POPULAR_FLAVOURS = [
  'Chocolate Pista Kunafa',
  'Gulab Jamun',
  'Kaju Katli',
  'Ferrero Rocher',
  'Red Velvet',
  'Exotic Fresh Fruit',
];

export default function CustomMenuModal({
  cart = [],
  user,
  menuOverrides = {},
  customMenuItems = [],
  storeSettings,
  tableQrCode = '',
  tableSig = '',
  onAddToCart,
  onRequireSignIn,
  onOrderCreated,
  onCelebrateOrder,
  onOpenTray,
  onClose,
}) {
  const prefersReduced = useReducedMotion();
  const initialCakeDraft = useMemo(() => loadCheckoutDraft('custom_cake') || {}, []);
  const initialPendingCake = useMemo(() => loadPendingOrderAttempt('custom_cake'), []);

  const [activeTab, setActiveTab] = useState(initialPendingCake?.order ? 'custom' : 'menu'); // 'menu' | 'custom'
  const [selectedGroup, setSelectedGroup] = useState('All');
  const [dietFilter, setDietFilter] = useState('all'); // 'all' | 'veg' | 'nonveg'
  const [query, setQuery] = useState('');
  const [justAddedId, setJustAddedId] = useState(null);

  // Custom Cake Studio state (persisted across reloads / UPI app switches)
  const [occasion, setOccasion] = useState(initialCakeDraft.occasion || 'Birthday');
  const [weightIdx, setWeightIdx] = useState(
    Number.isInteger(initialCakeDraft.weightIdx) ? initialCakeDraft.weightIdx : 1
  );
  const [dietary, setDietary] = useState(initialCakeDraft.dietary || '100% Eggless');
  const [cakeFlavor, setCakeFlavor] = useState(
    initialCakeDraft.cakeFlavor || 'Chocolate Pista Kunafa'
  );
  const [customMsg, setCustomMsg] = useState(initialCakeDraft.customMsg || '');
  const [pickupDate, setPickupDate] = useState(
    () => initialCakeDraft.pickupDate || getIstTodayDateString()
  );
  const [pickupSlot, setPickupSlot] = useState(
    initialCakeDraft.pickupSlot || 'Evening (5 PM – 8 PM)'
  );
  const [customerPhone, setCustomerPhone] = useState(initialCakeDraft.customerPhone || '');
  const [pendingCakeOrder, setPendingCakeOrder] = useState(() => initialPendingCake?.order || null);
  const [serverPaymentQr, setServerPaymentQr] = useState(
    () => initialPendingCake?.paymentQr || null
  );
  const [upiUtr, setUpiUtr] = useState(() => initialPendingCake?.upiUtr || '');
  const [readyCakeWhatsApp, setReadyCakeWhatsApp] = useState(null);
  const [cakeIdempotencyKey, setCakeIdempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `cake-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  );
  const [cakeError, setCakeError] = useState('');
  const [cakeSubmitting, setCakeSubmitting] = useState(false);
  const [gps, setGps] = useState(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  // Bulk Party / College Snack Box Estimator
  const [bulkEventName, setBulkEventName] = useState('');
  const [bulkDate, setBulkDate] = useState(() => getIstTodayDateString());
  const [bulkBoxType, setBulkBoxType] = useState('veg-puff-combo');
  const [bulkGuests, setBulkGuests] = useState(30);
  const [bulkEggless, setBulkEggless] = useState(true);

  const cakeZoneInfo = useMemo(
    () =>
      computeClientZone({
        orderMode: 'Custom Cake',
        viaTableQr: Boolean(tableQrCode),
        tableVerified: Boolean(tableQrCode && tableSig),
        gps,
        settings: storeSettings,
      }),
    [tableQrCode, tableSig, gps, storeSettings]
  );

  useEffect(() => {
    saveCheckoutDraft('custom_cake', {
      occasion,
      weightIdx,
      dietary,
      cakeFlavor,
      customMsg,
      pickupDate,
      pickupSlot,
      customerPhone,
    });
  }, [occasion, weightIdx, dietary, cakeFlavor, customMsg, pickupDate, pickupSlot, customerPhone]);

  useEffect(() => {
    if (pendingCakeOrder) {
      savePendingOrderAttempt('custom_cake', {
        order: pendingCakeOrder,
        paymentQr: serverPaymentQr,
        upiUtr,
      });
    } else {
      clearPendingOrderAttempt('custom_cake');
    }
  }, [pendingCakeOrder, serverPaymentQr, upiUtr]);

  const selectedWeight = WEIGHTS[weightIdx] || WEIGHTS[1];
  const advancePct = Number(storeSettings?.customCakeAdvancePct ?? 50);
  const advanceDue = Math.max(200, Math.round((selectedWeight.est * advancePct) / 100));

  const allGroups = useMemo(() => {
    if (!customMenuItems || customMenuItems.length === 0) return FULL_MENU_DIRECTORY;
    const customGroup = {
      group: 'Fresh Counter Specials',
      thumb: customMenuItems[0]?.imageUrl || '/assets/scenes/fudge-chocolate-brownie.webp',
      items: customMenuItems.map((c) => ({
        id: c.id,
        name: c.name,
        price: c.price,
        veg: Boolean(c.veg),
        note: c.description || c.badge || 'Added fresh at counter',
        thumb: c.imageUrl || '',
      })),
    };
    return [customGroup, ...FULL_MENU_DIRECTORY];
  }, [customMenuItems]);

  const groupNames = useMemo(() => ['All', ...allGroups.map((g) => g.group)], [allGroups]);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allGroups
      .filter((g) => selectedGroup === 'All' || g.group === selectedGroup)
      .map((group) => ({
        ...group,
        items: group.items
          .filter((item) => {
            const ov = menuOverrides[item.id];
            return !(ov?.isHidden || ov?.isDeleted);
          })
          .map((item) => {
            const ov = menuOverrides[item.id];
            return ov
              ? {
                  ...item,
                  name: ov.name || item.name,
                  veg: ov.veg !== undefined ? Boolean(ov.veg) : item.veg,
                  note: ov.description || item.note,
                  price: ov.price ?? item.price,
                  inStock: ov.inStock ?? true,
                }
              : { ...item, inStock: true };
          })
          .filter((item) => {
            const dietOk =
              dietFilter === 'all' || (dietFilter === 'veg' ? item.veg : !item.veg);
            const searchOk =
              !q ||
              item.name.toLowerCase().includes(q) ||
              item.note.toLowerCase().includes(q) ||
              group.group.toLowerCase().includes(q);
            return dietOk && searchOk;
          }),
      }))
      .filter((g) => g.items.length > 0);
  }, [allGroups, selectedGroup, dietFilter, query, menuOverrides]);

  const totalVisibleItems = filteredGroups.reduce((sum, g) => sum + g.items.length, 0);
  const trayCount = cart.reduce((sum, c) => sum + c.qty, 0);
  const trayTotal = cart.reduce((sum, c) => sum + c.unitPrice * c.qty, 0);

  const getQtyInTray = (itemId) => {
    return cart
      .filter((c) => c.id === itemId)
      .reduce((sum, c) => sum + c.qty, 0);
  };

  const handleTapAdd = (item, group) => {
    if (!onAddToCart || !item.inStock) return;
    onAddToCart({
      id: item.id,
      name: item.name,
      veg: item.veg,
      unitPrice: item.price,
      price: item.price,
      selectedSize: 'Counter Standard',
      selectedVariant: item.veg ? 'Eggless' : 'Classic',
      personalNote: item.note,
      sceneImage: item.thumb || group.thumb,
      colourWorld: { light: '#2A2D32', dark: '#141619' },
      sizes: [{ id: 'std', label: 'Counter Standard', detail: `₹${item.price}`, delta: 0 }],
      variants: item.veg ? ['Eggless', 'Classic'] : ['Classic'],
    });
    setJustAddedId(item.id);
    setTimeout(() => {
      setJustAddedId((curr) => (curr === item.id ? null : curr));
    }, 900);
  };

  const handleCreateCustomCakeOrder = async () => {
    const cleanPhone = customerPhone.replace(/\D/g, '').replace(/^91(\d{10})$/, '$1');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setCakeError('Please enter your 10-digit mobile number for pickup/design confirmation.');
      return;
    }
    if (!pickupDate || !pickupSlot) {
      setCakeError('Please select a pickup date & time slot.');
      return;
    }
    if (pickupDate < getIstTodayDateString()) {
      setCakeError('Custom Cake pickup date cannot be in the past.');
      return;
    }
    if (!cakeZoneInfo.inShopAllowed) {
      setCakeError('Please scan a Table/Counter QR inside the bakery or tap "Verify Shop GPS" first to submit a Custom Cake booking.');
      return;
    }
    if (!user) {
      setCakeError('');
      if (onRequireSignIn) onRequireSignIn();
      return;
    }

    setCakeError('');
    setCakeSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': cakeIdempotencyKey,
        },
        credentials: 'include',
        body: JSON.stringify({
          idempotencyKey: cakeIdempotencyKey,
          orderMode: 'Custom Cake',
          customerName: user.name,
          customerPhone: cleanPhone,
          tableNumber: tableQrCode ? `Table ${tableQrCode}` : '',
          viaTableQr: Boolean(tableQrCode),
          tableSig: tableQrCode ? tableSig : '',
          gpsLat: gps?.lat ?? null,
          gpsLng: gps?.lng ?? null,
          pickupDate,
          pickupSlot,
          paymentMethod: 'UPI_UTR',
          notes: `Custom ${occasion} cake · ${cakeFlavor}`,
          customCake: {
            occasion,
            weightId: selectedWeight.id,
            dietary,
            flavour: cakeFlavor,
            message: customMsg.trim(),
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        setCakeError(data.error || 'Could not create custom cake order.');
        return;
      }
      setPendingCakeOrder(data.order);
      setServerPaymentQr(data.paymentQr || null);
    } catch {
      setCakeError('Network error saving custom cake pre-order.');
    } finally {
      setCakeSubmitting(false);
    }
  };

  const handleSubmitCakeUtr = async () => {
    if (!pendingCakeOrder || cakeSubmitting) return;
    const cleanUtr = upiUtr.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]{10,22}$/.test(cleanUtr)) {
      setCakeError(`Please pay the ₹${pendingCakeOrder.advance_due} UPI advance and enter your UTR number.`);
      return;
    }

    setCakeError('');
    setCakeSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'submit_utr',
          orderId: pendingCakeOrder.id,
          upiUtr: cleanUtr,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        setCakeError(data.error || 'Could not submit UTR.');
        return;
      }
      if (onOrderCreated) onOrderCreated(data.order);

      const waText = `${buildWhatsAppOrderMessage({
        order: data.order,
        customerName: user.name,
        customerPhone: data.order.customer_phone,
      })}\n\n_(Sending cake design / reference photo right here!)_`;
      const meta = resolveStoreMeta(storeSettings);
      const waUrl = `https://wa.me/${meta.whatsappNumber}?text=${encodeURIComponent(waText)}`;
      clearPendingOrderAttempt('custom_cake');
      clearCheckoutDraft('custom_cake');
      setPendingCakeOrder(null);
      setServerPaymentQr(null);
      setCakeIdempotencyKey(
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `cake-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
      );
      if (onCelebrateOrder) {
        onCelebrateOrder({ order: data.order, waUrl });
        return;
      }
      setReadyCakeWhatsApp({ order: data.order, waUrl });
    } catch {
      setCakeError('Network error submitting custom cake UTR.');
    } finally {
      setCakeSubmitting(false);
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
      aria-label="Full Counter Menu and Custom Cake Studio"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: 40, scale: 0.98, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        exit={prefersReduced ? { opacity: 0 } : { y: 30, opacity: 0 }}
        transition={{ duration: 0.4, ease: EASE_OUT }}
        className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-t-[32px] bg-[var(--canvas)] text-[var(--ink)] shadow-2xl sm:rounded-[32px]"
      >
        {/* Modal Header + Segmented View Switcher */}
        <div className="border-b border-black/8 bg-[var(--canvas)] px-5 pt-5 pb-4 sm:px-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 py-1 text-[11px] font-bold tracking-wider text-[var(--accent)] uppercase">
                <Sparkles className="h-3.5 w-3.5" />
                <span>305+ Counter Varieties · Direct Store Prices</span>
              </span>
              <h2 className="font-display mt-2 text-2xl uppercase sm:text-3xl">
                Full Counter Menu & Custom Cakes
              </h2>
            </div>
            <motion.button
              whileTap={PRESS_TAP}
              onClick={onClose}
              aria-label="Close full menu"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--card)] soft-card-shadow"
            >
              <X className="h-5 w-5" />
            </motion.button>
          </div>

          {/* Interactive Tab Bar */}
          <div className="mt-4 flex flex-wrap gap-1.5 rounded-[22px] bg-[var(--surface)] p-1.5 sm:rounded-full">
            {[
              { id: 'menu', label: 'Counter Menu', icon: ListFilter },
              { id: 'custom', label: 'Custom Cakes', icon: Cake },
              { id: 'bulk', label: 'College / Bulk Boxes', icon: PackageCheck },
            ].map((tab) => {
              const active = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className="relative flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-full px-3 text-xs font-bold transition"
                >
                  {active && (
                    <motion.span
                      layoutId="full-menu-tab-pill"
                      transition={{ duration: 0.28, ease: EASE_OUT }}
                      className="absolute inset-0 rounded-full bg-[#0E0C0E] shadow"
                    />
                  )}
                  <Icon className={`relative z-10 h-4 w-4 ${active ? 'text-[#F2B400]' : ''}`} />
                  <span className={`relative z-10 ${active ? 'text-white' : 'text-[var(--ink)]'}`}>
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
          <AnimatePresence mode="wait">
            {activeTab === 'menu' ? (
              <motion.div
                key="tab-menu"
                initial={prefersReduced ? {} : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? {} : { opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: EASE_OUT }}
                className="space-y-4"
              >
                {/* Search + Veg/Non-Veg Pills */}
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search Gulab Jamun cake, Kunafa jar, momos, ₹20 pastry..."
                      className="min-h-[46px] w-full rounded-full bg-[var(--card)] pr-4 pl-10 text-sm font-medium text-[var(--ink)] soft-card-shadow placeholder:text-[var(--ink-muted)] focus:outline-2 focus:outline-[var(--accent)]"
                    />
                  </div>

                  <div className="flex items-center gap-1 self-start rounded-full bg-[var(--surface)] p-1">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'veg', label: 'Veg', dot: 'bg-emerald-600' },
                      { id: 'nonveg', label: 'Non-Veg', dot: 'bg-red-600' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setDietFilter(f.id)}
                        className={`flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition ${
                          dietFilter === f.id ? 'bg-[#0E0C0E] text-white' : 'text-[var(--ink)]'
                        }`}
                      >
                        {f.dot && <span className={`h-2 w-2 rounded-full ${f.dot}`} />}
                        <span>{f.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Category Filter Chips */}
                <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
                  {groupNames.map((gName) => {
                    const active = selectedGroup === gName;
                    return (
                      <motion.button
                        key={gName}
                        whileTap={PRESS_TAP}
                        onClick={() => setSelectedGroup(gName)}
                        className={`min-h-[40px] shrink-0 rounded-full px-4 text-xs font-bold transition ${
                          active
                            ? 'bg-[#0E0C0E] text-white shadow-md'
                            : 'bg-[var(--card)] text-[var(--ink)] soft-card-shadow'
                        }`}
                      >
                        {gName}
                      </motion.button>
                    );
                  })}
                </div>

                {/* Count Info */}
                <p className="text-xs font-semibold text-[var(--ink-muted)]">
                  Showing <span className="font-bold text-[var(--ink)]">{totalVisibleItems}</span>{' '}
                  counter items — tap <span className="font-bold text-[var(--ink)]">+ Add</span> on
                  any dish to build your WhatsApp order.
                </p>

                {/* Interactive Category Sections */}
                {filteredGroups.length === 0 ? (
                  <div className="rounded-[24px] bg-[var(--card)] p-8 text-center soft-card-shadow">
                    <p className="font-display text-xl uppercase">No matching counter items</p>
                    <button
                      onClick={() => {
                        setSelectedGroup('All');
                        setDietFilter('all');
                        setQuery('');
                      }}
                      className="mt-3 min-h-[42px] rounded-full bg-[#0E0C0E] px-5 text-xs font-bold text-white"
                    >
                      Show All Items
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5 pb-4">
                    {filteredGroups.map((group) => (
                      <div key={group.group} className="space-y-2.5">
                        <div className="flex items-center gap-3">
                          <img
                            src={group.thumb}
                            alt=""
                            className="h-9 w-9 rounded-full object-cover ring-2 ring-[var(--accent)]/40"
                          />
                          <div>
                            <h3 className="font-display text-lg uppercase text-[var(--ink)]">
                              {group.group}
                            </h3>
                            <p className="text-[11px] font-semibold text-[var(--ink-muted)]">
                              {group.items.length} options
                            </p>
                          </div>
                        </div>

                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {group.items.map((item, idx) => {
                            const qty = getQtyInTray(item.id);
                            const flashing = justAddedId === item.id;
                            return (
                              <motion.div
                                key={item.id}
                                initial={prefersReduced ? {} : { opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{
                                  duration: 0.28,
                                  delay: Math.min(idx * 0.025, 0.2),
                                  ease: EASE_OUT,
                                }}
                                className="flex items-center justify-between gap-3 rounded-[18px] bg-[var(--card)] p-3.5 soft-card-shadow transition hover:-translate-y-0.5"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <VegMark veg={item.veg} />
                                    <span className="truncate text-sm font-bold text-[var(--ink)]">
                                      {item.name}
                                    </span>
                                  </div>
                                  <p className="mt-1 truncate text-[11px] text-[var(--ink-muted)]">
                                    {item.note}
                                  </p>
                                </div>

                                <div className="flex shrink-0 items-center gap-2.5">
                                  <span className="font-display text-lg text-[var(--ink)]">
                                    ₹{item.price}
                                  </span>
                                  <motion.button
                                    whileTap={PRESS_TAP}
                                    disabled={!item.inStock}
                                    onClick={() => handleTapAdd(item, group)}
                                    className={`flex min-h-[38px] items-center gap-1 rounded-full px-3.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                                      !item.inStock
                                        ? 'bg-neutral-400 text-white'
                                        : flashing || qty > 0
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-[#0E0C0E] text-white hover:opacity-90'
                                    }`}
                                  >
                                    {!item.inStock ? (
                                      <span>Sold Out</span>
                                    ) : flashing ? (
                                      <>
                                        <Check className="h-3.5 w-3.5" />
                                        <span>Added</span>
                                      </>
                                    ) : qty > 0 ? (
                                      <>
                                        <Plus className="h-3.5 w-3.5" />
                                        <span>{qty}</span>
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="h-3.5 w-3.5" />
                                        <span>Add</span>
                                      </>
                                    )}
                                  </motion.button>
                                </div>
                              </motion.div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            ) : activeTab === 'custom' ? (
              <motion.div
                key="tab-custom"
                initial={prefersReduced ? {} : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? {} : { opacity: 0, y: -10 }}
                transition={{ duration: 0.28, ease: EASE_OUT }}
                className="space-y-5 pb-4"
              >
                {/* Live Preview Banner */}
                <div className="relative overflow-hidden rounded-[24px] bg-[var(--luxury-card)] p-5 text-white shadow-xl">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <span className="rounded-full bg-[#F2B400] px-3 py-1 text-[10px] font-extrabold text-[#17120F] uppercase">
                        Live Custom Cake Blueprint
                      </span>
                      <h3 className="font-serif-editorial mt-2 text-2xl font-bold sm:text-3xl">
                        {selectedWeight.label} {cakeFlavor}
                      </h3>
                      <p className="mt-1 text-xs text-white/75">
                        {occasion} · {dietary} · {selectedWeight.serves}
                      </p>
                      {customMsg.trim() && (
                        <p className="font-hand mt-2 inline-block rounded-full bg-white/12 px-4 py-1 text-xl text-amber-200">
                          “{customMsg.trim()}”
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] font-semibold text-white/60 uppercase">
                        Starts around
                      </p>
                      <RollingNumber
                        value={selectedWeight.est}
                        className="font-display text-4xl text-[#F2B400]"
                      />
                    </div>
                  </div>
                </div>

                {/* Occasion Pills */}
                <div>
                  <p className="mb-2 text-xs font-bold tracking-wider text-[var(--ink-muted)] uppercase">
                    1. Occasion
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {OCCASIONS.map((occ) => (
                      <motion.button
                        key={occ}
                        whileTap={PRESS_TAP}
                        onClick={() => setOccasion(occ)}
                        className={`min-h-[42px] rounded-full px-4 text-xs font-bold transition ${
                          occasion === occ
                            ? 'bg-[#0E0C0E] text-white shadow'
                            : 'bg-[var(--card)] text-[var(--ink)] soft-card-shadow'
                        }`}
                      >
                        {occ}
                      </motion.button>
                    ))}
                  </div>
                </div>

                {/* Weight Selector Cards */}
                <div>
                  <p className="mb-2 text-xs font-bold tracking-wider text-[var(--ink-muted)] uppercase">
                    2. Cake Weight
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {WEIGHTS.map((w, idx) => {
                      const active = weightIdx === idx;
                      return (
                        <motion.button
                          key={w.id}
                          whileTap={PRESS_TAP}
                          onClick={() => setWeightIdx(idx)}
                          className={`rounded-[20px] p-3.5 text-left transition ${
                            active
                              ? 'bg-[#0E0C0E] text-white shadow-lg'
                              : 'bg-[var(--card)] text-[var(--ink)] soft-card-shadow'
                          }`}
                        >
                          <div className="text-sm font-bold">{w.label}</div>
                          <div
                            className={`text-[11px] ${
                              active ? 'text-white/70' : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            {w.serves}
                          </div>
                          <div className="font-display mt-2 text-lg text-[#F2B400]">
                            ~₹{w.est}
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>

                {/* Popular Flavour Chips + Custom Input */}
                <div>
                  <p className="mb-2 text-xs font-bold tracking-wider text-[var(--ink-muted)] uppercase">
                    3. Flavour & Style
                  </p>
                  <div className="mb-3 flex flex-wrap gap-2">
                    {POPULAR_FLAVOURS.map((flav) => (
                      <button
                        key={flav}
                        onClick={() => setCakeFlavor(flav)}
                        className={`min-h-[38px] rounded-full px-3.5 text-xs font-bold transition ${
                          cakeFlavor === flav
                            ? 'bg-[#0E0C0E] text-white'
                            : 'bg-[var(--surface)] text-[var(--ink)]'
                        }`}
                      >
                        {flav}
                      </button>
                    ))}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={cakeFlavor}
                      onChange={(e) => setCakeFlavor(e.target.value)}
                      placeholder="Type custom flavour..."
                      className="min-h-[46px] rounded-[16px] bg-[var(--card)] px-4 text-sm font-semibold text-[var(--ink)] soft-card-shadow focus:outline-2 focus:outline-[var(--accent)]"
                    />
                    <input
                      type="text"
                      maxLength={100}
                      value={customMsg}
                      onChange={(e) => setCustomMsg(e.target.value)}
                      placeholder="Name / Message on cake..."
                      className="font-hand min-h-[46px] rounded-[16px] bg-[var(--card)] px-4 text-xl text-[var(--ink)] soft-card-shadow placeholder:font-sans placeholder:text-xs placeholder:text-[var(--ink-muted)] focus:outline-2 focus:outline-[var(--accent)]"
                    />
                  </div>
                </div>

                {/* Dietary Segmented Pills */}
                <div>
                  <p className="mb-2 text-xs font-bold tracking-wider text-[var(--ink-muted)] uppercase">
                    4. Dietary Preference
                  </p>
                  <div className="flex gap-1.5 rounded-full bg-[var(--surface)] p-1.5">
                    {DIETARY_STYLES.map((d) => (
                      <button
                        key={d}
                        onClick={() => setDietary(d)}
                        className="relative min-h-[40px] flex-1 rounded-full text-xs font-bold transition"
                      >
                        {dietary === d && (
                          <motion.span
                            layoutId="custom-cake-diet-pill"
                            transition={SPRING_POP}
                            className="absolute inset-0 rounded-full bg-[#0E0C0E]"
                          />
                        )}
                        <span
                          className={`relative z-10 ${
                            dietary === d ? 'text-white' : 'text-[var(--ink)]'
                          }`}
                        >
                          {d}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pickup Date, Time Slot & Phone */}
                <div>
                  <p className="mb-2 text-xs font-bold tracking-wider text-[var(--ink-muted)] uppercase">
                    5. Pickup Date, Slot & Contact (4–24 hr Notice)
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <input
                      type="date"
                      value={pickupDate}
                      min={getIstTodayDateString()}
                      onChange={(e) => setPickupDate(e.target.value)}
                      className="min-h-[44px] rounded-[14px] bg-[var(--card)] px-3 text-xs font-bold text-[var(--ink)] soft-card-shadow"
                    />
                    <select
                      value={pickupSlot}
                      onChange={(e) => setPickupSlot(e.target.value)}
                      className="min-h-[44px] rounded-[14px] bg-[var(--card)] px-3 text-xs font-bold text-[var(--ink)] soft-card-shadow"
                    >
                      <option>Morning (11 AM – 2 PM)</option>
                      <option>Afternoon (2 PM – 5 PM)</option>
                      <option>Evening (5 PM – 8 PM)</option>
                      <option>Late Night (8 PM – 11:30 PM)</option>
                    </select>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={14}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="10-digit Mobile *"
                      className="min-h-[44px] rounded-[14px] bg-[var(--card)] px-3.5 text-xs font-bold text-[var(--ink)] soft-card-shadow"
                    />
                  </div>
                </div>

                {/* Step 2: Mandatory Custom Cake UPI Advance AFTER Server Creates Order */}
                {pendingCakeOrder ? (
                  <div>
                    <p className="mb-2 text-xs font-bold tracking-wider text-emerald-700 uppercase">
                      6. Cake Booking Created ({pendingCakeOrder.id}) · Pay ₹{serverPaymentQr?.amount || pendingCakeOrder.advance_due} Advance
                    </p>
                    <UpiQrCard
                      upiId={serverPaymentQr?.upiId || storeSettings?.upiId}
                      upiName={serverPaymentQr?.upiName || storeSettings?.upiName}
                      amount={serverPaymentQr?.amount || pendingCakeOrder.advance_due}
                      note={serverPaymentQr?.note || `IB ${pendingCakeOrder.id}`}
                      utr={upiUtr}
                      onUtrChange={setUpiUtr}
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5 rounded-[18px] bg-[var(--surface)] px-4 py-3 text-xs font-semibold text-[var(--ink-muted)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-[var(--ink)]">
                        <MapPin
                          className={`h-4 w-4 ${
                            cakeZoneInfo.inShopAllowed ? 'text-emerald-600' : 'text-amber-700'
                          }`}
                        />
                        {cakeZoneInfo.label}
                      </span>
                      {!tableQrCode && (
                        <button
                          type="button"
                          disabled={gpsBusy}
                          onClick={async () => {
                            setGpsBusy(true);
                            try {
                              setGps(await requestCustomerLocation());
                            } catch (err) {
                              setCakeError(err.message || 'Location unavailable.');
                            } finally {
                              setGpsBusy(false);
                            }
                          }}
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[#0E0C0E] px-3 text-[11px] font-bold text-white"
                        >
                          <Navigation className="h-3 w-3 text-[#F2B400]" />
                          <span>{gpsBusy ? 'Checking...' : cakeZoneInfo.inShopAllowed ? 'Shop GPS ✓' : 'Verify Shop GPS'}</span>
                        </button>
                      )}
                    </div>
                    <p>
                      Step 1 validates date, slot &amp; weight on the server and locks your ₹{advanceDue}{' '}
                      advance UPI QR ({advancePct}% of ₹{selectedWeight.est}).
                    </p>
                  </div>
                )}

                {cakeError && (
                  <p className="rounded-[14px] bg-red-500/12 px-3.5 py-2 text-xs font-bold text-red-700" role="alert">
                    {cakeError}
                  </p>
                )}

                {/* Send Custom Cake Inquiry Actions */}
                {readyCakeWhatsApp ? (
                  <div className="space-y-3 rounded-[20px] border border-emerald-600/35 bg-emerald-500/12 p-4 text-xs">
                    <p className="flex items-center gap-2 font-extrabold text-emerald-900">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span>Cake Booking {readyCakeWhatsApp.order.id} UTR Saved!</span>
                    </p>
                    <p className="text-[var(--ink-muted)]">
                      Tap below to open WhatsApp directly and share your cake reference photo.
                    </p>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <a
                        href={readyCakeWhatsApp.waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 text-xs font-extrabold text-white shadow-lg"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>Tap to Send Photo on WhatsApp</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setReadyCakeWhatsApp(null);
                          onClose();
                        }}
                        className="min-h-[48px] rounded-full bg-white px-4 text-xs font-bold text-[#17120F]"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5 pt-1 sm:flex-row">
                    {pendingCakeOrder ? (
                      <button
                        disabled={cakeSubmitting}
                        onClick={handleSubmitCakeUtr}
                        className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 text-xs font-bold text-white shadow-lg hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>
                          {cakeSubmitting
                            ? 'Submitting UTR...'
                            : 'Submit UTR & Get WhatsApp Link'}
                        </span>
                      </button>
                    ) : (
                      <button
                        disabled={cakeSubmitting}
                        onClick={handleCreateCustomCakeOrder}
                        className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 text-xs font-bold text-white shadow-lg hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>
                          {cakeSubmitting
                            ? 'Checking Schedule & Price...'
                            : user
                              ? `Create Cake Request & Get ₹${advanceDue} UPI QR`
                              : 'Sign in with Google & Book Custom Cake'}
                        </span>
                      </button>
                    )}
                    <a
                      href={resolveStoreMeta(storeSettings).telHref}
                      className="flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[var(--card)] px-5 text-xs font-bold text-[var(--ink)] soft-card-shadow"
                    >
                      <Phone className="h-4 w-4" />
                      <span>Call {resolveStoreMeta(storeSettings).phoneDisplay}</span>
                    </a>
                  </div>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="bulk-tab"
                initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -12 }}
                transition={{ duration: 0.25, ease: EASE_OUT }}
                className="space-y-4"
              >
                <div className="rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-[var(--accent)]" />
                    <h3 className="font-display text-lg uppercase">
                      College, Office &amp; Party Snack Box Estimator
                    </h3>
                  </div>
                  <p className="mt-1 text-xs text-[var(--ink-muted)]">
                    Planning a college fest, farewell, birthday party, or office tea break in
                    Mahbubnagar? Get an instant estimate and send directly to the counter.
                  </p>

                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold">Box Type</label>
                      <select
                        value={bulkBoxType}
                        onChange={(e) => setBulkBoxType(e.target.value)}
                        className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3 text-xs font-bold"
                      >
                        <option value="veg-puff-combo">Veg Puff + Pastry Snack Box (~₹65/box)</option>
                        <option value="chicken-roll-box">Chicken Tikka Roll + Mojito (~₹95/box)</option>
                        <option value="dessert-jar-box">Premium Kunafa / Velvet Jar Box (~₹150/jar)</option>
                        <option value="party-cake-platter">2 Kg Party Cake + 25 Pastries (~₹2,400 pack)</option>
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold">
                        Number of Boxes / Guests ({bulkGuests})
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {[20, 30, 50, 100, 150].map((qty) => (
                          <button
                            key={qty}
                            type="button"
                            onClick={() => setBulkGuests(qty)}
                            className={`min-h-[38px] rounded-full px-3 text-xs font-extrabold ${
                              bulkGuests === qty
                                ? 'bg-[#0E0C0E] text-[#F2B400]'
                                : 'bg-[var(--surface)] text-[var(--ink)]'
                            }`}
                          >
                            {qty}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold">Event / College Name</label>
                      <input
                        type="text"
                        maxLength={80}
                        value={bulkEventName}
                        onChange={(e) => setBulkEventName(e.target.value)}
                        placeholder="e.g. MBNR Degree College Farewell"
                        className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-xs font-bold"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold">Event Date</label>
                      <input
                        type="date"
                        min={getIstTodayDateString()}
                        value={bulkDate}
                        onChange={(e) => setBulkDate(e.target.value)}
                        className="min-h-[44px] w-full rounded-[14px] bg-[var(--surface)] px-3.5 text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkEggless((v) => !v)}
                      className={`min-h-[38px] rounded-full px-4 text-xs font-extrabold ${
                        bulkEggless ? 'bg-emerald-600 text-white' : 'bg-[var(--surface)] text-[var(--ink)]'
                      }`}
                    >
                      {bulkEggless ? '100% Eggless Preference ✓' : 'Mixed / Classic Allowed'}
                    </button>
                  </div>
                </div>

                {(() => {
                  const unitMap = {
                    'veg-puff-combo': { label: 'Veg Puff + Pastry Snack Box', rate: 65, isFlat: false },
                    'chicken-roll-box': { label: 'Chicken Tikka Roll + Mojito Box', rate: 95, isFlat: false },
                    'dessert-jar-box': { label: 'Premium Kunafa / Velvet Jar Box', rate: 150, isFlat: false },
                    'party-cake-platter': { label: '2 Kg Party Cake + 25 Pastries Pack', rate: 2400, isFlat: true },
                  };
                  const chosen = unitMap[bulkBoxType] || unitMap['veg-puff-combo'];
                  const estTotal = chosen.isFlat
                    ? chosen.rate * Math.max(1, Math.round(bulkGuests / 25))
                    : chosen.rate * bulkGuests;
                  const meta = resolveStoreMeta(storeSettings);
                  const bulkMsg = `Hi INDIAN BAKERY! Bulk / Function Quote Request:\nEvent: ${
                    bulkEventName.trim() || 'Party / Function'
                  }\nDate: ${bulkDate}\nSelection: ${chosen.label}\nQuantity: ${bulkGuests} guests/boxes\nDietary: ${
                    bulkEggless ? '100% Eggless' : 'Classic / Mixed'
                  }\nRough Web Estimate: ₹${estTotal}\n\nPlease confirm bulk discount & counter pickup time!`;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-[#17120F] p-5 text-white shadow-xl">
                      <div>
                        <p className="text-[11px] font-bold text-white/70 uppercase">
                          Estimated Bulk Order Value
                        </p>
                        <p className="font-display text-3xl text-[#F2B400]">~₹{estTotal}</p>
                        <p className="text-[11px] text-white/75">
                          Final discounted party rate confirmed directly at counter.
                        </p>
                      </div>
                      <a
                        href={`https://wa.me/${meta.whatsappNumber}?text=${encodeURIComponent(bulkMsg)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-emerald-600 px-5 text-xs font-extrabold text-white shadow-lg"
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>Request Bulk Rate on WhatsApp</span>
                      </a>
                    </div>
                  );
                })()}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Sticky Bottom Tray Bar inside Modal whenever items are in Tray */}
        <AnimatePresence>
          {trayCount > 0 && activeTab === 'menu' && (
            <motion.div
              initial={{ y: 70, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 70, opacity: 0 }}
              transition={{ duration: 0.3, ease: EASE_OUT }}
              className="border-t border-black/10 bg-[var(--luxury-card)] px-5 py-3 text-white sm:px-7"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F2B400] text-[#17120F]">
                    <ShoppingBag className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-bold">
                      {trayCount} {trayCount === 1 ? 'Item' : 'Items'} in Tray
                    </p>
                    <RollingNumber value={trayTotal} className="font-display text-lg text-[#F2B400]" />
                  </div>
                </div>
                <motion.button
                  whileTap={PRESS_TAP}
                  onClick={() => {
                    onClose();
                    if (onOpenTray) onOpenTray();
                  }}
                  className="flex min-h-[42px] items-center gap-2 rounded-full bg-white px-5 text-xs font-extrabold text-[#0E0C0E] shadow-md"
                >
                  <span>Review & Send on WhatsApp</span>
                  <ArrowRight className="h-4 w-4" />
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}
