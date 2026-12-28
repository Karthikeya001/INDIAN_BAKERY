import React, { useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ChefHat,
  Clock,
  IndianRupee,
  Maximize2,
  Minimize2,
  PackageCheck,
  ShoppingBag,
  Users,
  UtensilsCrossed,
} from 'lucide-react';

function normalizeTableKey(raw = '') {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'COUNTER') return 'COUNTER';
  const digits = s.replace(/[^0-9]/g, '');
  if (digits) return `TABLE_${digits}`;
  return s.replace(/^TABLE\s*/i, 'TABLE_');
}

function formatTableTitle(key) {
  if (key.startsWith('TABLE_')) return `Table ${key.slice(6)}`;
  return key;
}

export default function LiveTableFloorBoard({
  orders = [],
  savedTableQrs = [],
  savingKey = '',
  allowQuickActions = false,
  onRunAction,
  onSelectOrder,
}) {
  const [fullScreen, setFullScreen] = useState(false);

  const tableKeys = useMemo(() => {
    const keys = new Set(['TABLE_1', 'TABLE_2', 'TABLE_3', 'TABLE_4']);
    if (Array.isArray(savedTableQrs)) {
      for (const q of savedTableQrs) {
        const nk = normalizeTableKey(q?.code || q?.label || '');
        if (nk && nk !== 'COUNTER') keys.add(nk);
      }
    }
    for (const o of orders) {
      if (['new', 'accepted', 'preparing', 'ready'].includes(o.order_status)) {
        const nk = normalizeTableKey(o.table_number);
        if (nk && nk !== 'COUNTER') keys.add(nk);
      }
    }
    return Array.from(keys).sort((a, b) => {
      const na = parseInt(a.replace(/\D/g, ''), 10) || 999;
      const nb = parseInt(b.replace(/\D/g, ''), 10) || 999;
      return na - nb || a.localeCompare(b);
    });
  }, [savedTableQrs, orders]);

  const nowMs = Date.now();
  const tableCards = useMemo(() => {
    return tableKeys.map((key) => {
      const tableOrders = orders.filter(
        (o) => o && o.order_status !== 'cancelled' && normalizeTableKey(o.table_number) === key
      );
      const activeOrders = tableOrders.filter((o) =>
        ['new', 'accepted', 'preparing', 'ready'].includes(o.order_status)
      );
      const recentPaidCompleted = tableOrders.find((o) => {
        if (o.order_status !== 'completed' || o.payment_status !== 'paid') return false;
        const ts = new Date(o.created_at).getTime();
        return Number.isFinite(ts) && nowMs - ts < 30 * 60 * 1000;
      });

      const primary = activeOrders[0] || null;
      const allPaid =
        activeOrders.length > 0 && activeOrders.every((o) => o.payment_status === 'paid');
      const anyNew = activeOrders.some((o) => o.order_status === 'new');
      const anyReady = activeOrders.some((o) => o.order_status === 'ready');
      const totalAmt = activeOrders.reduce((sum, o) => sum + Number(o.subtotal || 0), 0);
      const totalGuests = activeOrders.reduce(
        (maxG, o) => Math.max(maxG, Number(o.guest_count || 1)),
        0
      );

      let state = 'free'; // 'free' | 'new' | 'occupied' | 'ready' | 'settled'
      if (anyNew) state = 'new';
      else if (anyReady) state = 'ready';
      else if (activeOrders.length > 0) state = 'occupied';
      else if (recentPaidCompleted) state = 'settled';

      return {
        key,
        title: formatTableTitle(key),
        activeOrders,
        primary,
        recentPaidCompleted,
        allPaid,
        totalAmt,
        totalGuests,
        state,
      };
    });
  }, [tableKeys, orders, nowMs]);

  const counterPickups = useMemo(
    () =>
      orders.filter(
        (o) =>
          o &&
          ['new', 'accepted', 'preparing', 'ready'].includes(o.order_status) &&
          (!o.table_number || normalizeTableKey(o.table_number) === 'COUNTER')
      ),
    [orders]
  );

  const occupiedCount = tableCards.filter((t) => ['new', 'occupied', 'ready'].includes(t.state)).length;
  const paidTableCount = tableCards.filter(
    (t) => (t.activeOrders.length > 0 && t.allPaid) || t.state === 'settled'
  ).length;

  const wrapperCls = fullScreen
    ? 'fixed inset-0 z-50 overflow-y-auto bg-[#0F0B09] p-4 text-white sm:p-6'
    : 'rounded-[28px] bg-[#17120F] p-4 text-white shadow-xl sm:p-6';

  return (
    <section className={wrapperCls} aria-label="Live Tables Floor Screen">
      <div className="mx-auto max-w-6xl">
        {/* Top Floor Screen Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/12 pb-3.5">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
              <UtensilsCrossed className="h-3.5 w-3.5" />
              <span>Live Bakery Table Floor Screen</span>
            </p>
            <h2 className="font-display mt-0.5 text-xl uppercase sm:text-2xl">
              {occupiedCount} Seated / Occupied · {paidTableCount} Paid · {tableCards.length - occupiedCount} Open
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-3 py-1 text-[11px] font-extrabold text-emerald-300 ring-1 ring-emerald-400/40">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Live Auto-Sync
            </span>
            <button
              type="button"
              onClick={() => setFullScreen((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/12 px-3.5 text-xs font-extrabold text-white hover:bg-white/22"
            >
              {fullScreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              <span>{fullScreen ? 'Exit Full Screen' : 'Full Screen Floor'}</span>
            </button>
          </div>
        </div>

        {/* 4-Table (or all tables) Visual Grid */}
        <div
          className={`mt-4 grid gap-3 ${
            fullScreen ? 'sm:grid-cols-2 lg:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
          }`}
        >
          {tableCards.map((t) => {
            const ord = t.primary || t.recentPaidCompleted;
            const shortToken = ord ? String(ord.id || '').slice(-4) : '';
            const itemsSummary = ord?.items?.length
              ? ord.items.map((it) => `${it.qty}× ${it.name}`).join(', ')
              : '';
            const minsAgo = ord?.created_at
              ? Math.max(0, Math.round((nowMs - new Date(ord.created_at).getTime()) / 60000))
              : 0;

            let cardStyle = 'border border-white/15 bg-white/6 text-white';
            let statusBadge = { text: 'FREE · OPEN', cls: 'bg-white/15 text-white/80' };
            if (t.state === 'new') {
              cardStyle = 'border-2 border-[#F2B400] bg-[#2D1F08] text-white ring-4 ring-[#F2B400]/25';
              statusBadge = { text: 'SEATED · NEW ORDER!', cls: 'bg-[#F2B400] text-[#17120F] animate-pulse' };
            } else if (t.state === 'ready') {
              cardStyle = 'border-2 border-emerald-400 bg-emerald-950/75 text-white';
              statusBadge = { text: 'SEATED · READY NOW', cls: 'bg-emerald-500 text-white' };
            } else if (t.state === 'occupied') {
              cardStyle = 'border-2 border-sky-400/70 bg-slate-900/90 text-white';
              statusBadge = { text: 'SEATED · OCCUPIED', cls: 'bg-sky-500 text-white' };
            } else if (t.state === 'settled') {
              cardStyle = 'border border-emerald-500/45 bg-emerald-950/40 text-white';
              statusBadge = { text: 'RECENTLY PAID ✓', cls: 'bg-emerald-600/90 text-white' };
            }

            const isPaid = ord?.payment_status === 'paid';
            const isUtrPending = ord?.payment_status === 'pending_upi_verification';
            const isBusy = Boolean(ord && savingKey === ord.id);

            return (
              <div
                key={t.key}
                className={`flex flex-col justify-between rounded-[22px] p-4 transition ${cardStyle}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-2xl leading-none uppercase text-[#F2B400]">
                        {t.title}
                      </h3>
                      {t.totalGuests > 0 && t.state !== 'settled' && (
                        <p className="mt-1 inline-flex items-center gap-1 text-xs font-extrabold text-white/85">
                          <Users className="h-3.5 w-3.5 text-[#F2B400]" />
                          <span>{t.totalGuests} {t.totalGuests === 1 ? 'Person' : 'People'} Seated</span>
                        </p>
                      )}
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase ${statusBadge.cls}`}>
                      {statusBadge.text}
                    </span>
                  </div>

                  {ord ? (
                    <div className="mt-3 space-y-2 rounded-[16px] bg-black/30 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-lg tracking-wider text-white">
                          #{shortToken}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                            isPaid
                              ? 'bg-emerald-500 text-white'
                              : isUtrPending
                                ? 'bg-[#F2B400] text-[#17120F]'
                                : 'bg-red-500/85 text-white'
                          }`}
                        >
                          {isPaid ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" />
                              <span>PAID ₹{ord.subtotal} ✓</span>
                            </>
                          ) : isUtrPending ? (
                            <span>CHECK UTR · ₹{ord.subtotal}</span>
                          ) : (
                            <>
                              <IndianRupee className="h-3 w-3" />
                              <span>DUE ₹{ord.subtotal}</span>
                            </>
                          )}
                        </span>
                      </div>

                      <p className="truncate font-bold text-white/95">{ord.customer_name}</p>
                      <p className="line-clamp-2 text-[11px] leading-snug text-white/75">
                        {itemsSummary}
                      </p>
                      <p className="flex items-center gap-1 text-[10px] font-semibold text-white/55">
                        <Clock className="h-3 w-3" />
                        <span>
                          {minsAgo === 0 ? 'Just now' : `${minsAgo}m ago`} · Step:{' '}
                          <strong className="uppercase text-white/85">{ord.order_status}</strong>
                        </span>
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 rounded-[16px] border border-dashed border-white/15 p-4 text-center text-xs text-white/55">
                      <UtensilsCrossed className="mx-auto h-5 w-5 opacity-60" />
                      <p className="mt-1 font-bold">Ready for Guests</p>
                    </div>
                  )}
                </div>

                {/* Quick Table Actions on Counter Screen */}
                {ord && t.state !== 'settled' && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {allowQuickActions && onRunAction && ord.order_status === 'new' && ord.payment_status !== 'awaiting_upi_payment' && (ord.payment_method !== 'UPI_UTR' || isPaid) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          onRunAction({ action: 'update_order', orderId: ord.id, status: 'accepted' })
                        }
                        className="flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full bg-emerald-500 px-3 text-[11px] font-extrabold text-white"
                      >
                        <BellRing className="h-3.5 w-3.5" />
                        <span>Confirm</span>
                      </button>
                    )}

                    {allowQuickActions && onRunAction && !isPaid && ord.payment_method !== 'UPI_UTR' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          onRunAction({
                            action: 'record_cash_payment',
                            orderId: ord.id,
                            enteredAmount: Number(ord.subtotal || 0),
                          })
                        }
                        className="flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full bg-[#F2B400] px-3 text-[11px] font-extrabold text-[#17120F]"
                      >
                        <IndianRupee className="h-3.5 w-3.5" />
                        <span>Cash Paid ₹{ord.subtotal}</span>
                      </button>
                    )}

                    {allowQuickActions && onRunAction && (ord.order_status === 'accepted' || ord.order_status === 'preparing') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          onRunAction({ action: 'update_order', orderId: ord.id, status: 'ready' })
                        }
                        className="flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full bg-sky-500 px-3 text-[11px] font-extrabold text-white"
                      >
                        <ChefHat className="h-3.5 w-3.5" />
                        <span>Ready</span>
                      </button>
                    )}

                    {allowQuickActions && onRunAction && ord.order_status === 'ready' && isPaid && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          onRunAction({ action: 'update_order', orderId: ord.id, status: 'completed' })
                        }
                        className="flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-full bg-emerald-600 px-3 text-[11px] font-extrabold text-white"
                      >
                        <PackageCheck className="h-3.5 w-3.5" />
                        <span>Complete</span>
                      </button>
                    )}

                    {onSelectOrder && (
                      <button
                        type="button"
                        onClick={() => onSelectOrder(ord)}
                        className="min-h-[36px] rounded-full bg-white/12 px-3 text-[11px] font-extrabold text-white hover:bg-white/22"
                      >
                        View
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Counter Pickup / Takeaway Lane Summary */}
        {counterPickups.length > 0 && (
          <div className="mt-4 rounded-[20px] border border-white/12 bg-white/8 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#F2B400] uppercase">
                <ShoppingBag className="h-3.5 w-3.5" />
                <span>Counter Pickup / Takeaway Queue ({counterPickups.length})</span>
              </p>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {counterPickups.map((o) => {
                const tok = String(o.id || '').slice(-4);
                const paid = o.payment_status === 'paid';
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => onSelectOrder && onSelectOrder(o)}
                    className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-extrabold transition ${
                      o.order_status === 'new'
                        ? 'bg-[#F2B400] text-[#17120F]'
                        : paid
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    <span>#{tok}</span>
                    <span>{o.customer_name}</span>
                    <span>₹{o.subtotal}</span>
                    <span className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] uppercase">
                      {paid ? 'PAID ✓' : o.order_status}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
