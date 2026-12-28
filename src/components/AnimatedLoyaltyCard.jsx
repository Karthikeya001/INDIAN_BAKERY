import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Award, Check, Sparkles, Star, Wallet } from 'lucide-react';
import { EASE_OUT } from '../utils/motion';

export default function AnimatedLoyaltyCard({
  loyalty,
  pendingOrderSubtotal = 0,
  pendingStampNotice = false,
  compact = false,
}) {
  const prefersReduced = useReducedMotion();

  if (!loyalty?.enabled) return null;

  const targetVisits = Math.max(2, Number(loyalty.targetVisits || 5));
  const minSubtotal = Math.max(1, Number(loyalty.minOrderSubtotal || 200));
  const progress = Math.max(0, Number(loyalty.progressInCycle || 0));
  const completedVisits = Math.max(0, Number(loyalty.completedVisits || 0));
  const rewardReady = Boolean(loyalty.rewardReady);
  const pct = rewardReady ? 100 : Math.min(100, Math.round((progress / targetVisits) * 100));
  const visitsLeft = Math.max(0, targetVisits - progress);

  const hasCurrentOrder = Number(pendingOrderSubtotal || 0) > 0;
  const orderQualifies = Number(pendingOrderSubtotal || 0) >= minSubtotal;
  const needsMoreForPass = hasCurrentOrder && !orderQualifies;
  const canShowWallet =
    Boolean(loyalty.walletConfigured) &&
    Boolean(loyalty.walletSaveUrl) &&
    loyalty.walletEligible !== false &&
    (!hasCurrentOrder || orderQualifies || completedVisits > 0);

  return (
    <motion.div
      initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.45, ease: EASE_OUT }}
      className={`relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#1C1410] via-[#17120F] to-[#2B1D13] text-white shadow-2xl ring-2 ${
        rewardReady ? 'ring-emerald-400' : 'ring-[#F2B400]/65'
      } ${compact ? 'p-4 sm:p-5' : 'p-5 sm:p-7'}`}
    >
      {/* Ambient Shimmer Sweep */}
      {!prefersReduced && (
        <motion.div
          aria-hidden="true"
          initial={{ x: '-120%' }}
          animate={{ x: '220%' }}
          transition={{ duration: 3.4, repeat: Infinity, repeatDelay: 2.8, ease: 'easeInOut' }}
          className="pointer-events-none absolute inset-y-0 w-1/3 skew-x-[-20deg] bg-gradient-to-r from-transparent via-[#F2B400]/12 to-transparent"
        />
      )}

      {/* Subtle corner radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -right-16 h-44 w-44 rounded-full bg-[#F2B400]/18 blur-3xl"
      />

      <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <motion.div
            animate={
              prefersReduced
                ? undefined
                : { rotate: rewardReady ? [0, -8, 8, 0] : [0, 3, -3, 0], scale: [1, 1.06, 1] }
            }
            transition={{ duration: 2.8, repeat: Infinity, repeatDelay: 1.5 }}
            className={`flex shrink-0 items-center justify-center rounded-2xl shadow-lg ${
              rewardReady ? 'bg-emerald-500 text-white' : 'bg-[#F2B400] text-[#17120F]'
            } ${compact ? 'h-11 w-11' : 'h-12 w-12'}`}
          >
            {rewardReady ? <Sparkles className="h-6 w-6" /> : <Award className="h-6 w-6" />}
          </motion.div>

          <div>
            <p className="text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
              VIP Stamp Card · ₹{minSubtotal}+ Per Visit
            </p>
            <h3 className={`font-display leading-tight uppercase ${compact ? 'text-xl' : 'text-2xl sm:text-3xl'}`}>
              {rewardReady
                ? `FREE REWARD UNLOCKED: ${loyalty.rewardText}`
                : `Complete ${targetVisits} Visits to Earn: ${loyalty.rewardText}`}
            </h3>
          </div>
        </div>

        <motion.span
          animate={rewardReady && !prefersReduced ? { scale: [1, 1.07, 1] } : undefined}
          transition={{ duration: 1.4, repeat: Infinity }}
          className={`rounded-full px-3.5 py-1.5 text-xs font-extrabold tracking-wide uppercase shadow ${
            rewardReady
              ? 'bg-emerald-500 text-white'
              : 'bg-white/12 text-[#F2B400] ring-1 ring-[#F2B400]/40'
          }`}
        >
          {rewardReady
            ? 'Ready — Show Counter!'
            : `${progress} / ${targetVisits} Visits Done`}
        </motion.span>
      </div>

      {/* Animated Progress Bar */}
      <div className="relative z-10 mt-4">
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold">
          <span className="text-white/85">
            {rewardReady
              ? `All ${targetVisits} visits complete — claim "${loyalty.rewardText}" at Counter!`
              : `Collect all ${targetVisits} stamps (${visitsLeft} more ₹${minSubtotal}+ paid visit${visitsLeft === 1 ? '' : 's'} left)`}
          </span>
          <span className="text-[#F2B400]">{pct}%</span>
        </div>
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/12">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${Math.max(8, pct)}%` }}
            transition={prefersReduced ? { duration: 0 } : { duration: 0.75, ease: EASE_OUT }}
            className={`h-full rounded-full ${
              rewardReady
                ? 'bg-gradient-to-r from-emerald-400 to-emerald-300'
                : 'bg-gradient-to-r from-[#F2B400] via-[#FFD84D] to-[#F2B400]'
            }`}
          />
        </div>
      </div>

      {/* Animated Stamp Coins */}
      <div className="relative z-10 mt-4 flex flex-wrap items-center gap-2.5">
        {Array.from({ length: Math.min(10, targetVisits) }).map((_, idx) => {
          const stamped = rewardReady || idx < progress;
          const isNext = !rewardReady && idx === progress;
          return (
            <motion.div
              key={idx}
              initial={prefersReduced ? { opacity: 1 } : { scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{
                delay: prefersReduced ? 0 : 0.08 + idx * 0.07,
                type: 'spring',
                stiffness: 360,
                damping: 20,
              }}
              className={`relative flex items-center justify-center rounded-full font-extrabold transition ${
                compact ? 'h-10 w-10 text-xs' : 'h-12 w-12 text-sm'
              } ${
                stamped
                  ? 'bg-gradient-to-br from-[#FFD447] to-[#E09B00] text-[#17120F] shadow-[0_0_18px_rgba(242,180,0,0.45)]'
                  : isNext
                    ? 'border-2 border-dashed border-[#F2B400] bg-[#F2B400]/12 text-[#F2B400]'
                    : 'border border-dashed border-white/25 bg-white/6 text-white/45'
              }`}
            >
              {stamped ? (
                <Check className="h-5 w-5 stroke-[3]" />
              ) : isNext ? (
                <motion.span
                  animate={prefersReduced ? undefined : { scale: [1, 1.18, 1] }}
                  transition={{ duration: 1.6, repeat: Infinity }}
                  className="flex flex-col items-center leading-none"
                >
                  <Star className="h-3.5 w-3.5 fill-[#F2B400] text-[#F2B400]" />
                </motion.span>
              ) : (
                idx + 1
              )}
            </motion.div>
          );
        })}
      </div>

      {/* Status + ₹200+ Qualification Notice + Google Wallet Action */}
      <div className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-3">
        <p className="text-[11px] font-semibold text-white/80">
          {needsMoreForPass
            ? `Orders of ₹${minSubtotal}+ earn 1 Stamp & unlock your VIP Pass (this order is ₹${pendingOrderSubtotal}).`
            : pendingStampNotice
              ? `+1 VIP Stamp reserved for this ₹${pendingOrderSubtotal} order once Counter marks it Paid!`
              : completedVisits === 0
                ? `Place any ₹${minSubtotal}+ order to earn your first stamp & unlock the Google Wallet VIP Pass.`
                : `Lifetime verified ₹${minSubtotal}+ visits: ${completedVisits}`}
        </p>

        {canShowWallet && (
          <motion.a
            whileTap={{ scale: 0.96 }}
            href={loyalty.walletSaveUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-white px-4 text-xs font-extrabold text-[#17120F] shadow-lg transition hover:bg-[#F2B400]"
          >
            <Wallet className="h-4 w-4 text-[#A05D29]" />
            <span>Add to Google Wallet (VIP Pass)</span>
          </motion.a>
        )}
      </div>
    </motion.div>
  );
}
