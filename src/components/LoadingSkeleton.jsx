import React from 'react';

export default function LoadingSkeleton() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-5 pb-28">
      {/* Top nav skeleton */}
      <div className="mb-6 flex items-center justify-between">
        <div className="skeleton-shimmer h-9 w-44 rounded-full" />
        <div className="hidden gap-3 lg:flex">
          <div className="skeleton-shimmer h-10 w-24 rounded-full" />
          <div className="skeleton-shimmer h-10 w-24 rounded-full" />
          <div className="skeleton-shimmer h-10 w-24 rounded-full" />
        </div>
        <div className="skeleton-shimmer h-10 w-28 rounded-full" />
      </div>

      {/* Hero split skeleton */}
      <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
        <div className="skeleton-shimmer h-[420px] rounded-[32px] lg:col-span-6 lg:h-[520px]" />
        <div className="space-y-4 lg:col-span-6">
          <div className="skeleton-shimmer h-7 w-40 rounded-full" />
          <div className="skeleton-shimmer h-14 w-4/5 rounded-[20px]" />
          <div className="skeleton-shimmer h-20 w-full rounded-[20px]" />
          <div className="skeleton-shimmer h-16 w-full rounded-[20px]" />
          <div className="flex gap-3">
            <div className="skeleton-shimmer h-12 flex-1 rounded-full" />
            <div className="skeleton-shimmer h-12 flex-1 rounded-full" />
          </div>
        </div>
      </div>

      {/* Browse grid skeleton */}
      <div className="mt-10 flex gap-3 overflow-hidden">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="skeleton-shimmer h-11 w-32 shrink-0 rounded-full" />
        ))}
      </div>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="skeleton-shimmer h-72 rounded-[20px]" />
        ))}
      </div>
    </div>
  );
}
