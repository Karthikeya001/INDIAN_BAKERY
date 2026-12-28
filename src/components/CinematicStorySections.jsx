import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Clock, Flame, MapPin, MessageCircle, Sparkles } from 'lucide-react';
import { STORE_INFO } from '../data/bakeryData';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';
import { resolveStoreMeta } from '../utils/storeDisplay';

export function CinematicWelcomeBanner({ onExploreMenu, onOpenFullMenu }) {
  const prefersReduced = useReducedMotion();

  return (
    <motion.section
      initial={prefersReduced ? false : { opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.65, delay: 0.06, ease: EASE_OUT }}
      className="mx-auto max-w-[1200px] px-4 pt-4 pb-2"
    >
      <div className="relative overflow-hidden rounded-[28px] bg-[#140F0C] text-white soft-card-shadow">
        {/* Background Ambient Steam Video settling 114% -> 100% */}
        <motion.div
          initial={prefersReduced ? {} : { scale: 1.14 }}
          animate={{ scale: 1 }}
          transition={{ duration: 1.4, ease: EASE_OUT }}
          className="absolute inset-0"
        >
          <video
            autoPlay
            loop
            muted
            playsInline
            poster="/assets/cinematic/table-steam.webp"
            className="h-full w-full object-cover opacity-75"
          >
            <source src="/assets/videos/steam-table.mp4" type="video/mp4" />
          </video>
          <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/55 to-black/30" />
        </motion.div>

        {/* Double Hairline Gold Inner Frame */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-3 rounded-[20px] border border-[#D1AE6E]/30"
        />

        <div className="relative z-10 grid gap-4 p-5 sm:gap-6 sm:p-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-8">
            <motion.div
              initial={prefersReduced ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.14, ease: EASE_OUT }}
              className="inline-flex items-center gap-2 rounded-full border border-[#D1AE6E]/45 bg-black/45 px-3 py-1 text-[10px] font-bold tracking-wider text-[#F2B400] uppercase backdrop-blur-md sm:px-3.5 sm:py-1.5 sm:text-[11px]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Indian Bakers · Padmavathi Colony</span>
            </motion.div>

            <motion.h2
              initial={prefersReduced ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2, ease: EASE_OUT }}
              className="font-serif-editorial mt-2.5 text-2xl leading-[1.1] font-bold text-white sm:mt-3 sm:text-5xl"
            >
              Freshly Baked Every Morning.{' '}
              <span className="text-[#F2B400] italic">Hot Bites Until Midnight.</span>
            </motion.h2>

            <motion.p
              initial={prefersReduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.28, ease: EASE_OUT }}
              className="mt-2 text-xs leading-relaxed text-white/80 sm:hidden"
            >
              14+ years of celebration cakes, ₹20 pastries, jars, rolls & midnight shakes.
            </motion.p>
            <motion.p
              initial={prefersReduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.28, ease: EASE_OUT }}
              className="mt-3 hidden max-w-2xl text-base leading-relaxed text-white/80 sm:block"
            >
              14+ years of Mahbubnagar’s favourite celebration cakes, ₹20–₹25 counter pastries,
              loaded dessert jars, smoky tikka rolls, and thick shakes. Scan at your table for
              Dine-In or pick up fresh at the Counter.
            </motion.p>

            <motion.div
              initial={prefersReduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.35, ease: EASE_OUT }}
              className="mt-4 flex flex-wrap gap-2.5 sm:mt-5 sm:gap-3"
            >
              <motion.button
                whileTap={PRESS_TAP}
                onClick={onExploreMenu}
                className="min-h-[42px] rounded-full bg-[#F2B400] px-5 text-xs font-extrabold tracking-wide text-[#17120F] uppercase shadow-lg transition hover:bg-[#ffc61a] sm:min-h-[46px] sm:px-6"
              >
                Explore Menu
              </motion.button>
              <motion.button
                whileTap={PRESS_TAP}
                onClick={onOpenFullMenu}
                className="min-h-[42px] rounded-full border border-white/25 bg-white/10 px-4 text-xs font-bold text-white backdrop-blur-md transition hover:bg-white/20 sm:min-h-[46px] sm:px-5"
              >
                Custom Cake (₹700+)
              </motion.button>
            </motion.div>
          </div>

          {/* Right Badge & Twilight Preview */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.65, delay: 0.26, ease: EASE_OUT }}
            className="hidden lg:col-span-4 lg:flex lg:justify-end"
          >
            <div className="overflow-hidden rounded-[22px] border border-[#D1AE6E]/40 bg-black/50 p-2 backdrop-blur-md">
              <img
                src="/assets/cinematic/twilight-front.webp"
                alt="Indian Bakers Storefront"
                className="h-44 w-64 rounded-[16px] object-cover"
              />
              <p className="mt-2 px-2 pb-1 text-center text-[11px] font-semibold text-white/80">
                Beside Himalayan Restaurant · Hyderabad Rd
              </p>
            </div>
          </motion.div>
        </div>
      </div>
    </motion.section>
  );
}

export function KitchenAndEveningSection({ onRequireWhatsApp, user, storeSettings }) {
  const prefersReduced = useReducedMotion();
  const meta = resolveStoreMeta(storeSettings);

  return (
    <section className="mx-auto max-w-[1200px] px-4 py-8 space-y-6">
      {/* From the Kitchen — Overlapping Close-ups */}
      <div className="grid gap-6 rounded-[28px] bg-[var(--card)] p-5 soft-card-shadow sm:p-8 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3 py-1 text-[11px] font-bold tracking-wider text-[var(--accent)] uppercase">
            <Flame className="h-3.5 w-3.5" />
            <span>From the Kitchen</span>
          </div>
          <h2 className="font-serif-editorial mt-3 text-3xl font-bold text-[var(--ink)] sm:text-4xl">
            Warm Chocolate & Sizzling Tawa Rolls
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
            Whether it’s a rich Belgian ganache pour for a midnight birthday cake or freshly
            charred tikka wrapped in flaky paratha, everything at our Padmavathi Colony counter
            is prepped fresh throughout the day.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-bold text-[var(--ink)]">
            <span className="rounded-full bg-[var(--surface)] px-3.5 py-2">
              127+ Cake Flavours
            </span>
            <span className="rounded-full bg-[var(--surface)] px-3.5 py-2">
              Eggless & Sugar-Free
            </span>
            <span className="rounded-full bg-[var(--surface)] px-3.5 py-2">
              20+ Dessert Jars
            </span>
          </div>
        </div>

        <div className="relative grid grid-cols-12 items-center gap-3 lg:col-span-7">
          <motion.div
            initial={prefersReduced ? {} : { opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ duration: 0.6, ease: EASE_OUT }}
            className="col-span-7 overflow-hidden rounded-[22px] shadow-xl"
          >
            <img
              src="/assets/cinematic/kitchen-ganache.webp"
              alt="Glossy chocolate ganache pouring over cake"
              loading="lazy"
              className="aspect-[4/4] w-full object-cover transition-transform duration-700 hover:scale-105"
            />
          </motion.div>

          <motion.div
            initial={prefersReduced ? {} : { opacity: 0, y: -16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ duration: 0.6, delay: 0.12, ease: EASE_OUT }}
            className="col-span-5 -ml-6 overflow-hidden rounded-[22px] border-4 border-[var(--card)] shadow-2xl sm:-ml-10"
          >
            <img
              src="/assets/cinematic/kitchen-tikka.webp"
              alt="Sizzling parathas and chicken tikka on tawa"
              loading="lazy"
              className="aspect-[4/5] w-full object-cover transition-transform duration-700 hover:scale-105"
            />
          </motion.div>
        </div>
      </div>

      {/* Inside Our Counter + Evening Invitation */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Inside Counter Video Showcase */}
        <div className="relative overflow-hidden rounded-[28px] bg-[#140F0C] text-white soft-card-shadow">
          <video
            autoPlay
            loop
            muted
            playsInline
            poster="/assets/cinematic/interior-open.webp"
            className="h-72 w-full object-cover opacity-85 sm:h-80"
          >
            <source src="/assets/videos/counter-pan.mp4" type="video/mp4" />
          </video>
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
            <span className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase backdrop-blur-md">
              Inside Our Counter
            </span>
            <h3 className="font-serif-editorial mt-2 text-2xl font-bold">
              Trendy Local Hangout & Dessert Bar
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-white/80">
              Grab a ₹25 pastry at the counter, chill with friends over shakes, or pick up a
              freshly chilled cake on your way home.
            </p>
          </div>
        </div>

        {/* Evening Invitation — Night Storefront Video */}
        <div className="relative overflow-hidden rounded-[28px] bg-[#140F0C] text-white soft-card-shadow">
          <video
            autoPlay
            loop
            muted
            playsInline
            poster="/assets/cinematic/night-front.webp"
            className="h-72 w-full object-cover opacity-85 sm:h-80"
          >
            <source src="/assets/videos/night-front.mp4" type="video/mp4" />
          </video>
          <div className="absolute inset-0 bg-gradient-to-t from-black/92 via-black/35 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F2B400] px-3 py-1 text-[11px] font-extrabold text-[#17120F] uppercase">
              <Clock className="h-3.5 w-3.5" />
              <span>Evening Invitation · Open Till 12 AM</span>
            </div>
            <h3 className="font-serif-editorial mt-2 text-2xl font-bold">
              Visit Indian Bakers Tonight
            </h3>
            <p className="mt-1 text-xs text-white/80">
              {meta.shortAddress} · Free street parking outside
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={() =>
                  onRequireWhatsApp &&
                  onRequireWhatsApp(`https://wa.me/${meta.whatsappNumber}`)
                }
                className="flex min-h-[40px] items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>{user ? 'WhatsApp Order' : 'Sign in & WhatsApp'}</span>
              </button>
              <a
                href={meta.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/16 px-4 text-xs font-bold text-white backdrop-blur-md hover:bg-white/25"
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>Open Maps</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
