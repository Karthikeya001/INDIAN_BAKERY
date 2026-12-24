import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  BarChart3,
  Check,
  CheckCircle2,
  ClipboardList,
  Lock,
  MapPin,
  MessageSquareWarning,
  Navigation,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  XCircle,
} from 'lucide-react';
import GoogleOneTap from './GoogleOneTap';
import { requestCustomerLocation } from '../utils/location';

const TABS = [
  { id: 'orders', label: 'Orders & UPI', icon: ClipboardList },
  { id: 'telemetry', label: 'Analytics', icon: BarChart3 },
  { id: 'menu', label: 'Menu & Stock', icon: ShoppingBag },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'feedback', label: 'Feedback', icon: MessageSquareWarning },
  { id: 'settings', label: 'Shop & GPS', icon: Settings },
];

export default function AdminDashboard({
  user,
  authMeta = { authConfigured: true, ownerConfigured: true },
  onAuthChange,
  onBackToStore,
  onRefreshStore,
}) {
  const [tab, setTab] = useState('orders');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [orderFilter, setOrderFilter] = useState('all');
  const [menuQuery, setMenuQuery] = useState('');
  const [custQuery, setCustQuery] = useState('');
  const [savingId, setSavingId] = useState('');
  const [settingsForm, setSettingsForm] = useState(null);
  const [saveToast, setSaveToast] = useState('');

  const flash = (msg) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(''), 2400);
  };

  const fetchSnapshot = async () => {
    setLoading(true);
    setErr('');
    try {
      const res = await fetch('/api/admin', { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json.error || `Error ${res.status}`);
        setData(null);
        return;
      }
      setData(json);
      if (json.settings) {
        setSettingsForm({
          manualOpenOverride: json.settings.manual_open_override || 'auto',
          deliveryEnabled: Boolean(json.settings.delivery_enabled),
          codRadiusKm: String(json.settings.cod_radius_km ?? 5),
          prepayRadiusKm: String(json.settings.prepay_radius_km ?? 15),
          shopLat: String(json.settings.shop_lat ?? 16.753488),
          shopLng: String(json.settings.shop_lng ?? 78.022172),
          upiId: json.settings.upi_id || '',
          upiName: json.settings.upi_name || 'INDIAN BAKERY',
          fssaiNumber: json.settings.fssai_number || '',
          customCakeAdvancePct: String(json.settings.custom_cake_advance_pct ?? 50),
        });
      }
    } catch {
      setErr('Network error loading Owner Console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.isOwner) {
      fetchSnapshot();
    } else {
      setLoading(false);
    }
  }, [user?.isOwner]);

  const runAction = async (payload, successMsg) => {
    const key = payload.orderId || payload.itemId || payload.sub || payload.feedbackId || 'settings';
    setSavingId(key);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json.error || 'Action failed');
        return;
      }
      if (successMsg) flash(successMsg);
      await fetchSnapshot();
      if (onRefreshStore) onRefreshStore();
    } catch {
      setErr('Network error saving change.');
    } finally {
      setSavingId('');
    }
  };

  const filteredOrders = useMemo(() => {
    const orders = data?.orders || [];
    if (orderFilter === 'pending_upi') {
      return orders.filter((o) => o.payment_status === 'pending_upi_verification');
    }
    if (orderFilter === 'active') {
      return orders.filter((o) => !['completed', 'cancelled'].includes(o.order_status));
    }
    if (orderFilter === 'custom_cake') {
      return orders.filter((o) => o.order_mode === 'Custom Cake');
    }
    return orders;
  }, [data, orderFilter]);

  const filteredMenu = useMemo(() => {
    const items = data?.menuItems || [];
    const q = menuQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q) ||
        i.id.toLowerCase().includes(q)
    );
  }, [data, menuQuery]);

  const filteredCustomers = useMemo(() => {
    const list = data?.customers || [];
    const q = custQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.phone || '').includes(q)
    );
  }, [data, custQuery]);

  const handleSwitchAccount = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // Ignore network errors on sign out
    }
    if (window.google?.accounts?.id) {
      window.google.accounts.id.disableAutoSelect();
    }
    onAuthChange(null);
  };

  // Owner Gate Screen (for non-signed-in or non-owner Google accounts)
  if (!user || !user.isOwner) {
    const missingClientId = !import.meta.env.VITE_GOOGLE_CLIENT_ID;
    return (
      <div className="min-h-screen bg-[#120D0A] px-4 py-12 text-white">
        <div className="mx-auto max-w-md rounded-[28px] border border-[#D1AE6E]/35 bg-[#1D1612] p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F2B400]/20 text-[#F2B400]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="font-display mt-3 text-2xl uppercase">Owner Console Protected</h1>
          <p className="mt-2 text-xs leading-relaxed text-white/75">
            {!authMeta.ownerConfigured
              ? 'OWNER_EMAIL is not configured in Vercel Environment Variables yet. Add your Gmail under Settings → Environment Variables → OWNER_EMAIL, then click Redeploy in Vercel.'
              : user
                ? `Signed in as ${user.email}, which does not match OWNER_EMAIL on the server.`
                : 'Sign in with the verified bakery owner Google account (OWNER_EMAIL) to view orders, UPI UTR verifications, stock, customers, and analytics.'}
          </p>

          {missingClientId && (
            <p className="mt-3 rounded-[14px] bg-red-500/20 px-3 py-2 text-[11px] font-semibold text-red-200">
              VITE_GOOGLE_CLIENT_ID was missing when Vercel built this site. Check Environment Variables and Redeploy.
            </p>
          )}

          {!authMeta.authConfigured && (
            <p className="mt-3 rounded-[14px] bg-red-500/20 px-3 py-2 text-[11px] font-semibold text-red-200">
              GOOGLE_CLIENT_ID or SESSION_SECRET is missing on the Vercel server.
            </p>
          )}

          <div className="mt-5 flex flex-col items-center gap-3">
            <GoogleOneTap user={user} onAuthChange={onAuthChange} promptEnabled={!user} />
            {user && (
              <button
                onClick={handleSwitchAccount}
                className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-[#F2B400] px-5 text-xs font-extrabold text-[#17120F] transition hover:brightness-105"
              >
                Sign Out &amp; Switch Google Account
              </button>
            )}
          </div>
          <button
            onClick={onBackToStore}
            className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-white/12 px-5 text-xs font-bold text-white hover:bg-white/20"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Customer Storefront</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--canvas)] pb-16 text-[var(--ink)]">
      {/* Top Owner Bar */}
      <header className="sticky top-0 z-30 border-b border-black/10 bg-[#17120F] px-4 py-3 text-white">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={onBackToStore}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/12 hover:bg-white/20"
              aria-label="Back to Storefront"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#F2B400]" />
                <span className="font-display text-lg uppercase">Indian Bakery · Owner Console</span>
              </div>
              <p className="text-[11px] text-white/70">Signed in as {user.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {saveToast && (
              <span className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                {saveToast}
              </span>
            )}
            <button
              onClick={fetchSnapshot}
              className="flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/14 px-3.5 text-xs font-bold hover:bg-white/22"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="no-scrollbar mx-auto mt-3 flex max-w-[1280px] gap-1.5 overflow-x-auto pb-0.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            const badge =
              t.id === 'orders' && data?.telemetry?.pendingUpiCount > 0
                ? data.telemetry.pendingUpiCount
                : null;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-bold transition ${
                  active ? 'bg-[#F2B400] text-[#17120F]' : 'bg-white/10 text-white/80 hover:bg-white/18'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
                {badge !== null && (
                  <span className="rounded-full bg-red-600 px-1.5 py-0.2 text-[10px] font-extrabold text-white">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 pt-5">
        {err && (
          <div className="mb-4 flex items-center gap-2 rounded-[18px] bg-red-500/15 px-4 py-3 text-xs font-bold text-red-700">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}

        {data && !data.supabaseConfigured && (
          <div className="mb-5 rounded-[22px] border border-amber-500/40 bg-amber-500/12 p-5 text-xs">
            <p className="font-bold text-amber-900">Supabase Database Not Connected Yet</p>
            <p className="mt-1 text-amber-800">
              Add <code>SUPABASE_URL</code> and <code>SUPABASE_SERVICE_ROLE_KEY</code> to Vercel
              Environment Variables and run <code>supabase_schema.sql</code> in Supabase SQL Editor.
            </p>
          </div>
        )}

        {/* TAB 1: ORDERS & UPI VERIFICATION */}
        {tab === 'orders' && data?.supabaseConfigured && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {[
                { id: 'all', label: `All Orders (${data.orders.length})` },
                {
                  id: 'pending_upi',
                  label: `Verify UPI UTR (${data.telemetry.pendingUpiCount})`,
                },
                { id: 'active', label: 'Active Kitchen' },
                { id: 'custom_cake', label: 'Custom Cakes' },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setOrderFilter(f.id)}
                  className={`min-h-[36px] rounded-full px-4 text-xs font-bold ${
                    orderFilter === f.id
                      ? 'bg-[#0E0C0E] text-white'
                      : 'bg-[var(--card)] text-[var(--ink)] soft-card-shadow'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="rounded-[22px] bg-[var(--card)] p-8 text-center text-sm font-semibold text-[var(--ink-muted)] soft-card-shadow">
                No orders match this filter yet.
              </div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {filteredOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="flex flex-col justify-between rounded-[24px] bg-[var(--card)] p-4 soft-card-shadow"
                  >
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-display text-lg">{ord.id}</span>
                            <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-bold">
                              {ord.order_mode}
                              {ord.table_number ? ` · ${ord.table_number}` : ''}
                            </span>
                            {ord.is_eggless_order && (
                              <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white uppercase">
                                ⚠️ 100% Eggless
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs font-bold">
                            {ord.customer_name} ·{' '}
                            <a
                              href={`tel:${ord.customer_phone}`}
                              className="text-[var(--accent)] underline"
                            >
                              {ord.customer_phone}
                            </a>
                          </p>
                          <p className="text-[11px] text-[var(--ink-muted)]">
                            {ord.customer_email} ·{' '}
                            {new Date(ord.created_at).toLocaleString('en-IN', {
                              timeZone: 'Asia/Kolkata',
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })}
                          </p>
                        </div>

                        <div className="text-right">
                          <span className="font-display text-2xl">₹{ord.subtotal}</span>
                          {ord.advance_due > 0 && ord.advance_due < ord.subtotal && (
                            <p className="text-[11px] font-bold text-emerald-700">
                              Advance: ₹{ord.advance_due}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Zone & Address Details */}
                      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-1 font-semibold">
                          <MapPin className="h-3 w-3 text-[var(--accent)]" />
                          {ord.distance_km !== null && ord.distance_km !== undefined
                            ? `${ord.distance_km} km (${ord.location_zone})`
                            : ord.location_zone}
                        </span>
                        {ord.pickup_date && (
                          <span className="rounded-full bg-amber-500/15 px-2.5 py-1 font-bold text-amber-800">
                            Slot: {ord.pickup_date} · {ord.pickup_slot}
                          </span>
                        )}
                      </div>

                      {ord.delivery_address && (
                        <p className="mt-2 rounded-[12px] bg-[var(--surface)] px-3 py-1.5 text-xs">
                          <strong>Address:</strong> {ord.delivery_address}
                        </p>
                      )}

                      {/* Line Items */}
                      <div className="mt-3 space-y-1 border-t border-black/8 pt-2.5 text-xs">
                        {Array.isArray(ord.items) &&
                          ord.items.map((it, idx) => (
                            <div key={idx} className="flex justify-between gap-2">
                              <span>
                                <strong>{it.qty}×</strong> {it.name} ({it.selectedSize},{' '}
                                {it.selectedVariant})
                                {it.personalNote ? ` — "${it.personalNote}"` : ''}
                              </span>
                              <span className="font-bold">₹{it.lineTotal}</span>
                            </div>
                          ))}
                        {ord.notes && (
                          <p className="pt-1 text-[11px] font-semibold text-amber-800">
                            Kitchen Note: {ord.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* UPI UTR Verification & Status Controls */}
                    <div className="mt-4 space-y-2.5 border-t border-black/8 pt-3">
                      {ord.payment_method === 'UPI_UTR' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[var(--surface)] p-2.5 text-xs">
                          <div>
                            <span className="font-bold uppercase">UPI UTR: </span>
                            <code className="font-extrabold tracking-wider">{ord.upi_utr}</code>
                            <span className="ml-2 font-bold">({ord.payment_status})</span>
                          </div>
                          {ord.payment_status === 'pending_upi_verification' && (
                            <div className="flex gap-1.5">
                              <button
                                disabled={savingId === ord.id}
                                onClick={() =>
                                  runAction(
                                    {
                                      action: 'update_order',
                                      orderId: ord.id,
                                      paymentStatus: 'paid',
                                      orderStatus: ord.order_status === 'new' ? 'accepted' : ord.order_status,
                                    },
                                    `UPI confirmed for ${ord.id}`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white"
                              >
                                <Check className="h-3 w-3" />
                                <span>Verify Paid</span>
                              </button>
                              <button
                                disabled={savingId === ord.id}
                                onClick={() =>
                                  runAction(
                                    {
                                      action: 'update_order',
                                      orderId: ord.id,
                                      paymentStatus: 'rejected',
                                      orderStatus: 'cancelled',
                                    },
                                    `Rejected UTR for ${ord.id}`
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 text-[11px] font-bold text-white"
                              >
                                <XCircle className="h-3 w-3" />
                                <span>Reject</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        {['new', 'accepted', 'preparing', 'ready', 'completed', 'cancelled'].map(
                          (st) => (
                            <button
                              key={st}
                              disabled={savingId === ord.id}
                              onClick={() =>
                                runAction(
                                  { action: 'update_order', orderId: ord.id, orderStatus: st },
                                  `${ord.id} marked ${st}`
                                )
                              }
                              className={`min-h-[32px] rounded-full px-3 text-[11px] font-bold capitalize transition ${
                                ord.order_status === st
                                  ? 'bg-[#0E0C0E] text-white'
                                  : 'bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {st}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: REAL TELEMETRY & ANALYTICS */}
        {tab === 'telemetry' && data?.telemetry && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Today's Orders", value: data.telemetry.todayOrdersCount },
                { label: "Today's Revenue", value: `₹${data.telemetry.todayRevenue}` },
                { label: 'UPI Pending Check', value: data.telemetry.pendingUpiCount },
                { label: 'Eggless Orders', value: data.telemetry.egglessCount },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
                  <p className="text-[11px] font-bold text-[var(--ink-muted)] uppercase">
                    {kpi.label}
                  </p>
                  <p className="font-display mt-1 text-3xl">{kpi.value}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-[22px] bg-[var(--card)] p-4 soft-card-shadow">
                <h3 className="text-xs font-extrabold uppercase">Top Ordered Items</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {data.telemetry.topSelling.length === 0 ? (
                    <p className="text-[var(--ink-muted)]">No order data yet.</p>
                  ) : (
                    data.telemetry.topSelling.map((t) => (
                      <div key={t.name} className="flex justify-between">
                        <span className="truncate font-semibold">{t.name}</span>
                        <span className="font-bold">{t.qty} sold</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-[22px] bg-[var(--card)] p-4 soft-card-shadow">
                <h3 className="text-xs font-extrabold uppercase">Table QR Scans (?table=)</h3>
                <div className="mt-3 space-y-2 text-xs">
                  {Object.keys(data.telemetry.qrTableCounts || {}).length === 0 ? (
                    <p className="text-[var(--ink-muted)]">Share links like ?table=1 on tables.</p>
                  ) : (
                    Object.entries(data.telemetry.qrTableCounts).map(([tbl, cnt]) => (
                      <div key={tbl} className="flex justify-between">
                        <span className="font-semibold">Table {tbl}</span>
                        <span className="font-bold">{cnt} scans</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="rounded-[22px] bg-[var(--card)] p-4 soft-card-shadow">
                <h3 className="text-xs font-extrabold uppercase">Funnel & Payment Mix</h3>
                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span>COD vs UPI Prepay</span>
                    <strong>
                      {data.telemetry.codCount} / {data.telemetry.prepaidCount}
                    </strong>
                  </div>
                  {Object.entries(data.telemetry.eventCounts || {}).map(([ev, cnt]) => (
                    <div key={ev} className="flex justify-between">
                      <span className="capitalize">{ev.replace(/_/g, ' ')}</span>
                      <strong>{cnt}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: FULL MENU STOCK & PRICES */}
        {tab === 'menu' && data?.menuItems && (
          <div className="space-y-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                type="search"
                value={menuQuery}
                onChange={(e) => setMenuQuery(e.target.value)}
                placeholder="Search any dish, cake, jar, pizza..."
                className="min-h-[44px] w-full rounded-full bg-[var(--card)] pr-4 pl-10 text-xs font-semibold soft-card-shadow"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredMenu.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-[18px] bg-[var(--card)] p-3.5 soft-card-shadow"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-extrabold">{item.name}</p>
                    <p className="text-[11px] text-[var(--ink-muted)]">{item.category}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="number"
                        defaultValue={item.price}
                        min={10}
                        max={25000}
                        aria-label={`Price for ${item.name}`}
                        onBlur={(e) => {
                          const next = Number(e.target.value);
                          if (Number.isInteger(next) && next !== item.price) {
                            runAction(
                              { action: 'update_menu_item', itemId: item.id, price: next },
                              `Updated ${item.name} to ₹${next}`
                            );
                          }
                        }}
                        className="w-20 rounded-lg bg-[var(--surface)] px-2 py-1 text-xs font-bold"
                      />
                      <button
                        onClick={() =>
                          runAction(
                            {
                              action: 'update_menu_item',
                              itemId: item.id,
                              bestseller: !item.bestseller,
                            },
                            `Toggled bestseller on ${item.name}`
                          )
                        }
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                          item.bestseller ? 'bg-[#F2B400] text-[#17120F]' : 'bg-[var(--surface)]'
                        }`}
                      >
                        {item.bestseller ? '★ Popular' : 'Standard'}
                      </button>
                    </div>
                  </div>

                  <button
                    disabled={savingId === item.id}
                    onClick={() =>
                      runAction(
                        {
                          action: 'update_menu_item',
                          itemId: item.id,
                          inStock: !item.in_stock,
                        },
                        `${item.name} marked ${!item.in_stock ? 'In Stock' : 'Sold Out'}`
                      )
                    }
                    className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-bold text-white ${
                      item.in_stock ? 'bg-emerald-600' : 'bg-red-600'
                    }`}
                  >
                    {item.in_stock ? 'In Stock' : 'Sold Out'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: CUSTOMERS & BLOCKLIST */}
        {tab === 'customers' && data?.customers && (
          <div className="space-y-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                type="search"
                value={custQuery}
                onChange={(e) => setCustQuery(e.target.value)}
                placeholder="Search customer by name, email, or phone..."
                className="min-h-[44px] w-full rounded-full bg-[var(--card)] pr-4 pl-10 text-xs font-semibold soft-card-shadow"
              />
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {filteredCustomers.map((c) => (
                <div
                  key={c.sub}
                  className="rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{c.name}</p>
                      <p className="truncate text-xs text-[var(--ink-muted)]">{c.email}</p>
                      <p className="mt-1 text-xs font-semibold">
                        Phone: {c.phone || 'Not ordered yet'} · Orders: {c.orders_count} · Total: ₹
                        {c.total_spent}
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        runAction(
                          {
                            action: 'update_customer',
                            sub: c.sub,
                            isBlocked: !c.is_blocked,
                          },
                          `${c.name} ${!c.is_blocked ? 'blocked' : 'unblocked'}`
                        )
                      }
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full px-3 text-xs font-bold ${
                        c.is_blocked ? 'bg-red-600 text-white' : 'bg-[var(--surface)] text-red-700'
                      }`}
                    >
                      <Ban className="h-3.5 w-3.5" />
                      <span>{c.is_blocked ? 'Blocked' : 'Block'}</span>
                    </button>
                  </div>

                  <input
                    type="text"
                    defaultValue={c.owner_note || ''}
                    placeholder="Private owner note (e.g. hostel address / trusted regular)..."
                    onBlur={(e) => {
                      if (e.target.value !== (c.owner_note || '')) {
                        runAction(
                          { action: 'update_customer', sub: c.sub, ownerNote: e.target.value },
                          'Saved customer note'
                        );
                      }
                    }}
                    className="mt-3 min-h-[38px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: PRIVATE FEEDBACK */}
        {tab === 'feedback' && data?.feedback && (
          <div className="grid gap-3 md:grid-cols-2">
            {data.feedback.length === 0 ? (
              <div className="rounded-[20px] bg-[var(--card)] p-6 text-sm text-[var(--ink-muted)]">
                No private customer notes received yet.
              </div>
            ) : (
              data.feedback.map((fb) => (
                <div key={fb.id} className="rounded-[20px] bg-[var(--card)] p-4 soft-card-shadow">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-[11px] font-bold">
                        {fb.rating} ★ · {fb.category}
                      </span>
                      <p className="mt-1.5 text-xs font-bold">
                        {fb.customer_name} {fb.customer_email ? `(${fb.customer_email})` : ''}
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        runAction(
                          { action: 'resolve_feedback', feedbackId: fb.id, resolved: !fb.resolved },
                          fb.resolved ? 'Reopened feedback' : 'Marked resolved'
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold ${
                        fb.resolved ? 'bg-emerald-600 text-white' : 'bg-[var(--surface)]'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{fb.resolved ? 'Resolved' : 'Mark Resolved'}</span>
                    </button>
                  </div>
                  <p className="mt-2.5 rounded-[12px] bg-[var(--surface)] p-3 text-xs leading-relaxed">
                    {fb.message}
                  </p>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB 6: SHOP, GPS ZONES & UPI SETTINGS */}
        {tab === 'settings' && settingsForm && (
          <div className="max-w-2xl space-y-4 rounded-[24px] bg-[var(--card)] p-5 soft-card-shadow">
            <h2 className="font-display text-xl uppercase">Store Hours, GPS Radius & UPI ID</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-bold">Counter Open Override</label>
                <select
                  value={settingsForm.manualOpenOverride}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, manualOpenOverride: e.target.value }))
                  }
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                >
                  <option value="auto">Automatic (10 AM – 12 AM IST)</option>
                  <option value="open">Force Open Now</option>
                  <option value="closed">Force Closed (Holiday / Busy)</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() =>
                    setSettingsForm((s) => ({ ...s, deliveryEnabled: !s.deliveryEnabled }))
                  }
                  className={`min-h-[42px] w-full rounded-[12px] text-xs font-bold text-white ${
                    settingsForm.deliveryEnabled ? 'bg-emerald-600' : 'bg-red-600'
                  }`}
                >
                  {settingsForm.deliveryEnabled ? 'Delivery Enabled (8AM–9PM)' : 'Delivery Paused'}
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">COD Radius (km)</label>
                <input
                  type="number"
                  step="0.5"
                  value={settingsForm.codRadiusKm}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, codRadiusKm: e.target.value }))}
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">Max Prepay Delivery Radius (km)</label>
                <input
                  type="number"
                  step="0.5"
                  value={settingsForm.prepayRadiusKm}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, prepayRadiusKm: e.target.value }))
                  }
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">Verified Shop UPI ID</label>
                <input
                  type="text"
                  value={settingsForm.upiId}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, upiId: e.target.value }))}
                  placeholder="e.g. indianbakers@ybl"
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">UPI Merchant Display Name</label>
                <input
                  type="text"
                  value={settingsForm.upiName}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, upiName: e.target.value }))}
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">Custom Cake Advance (%)</label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={settingsForm.customCakeAdvancePct}
                  onChange={(e) =>
                    setSettingsForm((s) => ({ ...s, customCakeAdvancePct: e.target.value }))
                  }
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">FSSAI Registration Number</label>
                <input
                  type="text"
                  value={settingsForm.fssaiNumber}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, fssaiNumber: e.target.value }))}
                  placeholder="14-digit FSSAI number"
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">Shop Latitude</label>
                <input
                  type="number"
                  step="0.000001"
                  value={settingsForm.shopLat}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, shopLat: e.target.value }))}
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold">Shop Longitude</label>
                <input
                  type="number"
                  step="0.000001"
                  value={settingsForm.shopLng}
                  onChange={(e) => setSettingsForm((s) => ({ ...s, shopLng: e.target.value }))}
                  className="min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-xs font-bold"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    const pos = await requestCustomerLocation();
                    setSettingsForm((s) => ({
                      ...s,
                      shopLat: String(pos.lat),
                      shopLng: String(pos.lng),
                    }));
                    flash(`Updated pin to ${pos.lat}, ${pos.lng}`);
                  } catch (e) {
                    setErr(e.message);
                  }
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 text-xs font-bold"
              >
                <Navigation className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Use My Current GPS as Shop Pin</span>
              </button>

              <button
                type="button"
                disabled={savingId === 'settings'}
                onClick={() =>
                  runAction(
                    {
                      action: 'update_settings',
                      manualOpenOverride: settingsForm.manualOpenOverride,
                      deliveryEnabled: settingsForm.deliveryEnabled,
                      codRadiusKm: Number(settingsForm.codRadiusKm),
                      prepayRadiusKm: Number(settingsForm.prepayRadiusKm),
                      shopLat: Number(settingsForm.shopLat),
                      shopLng: Number(settingsForm.shopLng),
                      upiId: settingsForm.upiId,
                      upiName: settingsForm.upiName,
                      fssaiNumber: settingsForm.fssaiNumber,
                      customCakeAdvancePct: Number(settingsForm.customCakeAdvancePct),
                    },
                    'Store settings saved!'
                  )
                }
                className="min-h-[42px] rounded-full bg-[#0E0C0E] px-6 text-xs font-bold text-white"
              >
                Save All Settings
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
