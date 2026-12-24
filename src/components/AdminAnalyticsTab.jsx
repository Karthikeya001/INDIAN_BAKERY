import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { BarChart3, Flame, QrCode, TrendingUp } from 'lucide-react';
import { EASE_OUT } from '../utils/motion';
import RollingNumber from './RollingNumber';

export default function AdminAnalyticsTab({ telemetry }) {
  const prefersReduced = useReducedMotion();
  const [metric, setMetric] = useState('revenue'); // 'revenue' | 'orders'

  const salesByDay = telemetry?.salesByDay || [];
  const salesByHour = telemetry?.salesByHour || [];
  const topSelling = telemetry?.topSelling || [];
  const qrTableCounts = telemetry?.qrTableCounts || {};
  const eventCounts = telemetry?.eventCounts || {};

  const codCount = Number(telemetry?.codCount || 0);
  const prepaidCount = Number(telemetry?.prepaidCount || 0);
  const payTotal = Math.max(1, codCount + prepaidCount);
  const codPct = codCount + prepaidCount === 0 ? 0 : Math.round((codCount / payTotal) * 100);

  const maxDayVal = Math.max(
    1,
    ...salesByDay.map((d) => (metric === 'revenue' ? d.revenue : d.orders))
  );
  const maxHourVal = Math.max(
    1,
    ...salesByHour.map((h) => (metric === 'revenue' ? h.revenue : h.orders))
  );
  const maxTopQty = Math.max(1, ...topSelling.map((t) => t.qty));

  const hasAnySales = salesByDay.some((d) => d.orders > 0);

  return (
    <div className="space-y-5">
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[20px] bg-white p-4 soft-card-shadow">
          <p className="text-[11px] font-extrabold text-[#665B54] uppercase">Today&apos;s Orders</p>
          <p className="font-display mt-1.5 text-3xl text-[#17120F]">
            <RollingNumber value={Number(telemetry?.todayOrdersCount || 0)} prefix="" />
          </p>
        </div>
        <div className="rounded-[20px] bg-white p-4 soft-card-shadow">
          <p className="text-[11px] font-extrabold text-[#665B54] uppercase">Today&apos;s Revenue</p>
          <p className="font-display mt-1.5 text-3xl text-[#17120F]">
            <RollingNumber value={Number(telemetry?.todayRevenue || 0)} />
          </p>
        </div>
        <div className="rounded-[20px] bg-white p-4 soft-card-shadow">
          <p className="text-[11px] font-extrabold text-[#665B54] uppercase">COD Orders</p>
          <p className="font-display mt-1.5 text-3xl text-[#17120F]">
            <RollingNumber value={codCount} prefix="" />
          </p>
        </div>
        <div className="rounded-[20px] bg-white p-4 soft-card-shadow">
          <p className="text-[11px] font-extrabold text-[#665B54] uppercase">UPI Prepaid</p>
          <p className="font-display mt-1.5 text-3xl text-emerald-700">
            <RollingNumber value={prepaidCount} prefix="" />
          </p>
        </div>
      </div>

      {/* Daily & Hourly Charts Card */}
      <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-extrabold text-[#A05D29] uppercase">IST Sales Trends</p>
            <h3 className="font-display text-xl uppercase text-[#17120F]">
              Sales by Day &amp; Peak Hours
            </h3>
          </div>

          <div className="flex rounded-full bg-[#F6F2EB] p-1">
            {[
              { id: 'revenue', label: 'Revenue (₹)' },
              { id: 'orders', label: 'Order Count' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetric(m.id)}
                className={`min-h-[34px] rounded-full px-3.5 text-xs font-extrabold transition ${
                  metric === m.id ? 'bg-[#17120F] text-[#F2B400]' : 'text-[#665B54]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {!hasAnySales ? (
          <div className="mt-4 rounded-[18px] bg-[#F6F2EB] p-6 text-center">
            <BarChart3 className="mx-auto h-8 w-8 text-[#A05D29]" />
            <p className="mt-2 text-sm font-extrabold text-[#17120F]">No sales recorded yet</p>
            <p className="mt-1 text-xs text-[#665B54]">
              Your last 7 days and peak hours will plot here automatically from real orders.
            </p>
          </div>
        ) : (
          <div className="mt-5 grid gap-6 lg:grid-cols-2">
            {/* 7-Day Bars */}
            <div>
              <p className="mb-3 flex items-center gap-1.5 text-xs font-extrabold text-[#665B54] uppercase">
                <TrendingUp className="h-3.5 w-3.5 text-[#A05D29]" />
                Last 7 Days (IST)
              </p>
              <div className="flex h-40 items-end gap-2 rounded-[18px] bg-[#FAF8F4] p-3">
                {salesByDay.map((d) => {
                  const val = metric === 'revenue' ? d.revenue : d.orders;
                  const pct = Math.max(val > 0 ? 10 : 3, Math.round((val / maxDayVal) * 100));
                  return (
                    <div key={d.dayKey} className="flex flex-1 flex-col items-center gap-1.5">
                      <span className="text-[10px] font-extrabold text-[#17120F]">
                        {val > 0 ? (metric === 'revenue' ? `₹${val}` : val) : '0'}
                      </span>
                      <div className="flex h-24 w-full items-end justify-center">
                        <motion.div
                          initial={prefersReduced ? false : { height: 0 }}
                          animate={{ height: `${pct}%` }}
                          transition={{ duration: 0.3, ease: EASE_OUT }}
                          className={`w-full max-w-[32px] rounded-t-lg ${
                            val > 0 ? 'bg-[#17120F]' : 'bg-black/10'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] font-bold text-[#665B54]">{d.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Hourly Peak Bars */}
            <div>
              <p className="mb-3 flex items-center gap-1.5 text-xs font-extrabold text-[#665B54] uppercase">
                <Flame className="h-3.5 w-3.5 text-orange-600" />
                By Counter Hour (8 AM – 11 PM)
              </p>
              <div className="no-scrollbar flex h-40 items-end gap-1.5 overflow-x-auto rounded-[18px] bg-[#FAF8F4] p-3">
                {salesByHour.map((h) => {
                  const val = metric === 'revenue' ? h.revenue : h.orders;
                  const pct = Math.max(val > 0 ? 12 : 3, Math.round((val / maxHourVal) * 100));
                  return (
                    <div
                      key={h.hour}
                      className="flex min-w-[24px] flex-1 flex-col items-center gap-1.5"
                    >
                      <span className="text-[9px] font-extrabold text-[#17120F]">
                        {val > 0 ? val : ''}
                      </span>
                      <div className="flex h-24 w-full items-end justify-center">
                        <motion.div
                          initial={prefersReduced ? false : { height: 0 }}
                          animate={{ height: `${pct}%` }}
                          transition={{ duration: 0.3, ease: EASE_OUT }}
                          className={`w-full rounded-t-md ${
                            val > 0 ? 'bg-[#F2B400]' : 'bg-black/10'
                          }`}
                        />
                      </div>
                      <span className="text-[9px] font-bold text-[#665B54]">{h.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Bottom 3 Cards: Top Items + Table QR + COD vs UPI & Funnel */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-[22px] bg-white p-4 soft-card-shadow">
          <h3 className="text-xs font-extrabold text-[#17120F] uppercase">Top Ordered Items</h3>
          <div className="mt-3 space-y-2.5 text-xs">
            {topSelling.length === 0 ? (
              <p className="text-[#665B54]">No completed or active item sales yet.</p>
            ) : (
              topSelling.map((t) => (
                <div key={t.name}>
                  <div className="flex justify-between font-bold">
                    <span className="truncate">{t.name}</span>
                    <span>{t.qty}</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#F6F2EB]">
                    <div
                      className="h-full rounded-full bg-[#17120F]"
                      style={{ width: `${Math.round((t.qty / maxTopQty) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-[22px] bg-white p-4 soft-card-shadow">
          <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-[#17120F] uppercase">
            <QrCode className="h-3.5 w-3.5 text-[#A05D29]" />
            <span>Table QR Scans (?table=)</span>
          </h3>
          <div className="mt-3 space-y-2 text-xs">
            {Object.keys(qrTableCounts).length === 0 ? (
              <p className="text-[#665B54]">
                No table QR scans yet. Print QR links ending in <code>?table=1</code>,{' '}
                <code>?table=2</code>.
              </p>
            ) : (
              Object.entries(qrTableCounts).map(([tbl, cnt]) => (
                <div key={tbl} className="flex items-center justify-between rounded-lg bg-[#F6F2EB] px-3 py-1.5">
                  <span className="font-bold">Table {tbl}</span>
                  <span className="font-extrabold">{cnt} scans</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-[22px] bg-white p-4 soft-card-shadow">
          <h3 className="text-xs font-extrabold text-[#17120F] uppercase">Payment Mix &amp; Funnel</h3>
          <div className="mt-3">
            <div className="flex justify-between text-xs font-bold">
              <span>COD ({codCount})</span>
              <span>UPI ({prepaidCount})</span>
            </div>
            <div className="mt-1.5 flex h-3 overflow-hidden rounded-full bg-[#F6F2EB]">
              <div className="bg-[#17120F]" style={{ width: `${codPct}%` }} />
              <div
                className="bg-emerald-600"
                style={{ width: `${codCount + prepaidCount === 0 ? 0 : 100 - codPct}%` }}
              />
            </div>
          </div>

          <div className="mt-4 space-y-1.5 border-t border-black/8 pt-3 text-xs">
            {Object.keys(eventCounts).length === 0 ? (
              <p className="text-[#665B54]">Waiting for storefront visitor events.</p>
            ) : (
              Object.entries(eventCounts).map(([ev, cnt]) => (
                <div key={ev} className="flex justify-between">
                  <span className="capitalize text-[#665B54]">{ev.replace(/_/g, ' ')}</span>
                  <strong className="text-[#17120F]">{cnt}</strong>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
