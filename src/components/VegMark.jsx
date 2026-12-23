import React from 'react';

/**
 * Standard Indian FSSAI Veg (green dot in square) / Non-Veg (red-brown triangle in square) mark.
 */
export default function VegMark({ veg = true, showLabel = false, egglessOption = false }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        title={veg ? 'Vegetarian' : 'Non-Vegetarian'}
        aria-label={veg ? 'Vegetarian' : 'Non-Vegetarian'}
        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-white ${
          veg ? 'border-emerald-700' : 'border-red-700'
        }`}
      >
        {veg ? (
          <span className="h-2 w-2 rounded-full bg-emerald-700" />
        ) : (
          <span
            className="h-0 w-0 border-x-[4px] border-b-[7px] border-x-transparent border-b-red-700"
            style={{ transform: 'translateY(-0.5px)' }}
          />
        )}
      </span>
      {showLabel && (
        <span className="text-[11px] font-bold text-[var(--ink-muted)]">
          {veg ? 'Veg' : 'Non-Veg'}
        </span>
      )}
      {egglessOption && (
        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
          Eggless Ready
        </span>
      )}
    </span>
  );
}
