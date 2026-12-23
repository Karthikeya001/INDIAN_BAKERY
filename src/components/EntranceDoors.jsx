import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowDown, ArrowRight, Clock, MapPin } from 'lucide-react';
import { STORE_INFO } from '../data/bakeryData';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';

const TOTAL_FRAMES = 60;
const DUST_MOTES = [
  { left: '14%', top: '22%', delay: 0, dur: 6 },
  { left: '28%', top: '65%', delay: 1.2, dur: 7.2 },
  { left: '66%', top: '58%', delay: 1.8, dur: 6.5 },
  { left: '82%', top: '28%', delay: 0.9, dur: 7.5 },
  { left: '74%', top: '76%', delay: 2.1, dur: 6.2 },
];

export default function EntranceDoors({ onComplete }) {
  const prefersReduced = useReducedMotion();
  const canvasRef = useRef(null);
  const framesRef = useRef(new Array(TOTAL_FRAMES));
  const progressRef = useRef(0);
  const targetProgressRef = useRef(0);
  const completedRef = useRef(false);
  const touchStartYRef = useRef(null);

  const [progressPct, setProgressPct] = useState(0);
  const [entering, setEntering] = useState(false);
  const [mouseOffset, setMouseOffset] = useState({ x: 0, y: 0 });
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (prefersReduced) {
      onComplete();
      return;
    }
    setIsMobile(window.innerWidth < 768);
  }, [prefersReduced, onComplete]);

  const drawProgress = (prog) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth * dpr;
    const h = canvas.clientHeight * dpr;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const exact = Math.max(0, Math.min(TOTAL_FRAMES - 1, prog * (TOTAL_FRAMES - 1)));
    const idxA = Math.floor(exact);
    const idxB = Math.min(TOTAL_FRAMES - 1, idxA + 1);
    const frac = exact - idxA;

    const imgA = framesRef.current[idxA] || framesRef.current[0];
    const imgB = framesRef.current[idxB];

    const drawCover = (img, alpha) => {
      if (!img || !img.complete || img.naturalWidth === 0) return;
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
      const dw = img.naturalWidth * scale;
      const dh = img.naturalHeight * scale;
      const dx = (w - dw) / 2;
      const dy = (h - dh) / 2;
      ctx.globalAlpha = alpha;
      ctx.drawImage(img, dx, dy, dw, dh);
    };

    ctx.clearRect(0, 0, w, h);
    drawCover(imgA, 1);
    if (imgB && idxB !== idxA && frac > 0.02) {
      drawCover(imgB, frac);
    }
    ctx.globalAlpha = 1;
  };

  useEffect(() => {
    if (prefersReduced) return;

    const first = new Image();
    first.src = '/assets/door-frames/frame-00.webp';
    first.onload = () => {
      framesRef.current[0] = first;
      drawProgress(progressRef.current);
    };

    for (let i = 1; i < TOTAL_FRAMES; i++) {
      const img = new Image();
      img.src = `/assets/door-frames/frame-${String(i).padStart(2, '0')}.webp`;
      img.onload = () => {
        framesRef.current[i] = img;
      };
    }
  }, [prefersReduced]);

  useEffect(() => {
    if (prefersReduced) return;
    let rafId;

    const tick = () => {
      const diff = targetProgressRef.current - progressRef.current;
      if (Math.abs(diff) > 0.0008) {
        progressRef.current += diff * 0.14;
        drawProgress(progressRef.current);
        setProgressPct(Math.round(progressRef.current * 100));
      } else {
        progressRef.current = targetProgressRef.current;
      }

      if (progressRef.current >= 0.94 && !completedRef.current) {
        completedRef.current = true;
        setEntering(true);
        setTimeout(() => {
          onComplete();
        }, 320);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [prefersReduced, onComplete]);

  useEffect(() => {
    if (prefersReduced) return;

    const onWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (completedRef.current) return;
      const delta = e.deltaY * 0.0024;
      targetProgressRef.current = Math.max(0, Math.min(1, targetProgressRef.current + delta));
    };

    const onTouchStart = (e) => {
      touchStartYRef.current = e.touches[0].clientY;
    };

    const onTouchMove = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (completedRef.current || touchStartYRef.current == null) return;
      const dy = touchStartYRef.current - e.touches[0].clientY;
      touchStartYRef.current = e.touches[0].clientY;
      targetProgressRef.current = Math.max(0, Math.min(1, targetProgressRef.current + dy * 0.0032));
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });

    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, [prefersReduced]);

  const handleEnterDirectly = () => {
    setEntering(true);
    targetProgressRef.current = 1;
  };

  const handleMouseMove = (e) => {
    if (isMobile) return;
    const nx = (e.clientX / window.innerWidth - 0.5) * -14;
    const ny = (e.clientY / window.innerHeight - 0.5) * -8;
    setMouseOffset({ x: nx, y: ny });
  };

  if (prefersReduced) return null;

  const visibleMotes = isMobile ? DUST_MOTES.slice(0, 3) : DUST_MOTES;

  return (
    <motion.div
      onMouseMove={handleMouseMove}
      initial={{ opacity: 1 }}
      animate={{ opacity: entering && progressPct >= 95 ? 0 : 1 }}
      transition={{ duration: 0.45, ease: EASE_OUT }}
      className="fixed inset-0 z-[70] touch-none overflow-hidden bg-[#120D0A] text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Indian Bakers"
    >
      {/* 60-Frame Canvas Sequence */}
      <div
        className="absolute inset-[-16px] transition-transform duration-200 ease-out"
        style={{
          transform: `translate3d(${mouseOffset.x}px, ${mouseOffset.y}px, 0) scale(${
            1 + progressPct * 0.0008
          })`,
        }}
      >
        <canvas ref={canvasRef} className="block h-full w-full" />
      </div>

      {/* Balanced edge vignette leaving center storefront signboard crisp */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/60"
      />
      <div
        aria-hidden="true"
        className="animate-lamp-flicker pointer-events-none absolute top-[35%] left-[22%] h-24 w-24 rounded-full bg-amber-400/20 blur-2xl"
      />
      <div
        aria-hidden="true"
        className="animate-lamp-flicker pointer-events-none absolute top-[35%] right-[22%] h-24 w-24 rounded-full bg-amber-400/20 blur-2xl"
      />

      {/* Warm light flood at completion */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-amber-200 transition-opacity duration-300"
        style={{ opacity: Math.max(0, (progressPct - 78) / 35) }}
      />

      {/* Floating Gold Dust */}
      {visibleMotes.map((m, idx) => (
        <motion.span
          key={idx}
          aria-hidden="true"
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 70, opacity: [0, 0.75, 0] }}
          transition={{
            duration: m.dur,
            delay: m.delay,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          style={{ left: m.left, top: m.top }}
          className="pointer-events-none absolute h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.9)]"
        />
      ))}

      {/* Top Bar: Hanging Chef Medallion tucked neatly at top-left sky, never blocking the 3D "Indian Bakers" signboard */}
      <div className="relative z-20 mx-auto flex max-w-[1200px] items-start justify-between px-4 sm:px-6">
        <motion.div
          initial={{ y: -90, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.8, ease: EASE_OUT }}
          className="flex flex-col items-center"
        >
          <div className="h-5 w-[1.5px] bg-gradient-to-b from-amber-200/30 to-[#D1AE6E] sm:h-8" />
          <div className="animate-logo-sway flex items-center gap-2.5 rounded-full border border-[#D1AE6E]/60 bg-black/70 py-1.5 pr-4 pl-2 shadow-2xl backdrop-blur-md">
            <img
              src="/assets/cinematic/chef-badge.webp"
              alt="Indian Bakers Emblem"
              className="h-10 w-10 rounded-full bg-white/95 p-0.5 object-contain sm:h-12 sm:w-12"
            />
            <div className="text-left">
              <p className="text-[10px] font-extrabold tracking-[0.16em] text-[#F2B400] uppercase">
                {STORE_INFO.established}
              </p>
              <p className="font-serif-editorial text-sm font-bold leading-tight text-white sm:text-base">
                Indian Bakers · Official
              </p>
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ y: -20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.7, delay: 0.15, ease: EASE_OUT }}
          className="mt-5 hidden items-center gap-2 rounded-full border border-white/15 bg-black/65 px-4 py-2 text-xs font-semibold text-white/90 backdrop-blur-md sm:flex"
        >
          <Clock className="h-3.5 w-3.5 text-[#F2B400]" />
          <span>Open Daily · 10:00 AM – 12:00 AM</span>
        </motion.div>
      </div>

      {/* Bottom Dark Frosted Welcome Card + Controls (cleanly below the signboard!) */}
      <div className="absolute inset-x-0 bottom-5 z-20 mx-auto flex max-w-lg flex-col items-center gap-3 px-4 sm:bottom-7">
        <div className="w-full rounded-[24px] border border-[#D1AE6E]/45 bg-black/72 px-5 py-3.5 text-center shadow-2xl backdrop-blur-xl">
          <p className="flex items-center justify-center gap-1.5 text-[11px] font-bold tracking-wider text-[#F2B400] uppercase">
            <MapPin className="h-3.5 w-3.5" />
            <span>Padmavathi Colony · Mahbubnagar</span>
          </p>
          <p className="mt-1 text-xs font-medium text-white/85">
            Celebration cakes, ₹20 pastries, dessert jars, rolls & midnight café bites.
          </p>
        </div>

        <div className="flex w-full flex-col items-center gap-2.5 sm:flex-row sm:justify-center">
          <div className="flex items-center gap-2 rounded-full border border-[#D1AE6E]/55 bg-black/70 px-5 py-2.5 text-xs font-bold text-white backdrop-blur-md">
            <span>
              {progressPct > 5
                ? `Opening doors · ${progressPct}%`
                : 'Come in, scroll or swipe to open'}
            </span>
            <motion.span
              animate={{ y: [0, 4, 0] }}
              transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
            >
              <ArrowDown className="h-3.5 w-3.5 text-[#F2B400]" />
            </motion.span>
          </div>

          <motion.button
            whileTap={PRESS_TAP}
            onClick={handleEnterDirectly}
            className="flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#F2B400] px-6 py-2.5 text-xs font-extrabold tracking-wide text-[#17120F] uppercase shadow-xl transition hover:bg-[#ffc61a]"
          >
            <span>Enter Directly</span>
            <ArrowRight className="h-4 w-4" />
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}
