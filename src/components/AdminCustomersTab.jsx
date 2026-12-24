import React, { useMemo, useState } from 'react';
import { Ban, Cake, ChevronDown, ChevronUp, MessageCircle, Repeat, Search, Users } from 'lucide-react';

function daysUntilBirthdayMmdd(mmdd) {
  const m = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(String(mmdd || '').trim());
  if (!m) return null;
  const now = new Date();
  const year = now.getFullYear();
  const todayMid = new Date(year, now.getMonth(), now.getDate()).getTime();
  let next = new Date(year, Number(m[1]) - 1, Number(m[2])).getTime();
  if (next < todayMid) {
    next = new Date(year + 1, Number(m[1]) - 1, Number(m[2])).getTime();
  }
  return Math.round((next - todayMid) / 86400000);
}

export default function AdminCustomersTab({
  customers = [],
  orders = [],
  savingKey,
  onRunAction,
}) {
  const [query, setQuery] = useState('');
  const [expandedSub, setExpandedSub] = useState('');

  const ordersBySub = useMemo(() => {
    const map = {};
    for (const ord of orders) {
      if (!ord.customer_sub) continue;
      if (!map[ord.customer_sub]) map[ord.customer_sub] = [];
      map[ord.customer_sub].push(ord);
    }
    return map;
  }, [orders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.phone || '').includes(q)
    );
  }, [customers, query]);

  const upcomingBirthdays = useMemo(
    () =>
      customers
        .filter((c) => c.birthday_opt_in && c.birthday_mmdd && !c.is_blocked)
        .map((c) => ({ ...c, daysAway: daysUntilBirthdayMmdd(c.birthday_mmdd) }))
        .filter((c) => c.daysAway !== null && c.daysAway <= 14)
        .sort((a, b) => a.daysAway - b.daysAway),
    [customers]
  );

  return (
    <div className="space-y-4">
      {upcomingBirthdays.length > 0 && (
        <section className="rounded-[24px] border border-[#F2B400]/50 bg-[#17120F] p-4 text-white shadow-lg">
          <div className="flex items-center gap-2">
            <Cake className="h-4 w-4 text-[#F2B400]" />
            <h3 className="font-display text-base uppercase text-[#F2B400]">
              Upcoming Customer Birthdays (Next 14 Days)
            </h3>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {upcomingBirthdays.map((b) => {
              const digits = String(b.phone || '').replace(/\D/g, '');
              const waPhone = digits.length === 10 ? `91${digits}` : digits;
              const msg = `Happy Early Birthday ${b.name}! Warm wishes from INDIAN BAKERY, Padmavathi Colony. Visit us anytime for fresh celebration cakes or custom cake orders!`;
              return (
                <div
                  key={b.sub}
                  className="flex items-center justify-between gap-2 rounded-[16px] bg-white/10 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-extrabold text-white">
                      {b.name} ·{' '}
                      <span className="text-[#F2B400]">
                        {b.daysAway === 0 ? 'TODAY!' : `In ${b.daysAway}d (${b.birthday_mmdd})`}
                      </span>
                    </p>
                    <p className="text-[11px] text-white/75">{b.phone || 'No phone saved'}</p>
                  </div>
                  {waPhone.length >= 12 && (
                    <a
                      href={`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-3 text-[11px] font-extrabold text-white"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>Send Wish</span>
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#665B54]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search customer by name, Gmail, or phone..."
          className="min-h-[46px] w-full rounded-full bg-white pr-4 pl-10 text-xs font-bold text-[#17120F] soft-card-shadow"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[24px] bg-white p-8 text-center soft-card-shadow">
          <Users className="mx-auto h-9 w-9 text-[#A05D29]" />
          <p className="mt-2 text-sm font-extrabold text-[#17120F]">No customer accounts yet</p>
          <p className="mt-1 text-xs text-[#665B54]">
            Verified Google customers appear here automatically when they sign in or place an order.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((c) => {
            const history = ordersBySub[c.sub] || [];
            const orderCount = Math.max(Number(c.orders_count || 0), history.length);
            const isRepeat = orderCount >= 2;
            const expanded = expandedSub === c.sub;

            return (
              <div key={c.sub} className="rounded-[22px] bg-white p-4 soft-card-shadow">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-extrabold text-[#17120F]">{c.name}</p>
                      {isRepeat && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F2B400] px-2 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                          <Repeat className="h-2.5 w-2.5" /> Repeat ({orderCount})
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-[#665B54]">{c.email}</p>
                    <p className="mt-1 text-xs font-bold text-[#17120F]">
                      {c.phone || 'No phone yet'} · {orderCount} order(s) · ₹{c.total_spent || 0}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={savingKey === c.sub}
                    onClick={() =>
                      onRunAction(
                        {
                          action: 'update_customer',
                          sub: c.sub,
                          isBlocked: !c.is_blocked,
                        },
                        `${c.name} ${!c.is_blocked ? 'blocked' : 'unblocked'}`,
                        {
                          label: 'Undo',
                          payload: {
                            action: 'update_customer',
                            sub: c.sub,
                            isBlocked: c.is_blocked,
                          },
                        },
                        c.sub
                      )
                    }
                    className={`inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-full px-3.5 text-xs font-extrabold ${
                      c.is_blocked ? 'bg-red-600 text-white' : 'bg-[#F6F2EB] text-red-700'
                    }`}
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>{c.is_blocked ? 'Blocked' : 'Block'}</span>
                  </button>
                </div>

                <input
                  type="text"
                  defaultValue={c.owner_note || ''}
                  key={`${c.sub}-${c.owner_note || ''}`}
                  placeholder="Private owner note (e.g. trusted regular, Padmavathi Colony)..."
                  onBlur={(e) => {
                    if (e.target.value !== (c.owner_note || '')) {
                      onRunAction(
                        { action: 'update_customer', sub: c.sub, ownerNote: e.target.value },
                        `Saved note for ${c.name}`,
                        null,
                        c.sub
                      );
                    }
                  }}
                  className="mt-3 min-h-[40px] w-full rounded-[12px] bg-[#F6F2EB] px-3 text-xs font-semibold text-[#17120F]"
                />

                {/* Order History Toggle */}
                <button
                  type="button"
                  onClick={() => setExpandedSub(expanded ? '' : c.sub)}
                  className="mt-2.5 flex w-full items-center justify-between rounded-[12px] bg-[#FAF8F4] px-3 py-2 text-xs font-bold text-[#665B54] hover:text-[#17120F]"
                >
                  <span>Order History ({history.length})</span>
                  {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {expanded && (
                  <div className="mt-2 space-y-1.5 rounded-[14px] bg-[#F6F2EB] p-3 text-xs">
                    {history.length === 0 ? (
                      <p className="text-[#665B54]">Signed in with Google — no completed orders yet.</p>
                    ) : (
                      history.slice(0, 6).map((ord) => (
                        <div key={ord.id} className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold">
                            {ord.id} · {ord.order_mode}
                          </span>
                          <span className="shrink-0 font-extrabold">
                            ₹{ord.subtotal} ({ord.order_status})
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
