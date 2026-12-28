import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ChevronLeft, ChevronRight, MapPin, Phone, Sparkles } from 'lucide-react';
import { STORE_INFO } from '../data/bakeryData';
import { EASE_OUT, FLOAT_LOOP, PRESS_TAP, SPRING_POP } from '../utils/motion';
import { resolveStoreMeta } from '../utils/storeDisplay';
import RollingNumber from './RollingNumber';
import VegMark from './VegMark';

export default function HeroStage({
  spotlightProducts,
  activeHeroIdx,
  setActiveHeroIdx,
  lastAdded,
  storeStatus,
  storeSettings,
  isRevealed = true,
  onOpenProduct,
  onOpenBundle,
  onOpenFullMenu,
}) {
  const prefersReduced = useReducedMotion();
  const meta = resolveStoreMeta(storeSettings);
  const product = spotlightProducts[activeHeroIdx] || spotlightProducts[0];
  const [imgMode, setImgMode] = useState('cutout'); // fallback cleanly to scene if needed

  const cycleHero = (dir) => {
    setImgMode('cutout');
    setActiveHeroIdx((prev) => (prev + dir + spotlightProducts.length) % spotlightProducts.length);
  };

  return (
    <section className="mx-auto max-w-[1200px] px-4 pt-3 pb-6 lg:pt-6">
      <div className="grid gap-7 lg:grid-cols-12 lg:items-start">
        {/* Left / Mobile Hero Colour Panel — sticky on Desktop */}
        <div className="min-w-0 lg:sticky lg:top-24 lg:col-span-6">
          <motion.div
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 16 }}
            animate={
              isRevealed
                ? { opacity: 1, scale: 1, y: 0 }
                : prefersReduced
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.96, y: 16 }
            }
            transition={{ duration: 0.65, ease: EASE_OUT }}
            className="relative min-h-[380px] overflow-hidden rounded-[32px] p-5 text-white soft-card-shadow sm:min-h-[450px] sm:p-7"
            style={{
              background: `radial-gradient(circle at 50% 42%, ${product.colourWorld.light} 0%, ${product.colourWorld.dark} 100%)`,
            }}
          >
            {/* Top Bar inside Hero Panel: Greeting/Brand left + Round Glass Buttons right */}
            <div className="relative z-20 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 rounded-full bg-white/12 px-3.5 py-2 text-xs font-semibold tracking-wide backdrop-blur-md">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    storeStatus?.isOpen !== false ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <span>
                  {storeStatus?.statusText
                    ? storeStatus.statusText.toUpperCase()
                    : storeStatus?.isOpen !== false
                      ? 'OPEN TILL 12 AM · MAHBUBNAGAR'
                      : 'CLOSED NOW · OPENS 10 AM'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <motion.a
                  whileTap={PRESS_TAP}
                  href={meta.telHref}
                  aria-label="Call Indian Bakery"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/14 text-white backdrop-blur-md transition hover:bg-white/24 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <Phone className="h-4 w-4" />
                </motion.a>
                <motion.button
                  whileTap={PRESS_TAP}
                  onClick={() => onOpenProduct(product)}
                  aria-label={`Inspect ${product.name}`}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/14 text-white backdrop-blur-md transition hover:bg-white/24 focus-visible:outline-2 focus-visible:outline-white"
                >
                  <Sparkles className="h-4 w-4" />
                </motion.button>
              </div>
            </div>

            {/* Giant Centred Display Word Behind Product */}
            <div className="pointer-events-none relative z-0 mt-5 flex justify-center overflow-hidden">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`word-${product.id}`}
                  initial={prefersReduced ? { opacity: 0 } : { y: '100%', opacity: 0 }}
                  animate={{ y: '0%', opacity: 0.22 }}
                  exit={prefersReduced ? { opacity: 0 } : { y: '-40%', opacity: 0 }}
                  transition={{ duration: 0.55, ease: EASE_OUT }}
                  className="font-display select-none text-center text-[68px] leading-none font-extrabold tracking-tight text-white uppercase sm:text-[104px]"
                >
                  {product.shortWord}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Floating Ingredient Cut-outs (blurred periphery) */}
            {!prefersReduced && product.ingredients?.length >= 3 && (
              <>
                <motion.img
                  src={product.ingredients[0]}
                  alt=""
                  aria-hidden="true"
                  animate={FLOAT_LOOP(4.6, 8)}
                  className="ingredient-shadow pointer-events-none absolute top-24 left-4 z-10 h-16 w-16 object-contain opacity-85 blur-[0.8px] sm:left-7 sm:h-20 sm:w-20"
                />
                <motion.img
                  src={product.ingredients[1]}
                  alt=""
                  aria-hidden="true"
                  animate={FLOAT_LOOP(5.4, 9)}
                  className="ingredient-shadow pointer-events-none absolute top-32 right-4 z-10 h-14 w-14 object-contain opacity-85 blur-[0.6px] sm:right-7 sm:h-18 sm:w-18"
                />
                <motion.img
                  src={product.ingredients[2]}
                  alt=""
                  aria-hidden="true"
                  animate={FLOAT_LOOP(4.2, 6)}
                  className="ingredient-shadow pointer-events-none absolute top-[46%] right-5 z-0 h-14 w-14 object-contain opacity-75 blur-[1px] sm:right-8 sm:h-16 sm:w-16"
                />
              </>
            )}

            {/* Focal Floating Product Photo (drops in & tilts slightly) */}
            <div
              onClick={() => onOpenProduct(product)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenProduct(product);
                }
              }}
              className="relative z-10 -mt-12 flex cursor-pointer items-center justify-center py-2 focus-visible:outline-2 focus-visible:outline-white sm:-mt-16"
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={`img-${product.id}`}
                  initial={
                    prefersReduced
                      ? { opacity: 0 }
                      : { y: -42, scale: 0.88, rotate: -4, opacity: 0 }
                  }
                  animate={
                    prefersReduced
                      ? { opacity: 1 }
                      : { y: 0, scale: 1, rotate: -1.5, opacity: 1 }
                  }
                  exit={prefersReduced ? { opacity: 0 } : { y: 24, scale: 0.9, opacity: 0 }}
                  transition={prefersReduced ? { duration: 0.2 } : SPRING_POP}
                  className="relative flex h-[195px] w-[230px] items-center justify-center sm:h-[260px] sm:w-[300px]"
                >
                  <motion.img
                    animate={prefersReduced ? {} : FLOAT_LOOP(5.2, 6)}
                    src={imgMode === 'cutout' ? product.cutoutImage : product.sceneImage}
                    onError={() => setImgMode('scene')}
                    alt={product.name}
                    className={`h-full w-full object-contain transition-transform duration-300 hover:scale-105 ${
                      imgMode === 'cutout'
                        ? 'cutout-shadow'
                        : 'rounded-[24px] object-cover shadow-2xl'
                    }`}
                  />
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Product Name + White Price Pill */}
            <div className="relative z-20 mt-2 flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-white/75 uppercase">
                  <VegMark veg={product.veg} />
                  <span>
                    {product.category} · {product.badge}
                  </span>
                </div>
                <h2 className="font-display mt-1 text-[24px] tracking-tight text-white uppercase sm:text-[32px]">
                  {product.name}
                </h2>
              </div>

              <motion.button
                whileTap={PRESS_TAP}
                onClick={() => onOpenProduct(product)}
                className="flex min-h-[44px] items-center gap-2 rounded-full bg-white px-5 py-2.5 text-[#0E0C0E] shadow-lg transition hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-white"
              >
                <span className="text-xs font-semibold text-neutral-500 uppercase">From</span>
                <RollingNumber value={product.price} className="font-display text-2xl" />
              </motion.button>
            </div>

            {/* Hero Spotlight Switcher Dots & Arrows */}
            <div className="relative z-20 mt-5 flex items-center justify-between border-t border-white/15 pt-4">
              <div className="flex items-center gap-2">
                {spotlightProducts.map((item, idx) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setImgMode('cutout');
                      setActiveHeroIdx(idx);
                    }}
                    aria-label={`Show ${item.name}`}
                    className={`h-2.5 rounded-full transition-all ${
                      idx === activeHeroIdx ? 'w-7 bg-white' : 'w-2.5 bg-white/35 hover:bg-white/60'
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <motion.button
                  whileTap={PRESS_TAP}
                  onClick={() => cycleHero(-1)}
                  aria-label="Previous featured item"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/14 text-white backdrop-blur-md hover:bg-white/24"
                >
                  <ChevronLeft className="h-5 w-5" />
                </motion.button>
                <motion.button
                  whileTap={PRESS_TAP}
                  onClick={() => cycleHero(1)}
                  aria-label="Next featured item"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-white/14 text-white backdrop-blur-md hover:bg-white/24"
                >
                  <ChevronRight className="h-5 w-5" />
                </motion.button>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Right / Below Hero: Headline (desktop only — banner above handles mobile), Quick Actions & Compact Stats */}
        <div className="flex min-w-0 flex-col gap-3.5 sm:gap-5 lg:col-span-6 lg:pt-2">
          <motion.div
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 18 }}
            animate={isRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
            transition={{ duration: 0.55, delay: 0.1, ease: EASE_OUT }}
            className="hidden lg:block"
          >
            <span className="inline-flex items-center gap-2 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-xs font-semibold tracking-wider text-[var(--ink)] uppercase">
              {STORE_INFO.established} · {STORE_INFO.altName}
            </span>
            <h1 className="font-display mt-3 text-[38px] leading-[0.95] text-[var(--ink)] uppercase sm:text-[52px]">
              {meta.shopName}
              <span className="font-serif-editorial block pt-1 text-[22px] font-semibold tracking-normal text-[var(--accent)] normal-case sm:text-[26px]">
                {meta.shopTagline}
              </span>
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-[var(--ink-muted)] sm:text-base">
              {meta.heroHeadline}
            </p>
          </motion.div>

          {/* Quick Actions: Last Added Row + Primary/Secondary Pills */}
          <motion.div
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 18 }}
            animate={isRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
            transition={{ duration: 0.55, delay: 0.18, ease: EASE_OUT }}
            className="space-y-3"
          >
            <AnimatePresence mode="wait">
              {lastAdded && (
                <motion.div
                  key={`last-${lastAdded.id}-${lastAdded.addedAt}`}
                  initial={{ opacity: 0, height: 0, y: -8 }}
                  animate={{ opacity: 1, height: 'auto', y: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.35, ease: EASE_OUT }}
                  className="flex items-center justify-between gap-3 rounded-full bg-[var(--card)] p-2 pr-2.5 soft-card-shadow"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <img
                      src={lastAdded.sceneImage}
                      alt={lastAdded.name}
                      className="h-11 w-11 shrink-0 rounded-full object-cover"
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold tracking-wider text-[var(--ink-muted)] uppercase">
                        Last added to tray
                      </p>
                      <p className="truncate text-sm font-bold text-[var(--ink)]">
                        {lastAdded.name} · ₹{lastAdded.unitPrice}
                      </p>
                    </div>
                  </div>
                  <motion.button
                    whileTap={PRESS_TAP}
                    onClick={onOpenBundle}
                    aria-label="Open tray and bundle builder"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0E0C0E] text-white"
                  >
                    <ArrowRight className="h-4 w-4" />
                  </motion.button>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <motion.button
                whileTap={PRESS_TAP}
                onClick={onOpenBundle}
                className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-full bg-[#0E0C0E] px-3 py-2.5 text-xs font-bold text-white shadow-md transition hover:opacity-90 sm:min-h-[50px] sm:gap-2 sm:px-6 sm:text-sm"
              >
                <span className="sm:hidden">Combos · Save 20%</span>
                <span className="hidden sm:inline">Build Combo & Save 20%</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
              </motion.button>
              <motion.button
                whileTap={PRESS_TAP}
                onClick={onOpenFullMenu}
                className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-full bg-[var(--card)] px-3 py-2.5 text-xs font-bold text-[var(--ink)] soft-card-shadow transition hover:opacity-90 sm:min-h-[50px] sm:px-6 sm:text-sm"
              >
                <span className="sm:hidden">305+ Menu & Cakes</span>
                <span className="hidden sm:inline">Custom Cake & 305+ Menu</span>
              </motion.button>
            </div>
          </motion.div>

          {/* 4 Store Metrics (Sleek single-row strip on mobile, full cards on desktop) */}
          <motion.div
            initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 18 }}
            animate={isRevealed ? { opacity: 1, y: 0 } : { opacity: 0, y: 18 }}
            transition={{ duration: 0.55, delay: 0.26, ease: EASE_OUT }}
            className="grid grid-cols-4 gap-1.5 sm:gap-3"
          >
            {STORE_INFO.stats.map((stat) => (
              <div
                key={stat.label}
                className="min-w-0 rounded-[14px] bg-[var(--card)] px-1.5 py-2.5 text-center soft-card-shadow sm:rounded-[20px] sm:p-4 sm:text-left"
              >
                <div className="font-display text-base text-[var(--ink)] sm:text-2xl">
                  {stat.value}
                </div>
                <div className="mt-0.5 text-[10px] leading-tight font-bold text-[var(--ink)] sm:mt-1 sm:text-xs">
                  {stat.label}
                </div>
                <div className="hidden text-[11px] text-[var(--ink-muted)] sm:block">
                  {stat.sub}
                </div>
              </div>
            ))}
          </motion.div>

          {/* Quick Local Info Strip + Google Maps Link */}
          <div className="flex items-center justify-between gap-2 rounded-[16px] bg-[var(--surface)] px-3.5 py-2.5 text-[11px] font-medium text-[var(--ink-muted)] sm:rounded-[20px] sm:px-4 sm:py-3 sm:text-xs">
            <span className="truncate">
              <span className="font-bold text-[var(--ink)]">Visit:</span>{' '}
              {meta.shortAddress}
            </span>
            <a
              href={meta.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1 font-bold text-[var(--accent)] hover:underline"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Directions</span>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
