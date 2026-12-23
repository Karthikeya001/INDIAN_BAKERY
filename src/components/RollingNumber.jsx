import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { EASE_OUT } from '../utils/motion';

/**
 * Animates only the changing digits vertically (350ms) when a price or count updates.
 */
export default function RollingNumber({ value, prefix = '₹', className = '' }) {
  const prefersReduced = useReducedMotion();
  const formatted = Number(value || 0).toLocaleString('en-IN');
  const chars = (prefix + formatted).split('');

  if (prefersReduced) {
    return <span className={className}>{prefix + formatted}</span>;
  }

  return (
    <span className={`inline-flex items-baseline overflow-hidden ${className}`} aria-label={`${prefix}${formatted}`}>
      {chars.map((char, idx) => {
        const isDigit = /\d/.test(char);
        if (!isDigit) {
          return (
            <span key={`sep-${idx}-${char}`} className="inline-block">
              {char}
            </span>
          );
        }
        return (
          <span
            key={`pos-${chars.length - idx}`}
            className="relative inline-flex h-[1.08em] w-[0.62em] justify-center overflow-hidden"
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={char}
                initial={{ y: '100%', opacity: 0 }}
                animate={{ y: '0%', opacity: 1 }}
                exit={{ y: '-100%', opacity: 0 }}
                transition={{ duration: 0.35, ease: EASE_OUT }}
                className="inline-block tabular-nums"
              >
                {char}
              </motion.span>
            </AnimatePresence>
          </span>
        );
      })}
    </span>
  );
}
