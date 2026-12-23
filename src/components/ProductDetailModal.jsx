import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  BarChart3,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Leaf,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import { EASE_OUT, FLOAT_LOOP, PRESS_TAP, SPRING_POP } from '../utils/motion';
import RollingNumber from './RollingNumber';
import VegMark from './VegMark';

const WEEK_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_LABELS = ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4'];

export default function ProductDetailModal({
  product,
  products = [],
  cartCount = 0,
  cartTotal = 0,
  onSelectProduct,
  onClose,
  onAddToCart,
  onOpenTray,
}) {
  const prefersReduced = useReducedMotion();
  const [selectedSizeIdx, setSelectedSizeIdx] = useState(0);
  const [selectedVariant, setSelectedVariant] = useState(product.variants[0]);
  const [personalNote, setPersonalNote] = useState('');
  const [panelTab, setPanelTab] = useState('ingredients');
  const [chartRange, setChartRange] = useState('Week');
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [activeBarIdx, setActiveBarIdx] = useState(null);
  const [addedFlash, setAddedFlash] = useState(false);
  const scrollContainerRef = useRef(null);

  // Reset per-product selections cleanly when stepping Prev / Next
  useEffect(() => {
    setSelectedSizeIdx(0);
    setSelectedVariant(product.variants[0]);
    setPersonalNote('');
    setActiveBarIdx(null);
    setAddedFlash(false);
    setRangeMenuOpen(false);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [product]);

  const currentIdx = useMemo(
    () => products.findIndex((p) => p.id === product.id),
    [products, product.id]
  );

  const goStep = (dir) => {
    if (!onSelectProduct || products.length < 2 || currentIdx < 0) return;
    const nextIdx = (currentIdx + dir + products.length) % products.length;
    onSelectProduct(products[nextIdx]);
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goStep(1);
      if (e.key === 'ArrowLeft') goStep(-1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const selectedSize = product.sizes[selectedSizeIdx] || product.sizes[0];
  const liveTotal = Math.max(20, product.price + (selectedSize?.delta || 0));

  const chartData = useMemo(() => {
    const values = chartRange === 'Week' ? product.weeklyOrders : product.monthlyOrders;
    const labels = chartRange === 'Week' ? WEEK_LABELS : MONTH_LABELS;
    const max = Math.max(...values, 1);
    return values.map((val, idx) => ({
      label: labels[idx],
      value: val,
      pct: Math.round((val / max) * 100),
    }));
  }, [chartRange, product]);

  const handleAdd = () => {
    if (!product.inStock) return;
    onAddToCart({
      ...product,
      unitPrice: liveTotal,
      selectedSize: selectedSize.label,
      selectedVariant,
      personalNote: personalNote.trim(),
    });
    setAddedFlash(true);
    setTimeout(() => setAddedFlash(false), 1200);
  };

  const handleAddAndOpenTray = () => {
    if (!product.inStock) return;
    onAddToCart({
      ...product,
      unitPrice: liveTotal,
      selectedSize: selectedSize.label,
      selectedVariant,
      personalNote: personalNote.trim(),
    });
    onClose();
    if (onOpenTray) onOpenTray();
  };

  return (
    <motion.div
      initial={prefersReduced ? { opacity: 0 } : { clipPath: 'circle(4% at 50% 85%)', opacity: 0.7 }}
      animate={prefersReduced ? { opacity: 1 } : { clipPath: 'circle(150% at 50% 50%)', opacity: 1 }}
      exit={prefersReduced ? { opacity: 0 } : { clipPath: 'circle(4% at 50% 85%)', opacity: 0 }}
      transition={{ duration: 0.45, ease: EASE_OUT }}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden overscroll-contain text-white"
      style={{
        background: `radial-gradient(circle at 30% 25%, ${product.colourWorld.light} 0%, ${product.colourWorld.dark} 100%)`,
      }}
      role="dialog"
      aria-modal="true"
      aria-label={product.name}
    >
      <div ref={scrollContainerRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain lg:overflow-y-hidden">
        <div className="mx-auto flex h-full max-w-[1200px] flex-col px-4 pt-3 pb-4 lg:pt-4">
        {/* Top Bar: Back + Prev/Next Dish Stepper */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <motion.button
            whileTap={PRESS_TAP}
            onClick={onClose}
            className="flex min-h-[40px] items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-sm font-bold text-white backdrop-blur-md hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Menu</span>
          </motion.button>

          {products.length > 1 && (
            <div className="flex items-center gap-2">
              <motion.button
                whileTap={PRESS_TAP}
                onClick={() => goStep(-1)}
                aria-label="Previous dish"
                className="flex min-h-[40px] items-center gap-1 rounded-full bg-white/15 px-3.5 text-xs font-bold text-white backdrop-blur-md hover:bg-white/25"
              >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">Prev</span>
              </motion.button>
              <span className="rounded-full bg-black/25 px-3 py-1.5 text-xs font-bold tabular-nums">
                {currentIdx + 1} / {products.length}
              </span>
              <motion.button
                whileTap={PRESS_TAP}
                onClick={() => goStep(1)}
                aria-label="Next dish"
                className="flex min-h-[40px] items-center gap-1 rounded-full bg-white px-4 text-xs font-extrabold text-[#0E0C0E] shadow hover:bg-neutral-100"
              >
                <span>Next Dish</span>
                <ChevronRight className="h-4 w-4" />
              </motion.button>
            </div>
          )}
        </div>

        {/* Desktop Split: Left Cutout Stage / Right Compact No-Scroll Controls */}
        <div className="mt-3 grid flex-1 items-center gap-5 lg:grid-cols-12">
          {/* Left Cut-out Stage (No Studio Photo toggle — crisp transparent cut-out only) */}
          <div className="relative flex flex-col justify-center overflow-hidden rounded-[28px] bg-black/14 p-4 sm:p-5 lg:col-span-6 lg:h-full lg:max-h-[560px]">
            {/* Giant Word Behind Cut-out */}
            <div className="pointer-events-none relative flex items-center justify-center overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`word-${product.id}`}
                  initial={prefersReduced ? { opacity: 0.24 } : { scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.22 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.45, ease: EASE_OUT }}
                  className="font-display select-none text-center text-[52px] leading-none text-white uppercase sm:text-[74px]"
                >
                  {product.shortWord}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Garnish Cutouts (upper corners so nothing blocks dish) */}
            {!prefersReduced && product.ingredients?.length >= 3 && (
              <>
                <motion.img
                  src={product.ingredients[0]}
                  alt=""
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.9, ...FLOAT_LOOP(4.5, 7) }}
                  transition={{ delay: 0.18, ...SPRING_POP }}
                  className="ingredient-shadow pointer-events-none absolute top-10 left-4 z-10 h-14 w-14 object-contain sm:h-16 sm:w-16"
                />
                <motion.img
                  src={product.ingredients[1]}
                  alt=""
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.9, ...FLOAT_LOOP(5.1, 8) }}
                  transition={{ delay: 0.24, ...SPRING_POP }}
                  className="ingredient-shadow pointer-events-none absolute top-14 right-4 z-10 h-14 w-14 object-contain sm:h-16 sm:w-16"
                />
                <motion.img
                  src={product.ingredients[2]}
                  alt=""
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.85, ...FLOAT_LOOP(4.9, 6) }}
                  transition={{ delay: 0.3, ...SPRING_POP }}
                  className="ingredient-shadow pointer-events-none absolute bottom-6 left-5 z-0 h-12 w-12 object-contain"
                />
              </>
            )}

            {/* Floating Cut-out Dish Photo ONLY */}
            <AnimatePresence mode="wait">
              <motion.div
                key={`img-${product.id}`}
                initial={prefersReduced ? { opacity: 0 } : { y: 18, scale: 0.92, opacity: 0 }}
                animate={{ y: 0, scale: 1, opacity: 1 }}
                exit={prefersReduced ? { opacity: 0 } : { y: -14, scale: 0.94, opacity: 0 }}
                transition={{ duration: 0.34, ease: EASE_OUT }}
                className="relative z-10 -mt-7 flex h-[220px] items-center justify-center sm:-mt-9 sm:h-[300px] lg:h-[360px]"
              >
                <motion.img
                  animate={prefersReduced ? {} : FLOAT_LOOP(5.5, 7)}
                  src={product.cutoutImage}
                  alt={product.name}
                  className="cutout-shadow h-full w-full object-contain"
                />
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Right Column: Fits cleanly in single screen with zero vertical scrolling */}
          <div className="space-y-2.5 lg:col-span-6">
            <motion.div
              key={`info-${product.id}`}
              initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: EASE_OUT }}
            >
              <div className="mb-1 flex items-center gap-2">
                <VegMark veg={product.veg} egglessOption={product.egglessOption} />
                <span className="text-[11px] font-bold tracking-wider text-white/80 uppercase">
                  {product.veg ? 'Vegetarian' : 'Non-Veg'} · {product.category}
                </span>
              </div>
              <h1 className="font-display text-[26px] leading-[1.02] text-white uppercase sm:text-[32px]">
                {product.name}
              </h1>
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-white/85 sm:text-sm">
                {product.description}
              </p>

              {/* Price & Stock Pills */}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <div className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3.5 py-1 text-[#0E0C0E]">
                  <span className="text-[10px] font-semibold text-neutral-500 uppercase">Store</span>
                  <RollingNumber value={liveTotal} className="font-display text-base sm:text-lg" />
                </div>
                <div className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold text-[#0E0C0E]">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" />
                  <span>{product.stockLabel}</span>
                </div>
                {product.swiggyPrice > product.price && (
                  <span className="rounded-full bg-white/14 px-2.5 py-1 text-[11px] font-medium text-white/85">
                    Swiggy ~₹{product.swiggyPrice}
                  </span>
                )}
              </div>
            </motion.div>

            {/* Size Cards */}
            <div>
              <p className="mb-1 text-[10px] font-bold tracking-wider text-white/80 uppercase">
                Choose Portion / Size
              </p>
              <div className="grid grid-cols-3 gap-2">
                {product.sizes.map((sz, idx) => {
                  const selected = idx === selectedSizeIdx;
                  const priceForSize = Math.max(20, product.price + sz.delta);
                  return (
                    <motion.button
                      key={sz.id}
                      whileTap={PRESS_TAP}
                      onClick={() => setSelectedSizeIdx(idx)}
                      className={`min-h-[58px] rounded-[16px] p-2 text-left transition-colors ${
                        selected
                          ? 'bg-[#0E0C0E] text-white shadow-lg'
                          : 'bg-white text-[#0E0C0E] hover:bg-white/90'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">{sz.label}</div>
                      <div
                        className={`mt-0.5 text-[10px] leading-tight ${
                          selected ? 'text-white/70' : 'text-neutral-500'
                        }`}
                      >
                        {sz.detail}
                      </div>
                      <div className="font-display mt-1 text-base leading-none">₹{priceForSize}</div>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Variant Segmented Control (Eggless / Classic) */}
            <div>
              <p className="mb-1 text-[10px] font-bold tracking-wider text-white/80 uppercase">
                Style / Dietary Preference
              </p>
              <div className="flex flex-wrap gap-1 rounded-full bg-white/15 p-1 backdrop-blur-md">
                {product.variants.map((variant) => {
                  const active = selectedVariant === variant;
                  return (
                    <button
                      key={variant}
                      onClick={() => setSelectedVariant(variant)}
                      className="relative min-h-[34px] flex-1 rounded-full px-3 py-1 text-xs font-bold transition"
                    >
                      {active && (
                        <motion.span
                          layoutId="product-variant-pill"
                          transition={{ duration: 0.25, ease: EASE_OUT }}
                          className="absolute inset-0 rounded-full bg-[#0E0C0E]"
                        />
                      )}
                      <span className={`relative z-10 ${active ? 'text-white' : 'text-white/85'}`}>
                        {variant}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Translucent Panel: Ingredients vs Counter Demand */}
            <div className="rounded-[18px] bg-white/12 p-3 backdrop-blur-md">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1 rounded-full bg-black/25 p-0.5">
                  <button
                    onClick={() => setPanelTab('ingredients')}
                    className={`flex min-h-[30px] items-center gap-1.5 rounded-full px-3 text-[11px] font-bold transition ${
                      panelTab === 'ingredients' ? 'bg-white text-[#0E0C0E]' : 'text-white/80'
                    }`}
                  >
                    <Leaf className="h-3 w-3" />
                    <span>Ingredients</span>
                  </button>
                  <button
                    onClick={() => setPanelTab('chart')}
                    className={`flex min-h-[30px] items-center gap-1.5 rounded-full px-3 text-[11px] font-bold transition ${
                      panelTab === 'chart' ? 'bg-white text-[#0E0C0E]' : 'text-white/80'
                    }`}
                  >
                    <BarChart3 className="h-3 w-3" />
                    <span>Counter Demand</span>
                  </button>
                </div>

                {panelTab === 'chart' && (
                  <div className="relative">
                    <button
                      onClick={() => setRangeMenuOpen((o) => !o)}
                      className="flex min-h-[30px] items-center gap-1 rounded-full bg-white/18 px-3 text-[11px] font-bold text-white"
                    >
                      <span>{chartRange}</span>
                      <ChevronDown className="h-3 w-3" />
                    </button>
                    <AnimatePresence>
                      {rangeMenuOpen && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.9, y: -4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          transition={{ duration: 0.2, ease: EASE_OUT }}
                          className="absolute right-0 z-30 mt-1.5 w-28 overflow-hidden rounded-[14px] bg-white p-1 text-[#0E0C0E] shadow-xl"
                        >
                          {['Week', 'Month'].map((opt) => (
                            <button
                              key={opt}
                              onClick={() => {
                                setChartRange(opt);
                                setActiveBarIdx(null);
                                setRangeMenuOpen(false);
                              }}
                              className={`block w-full rounded-[10px] px-3 py-1.5 text-left text-xs font-bold ${
                                chartRange === opt ? 'bg-[#0E0C0E] text-white' : 'hover:bg-neutral-100'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
              </div>

              {panelTab === 'ingredients' ? (
                <div className="mt-2.5 space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    {product.ingredientList.map((ing) => (
                      <div
                        key={ing}
                        className="truncate rounded-[12px] bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                      >
                        • {ing}
                      </div>
                    ))}
                  </div>
                  <p className="truncate text-[11px] text-white/80">{product.dietaryNote}</p>
                </div>
              ) : (
                <div className="mt-2.5">
                  <div className="flex h-20 items-end gap-2 pt-4">
                    {chartData.map((bar, idx) => {
                      const isSelected = activeBarIdx === idx;
                      return (
                        <button
                          key={`${chartRange}-${bar.label}`}
                          onClick={() => setActiveBarIdx(idx)}
                          className="group relative flex flex-1 flex-col items-center gap-1 focus:outline-none"
                        >
                          <AnimatePresence>
                            {isSelected && (
                              <motion.span
                                initial={{ opacity: 0, y: 6, scale: 0.8 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 4 }}
                                transition={{ duration: 0.2, ease: EASE_OUT }}
                                className="absolute -top-6 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#0E0C0E] shadow"
                              >
                                {bar.value}
                              </motion.span>
                            )}
                          </AnimatePresence>
                          <div className="flex h-14 w-full items-end">
                            <motion.div
                              initial={{ height: 0 }}
                              animate={{ height: `${Math.max(18, bar.pct)}%` }}
                              transition={{
                                duration: 0.55,
                                delay: idx * 0.05,
                                ease: EASE_OUT,
                              }}
                              className={`w-full rounded-t-lg transition-colors duration-200 ${
                                isSelected ? 'bg-white' : 'bg-white/35 group-hover:bg-white/55'
                              }`}
                            />
                          </div>
                          <span className="text-[10px] font-semibold text-white/80">{bar.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Optional Personal Note + WhatsApp Tray Shortcut on a neat compact footer inside column */}
            <div className="grid gap-2 sm:grid-cols-12 sm:items-center">
              <div className="sm:col-span-7">
                <input
                  id="cake-note"
                  type="text"
                  maxLength={120}
                  value={personalNote}
                  onChange={(e) => setPersonalNote(e.target.value)}
                  aria-label="Optional Cake or Kitchen Note"
                  placeholder='Optional note: e.g. "Happy Birthday Aarav!"'
                  className="min-h-[42px] w-full rounded-[14px] bg-white px-3.5 py-2 text-xs font-medium text-[#0E0C0E] placeholder:text-neutral-400 focus:outline-2 focus:outline-white"
                />
              </div>

              <motion.button
                whileTap={PRESS_TAP}
                onClick={handleAddAndOpenTray}
                className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-emerald-500 sm:col-span-5"
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {cartCount > 0 ? `Order Tray (${cartCount + 1})` : 'Order on WhatsApp'}
                </span>
              </motion.button>
            </div>
          </div>
        </div>
        </div>
      </div>

      {/* Bottom Non-Overlapping Footer Action Bar */}
      <div className="shrink-0 border-t border-white/15 bg-black/45 px-4 py-3 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-white/70 uppercase">
              Item Price
            </p>
            <RollingNumber value={liveTotal} className="font-display text-2xl text-white sm:text-3xl" />
          </div>

          <div className="flex flex-1 justify-end gap-2.5">
            {cartCount > 0 && (
              <motion.button
                whileTap={PRESS_TAP}
                onClick={() => {
                  onClose();
                  if (onOpenTray) onOpenTray();
                }}
                className="flex min-h-[48px] items-center gap-2 rounded-full bg-white/18 px-4 text-xs font-bold text-white backdrop-blur-md hover:bg-white/28"
              >
                <ShoppingBag className="h-4 w-4 text-[#F2B400]" />
                <span>
                  Tray ({cartCount}) · ₹{cartTotal}
                </span>
              </motion.button>
            )}

            <motion.button
              whileTap={PRESS_TAP}
              disabled={!product.inStock}
              onClick={handleAdd}
              className={`flex min-h-[48px] flex-1 max-w-xs items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold shadow-xl transition disabled:opacity-45 ${
                addedFlash
                  ? 'bg-emerald-500 text-white'
                  : 'bg-white text-[#0E0C0E] hover:bg-neutral-100'
              }`}
            >
              {!product.inStock ? (
                <span>Sold Out Today</span>
              ) : addedFlash ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>Added to Tray!</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  <span>Add to Tray · ₹{liveTotal}</span>
                </>
              )}
            </motion.button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
