import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bell,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  IndianRupee,
  Lock,
  MessageCircle,
  Power,
  QrCode,
  RefreshCw,
  Send,
  Settings,
  ShoppingBag,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import { getConfirmableNewOrders } from '../utils/counterAlerts';
import { registerAppServiceWorker, subscribeDevicePush } from '../utils/pwaInstall';
import { playOrderChime, unlockOrderChime } from '../utils/sound';
import AdminMenuTab from './AdminMenuTab';
import AdminOrdersTab from './AdminOrdersTab';
import AdminSettingsTab from './AdminSettingsTab';
import GoogleOneTap from './GoogleOneTap';
import LiveTableFloorBoard from './LiveTableFloorBoard';
import PwaInstallGuideModal from './PwaInstallGuideModal';
import TableQrGalleryModal from './TableQrGalleryModal';

export default function OwnerPwa({
  user,
  authMeta = { authConfigured: true, ownerConfigured: true },
  onAuthChange,
  onBackToStore,
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [needsFreshAuth, setNeedsFreshAuth] = useState(false);
  const [tab, setTab] = useState('overview'); // 'overview' | 'orders' | 'menu' | 'settings'
  const [orderFilter, setOrderFilter] = useState('all');
  const [savingId, setSavingId] = useState('');
  const [settingsForm, setSettingsForm] = useState(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [lastSyncAt, setLastSyncAt] = useState('');

  // Closing summary state
  const [closingRes, setClosingRes] = useState(null);
  const [closingBusy, setClosingBusy] = useState(false);

  // Push notifications & install guide
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushMsg, setPushMsg] = useState('');
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [installOpen, setInstallOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const prevNewOrderCountRef = useRef(0);

  const isOwner = Boolean(user?.isOwner);
  const confirmableNewOrders = useMemo(
    () => getConfirmableNewOrders(data?.orders || []),
    [data?.orders]
  );

  useEffect(() => {
    const count = confirmableNewOrders.length;
    if (count > prevNewOrderCountRef.current) {
      playOrderChime();
    }
    prevNewOrderCountRef.current = count;
  }, [confirmableNewOrders]);

  const fetchSnapshot = async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setErr('');
    }
    try {
      const res = await fetch('/api/admin', { credentials: 'include', cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setIsOffline(true);
        if (!silent) setErr(json.error || `Server error ${res.status}`);
        return;
      }
      setIsOffline(false);
      setLastSyncAt(new Date().toISOString());
      setData(json);
      if (!silent && json.settings) {
        setSettingsForm({
          shopName: json.settings.shop_name || 'INDIAN BAKERY',
          shopTagline: json.settings.shop_tagline || '',
          heroHeadline: json.settings.hero_headline || '',
          shopAddress: json.settings.shop_address || '',
          shortAddress: json.settings.short_address || '',
          hoursCounter: json.settings.hours_counter || '10:00 AM – 12:00 AM (Mon – Sun)',
          hoursDelivery: json.settings.hours_delivery || '10:00 AM – 9:00 PM (15 km UPI delivery)',
          whatsappNumber: json.settings.whatsapp_number || '919666669169',
          phoneDisplay: json.settings.phone_display || '096666 69169',
          manualOpenOverride: json.settings.manual_open_override || 'auto',
          deliveryEnabled: false,
          codRadiusKm: String(json.settings.cod_radius_km ?? 0.5),
          prepayRadiusKm: String(json.settings.prepay_radius_km ?? 15),
          shopLat: String(json.settings.shop_lat ?? 16.753488),
          shopLng: String(json.settings.shop_lng ?? 78.022172),
          upiId: json.settings.upi_id || '',
          upiName: json.settings.upi_name || 'INDIAN BAKERY',
          fssaiNumber: json.settings.fssai_number || '',
          customCakeAdvancePct: String(json.settings.custom_cake_advance_pct ?? 50),
          loyaltyEnabled: Boolean(json.settings.loyalty_enabled),
          loyaltyTargetVisits: String(json.settings.loyalty_target_visits ?? 5),
          loyaltyRewardText:
            json.settings.loyalty_reward_text || 'Free Pastry of your choice at the Counter',
          googleReviewUrl: json.settings.google_review_url || '',
          googleReviewHeadline:
            json.settings.google_review_headline ||
            'Loved our bakes at Indian Bakery? Scan to share an honest Google Review!',
        });
      }
    } catch {
      setIsOffline(true);
      if (!silent) setErr('Network error connecting to Owner Control.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    registerAppServiceWorker({ swPath: '/owner-sw.js', scope: '/owner' }).then((reg) => {
      reg?.pushManager?.getSubscription().then((s) => {
        if (s) setPushSubscribed(true);
      });
    });

    const onPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      if (isOwner) fetchSnapshot({ silent: true });
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [isOwner]);

  useEffect(() => {
    if (!isOwner) {
      setLoading(false);
      return undefined;
    }
    fetchSnapshot();
    const pollId = setInterval(() => {
      if (document.visibilityState === 'visible') fetchSnapshot({ silent: true });
    }, 10000);
    const onUnlockAudio = () => {
      unlockOrderChime();
    };
    window.addEventListener('pointerdown', onUnlockAudio, { passive: true });
    return () => {
      clearInterval(pollId);
      window.removeEventListener('pointerdown', onUnlockAudio);
    };
  }, [isOwner]);

  const runAction = async (payload, successMsg, _undo, customKey) => {
    setSavingId(customKey || payload.orderId || payload.itemId || 'owner');
    setErr('');
    setSaveNotice('');
    setNeedsFreshAuth(false);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.requiresFreshAuth) {
          setNeedsFreshAuth(true);
          setErr('SECURITY CHECK: Re-verify your Google sign-in below (within 5 minutes) to change WhatsApp, Phone, or UPI ID.');
          if (window.google?.accounts?.id) {
            window.google.accounts.id.prompt();
          }
        } else {
          setErr(json.error || 'Owner action failed on server.');
        }
        return false;
      }
      await fetchSnapshot();
      setSaveNotice(successMsg || 'Saved changes live!');
      setTimeout(() => setSaveNotice(''), 3200);
      return true;
    } catch {
      setErr('Network error saving change.');
      return false;
    } finally {
      setSavingId('');
    }
  };

  const handleSendClosingSummary = async () => {
    if (closingBusy) return;
    setClosingBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'send_closing_summary' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json.error || 'Could not generate closing summary.');
        return;
      }
      setClosingRes(json);
      await fetchSnapshot({ silent: true });
    } catch {
      setErr('Network error generating closing summary.');
    } finally {
      setClosingBusy(false);
    }
  };

  const problems = useMemo(() => {
    const list = [];
    for (const al of data?.ownerAlerts || []) {
      list.push({
        id: `al-${al.id}`,
        severity: 'high',
        title: al.title,
        detail: al.detail,
        actionLabel: 'Acknowledge',
        onAction: () => runAction({ action: 'acknowledge_alert', alertId: al.id }),
      });
    }
    const pendingUpi = data?.telemetry?.pendingUpiCount || 0;
    if (pendingUpi > 0) {
      list.push({
        id: 'upi-pending',
        severity: 'medium',
        title: `${pendingUpi} UPI payment(s) awaiting bank verification`,
        detail: 'Check bank app and match UTR before cooking.',
        actionLabel: 'Open Orders',
        onAction: () => setTab('orders'),
      });
    }
    const refundDue = data?.telemetry?.refundDueCount || 0;
    if (refundDue > 0) {
      list.push({
        id: 'refund-due',
        severity: 'high',
        title: `${refundDue} cancelled paid order(s) need refund`,
        detail: 'Send UPI refund to customer and verify record.',
        actionLabel: 'Review',
        onAction: () => setTab('orders'),
      });
    }
    const unresolvedFb = (data?.feedback || []).filter((f) => !f.resolved).length;
    if (unresolvedFb > 0) {
      list.push({
        id: 'fb-unresolved',
        severity: 'low',
        title: `${unresolvedFb} private customer feedback message(s)`,
        detail: 'Tap to inspect and resolve in Full Console.',
        actionLabel: 'Full Console',
        onAction: () => {
          window.location.href = '/admin';
        },
      });
    }
    return list;
  }, [data]);

  if (!user || !isOwner) {
    return (
      <div className="min-h-screen bg-[#120D0A] px-4 py-12 text-white">
        <div className="mx-auto max-w-md rounded-[28px] border border-[#F2B400]/35 bg-[#1D1612] p-6 text-center shadow-2xl">
          <img
            src="/icons/owner-192.png"
            alt="IB Owner"
            className="mx-auto h-16 w-16 rounded-2xl shadow-lg"
          />
          <h1 className="font-display mt-3 text-2xl uppercase">IB Owner App</h1>
          <p className="mt-2 text-xs leading-relaxed text-white/80">
            {!authMeta.ownerConfigured
              ? 'Server OWNER_EMAIL is missing.'
              : user?.isStaff
                ? `Signed in as Staff (${user.email}). Owner controls are restricted to the Owner account.`
                : user
                  ? `Signed in as ${user.email}, which is not the Owner account.`
                  : 'Sign in with the Bakery Owner Google account to control shop status, menu, settings, and money received.'}
          </p>
          <div className="mt-5 flex flex-col items-center gap-3">
            <GoogleOneTap user={user} onAuthChange={onAuthChange} promptEnabled={!user} />
            {user?.isStaff && (
              <a
                href="/counter"
                className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-emerald-600 px-5 text-xs font-extrabold text-white"
              >
                Open IB Counter App (/counter)
              </a>
            )}
            {user && (
              <button
                type="button"
                onClick={async () => {
                  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
                  onAuthChange(null);
                }}
                className="min-h-[42px] rounded-full bg-[#F2B400] px-5 text-xs font-extrabold text-[#17120F]"
              >
                Switch Google Account
              </button>
            )}
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex min-h-[42px] items-center gap-1.5 text-xs font-bold text-white/75 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Customer Storefront</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const shopManualOpen = data?.settings?.manual_open_override !== 'closed';
  const loyaltyOn = Boolean(data?.settings?.loyalty_enabled);
  const waSummaryUrl = closingRes?.summary?.whatsappText
    ? `https://wa.me/${String(data?.settings?.whatsapp_number || '919666669169').replace(/\D/g, '')}?text=${encodeURIComponent(closingRes.summary.whatsappText)}`
    : '';

  return (
    <div className="min-h-screen bg-[#F6F2EB] pb-20 text-[#17120F]">
      <header className="sticky top-0 z-30 bg-[#17120F] px-3 py-3 text-white shadow-lg sm:px-5">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <img
              src="/icons/owner-192.png"
              alt="IB Owner"
              className="h-10 w-10 rounded-xl ring-1 ring-[#F2B400]/40"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg uppercase leading-none">IB Owner</h1>
                <span className="rounded-full bg-[#F2B400] px-2 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                  Owner Only
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-white/70">
                {lastSyncAt
                  ? `Synced ${new Date(lastSyncAt).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : 'Syncing...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-white/15 px-3 text-[11px] font-extrabold text-[#F2B400] hover:bg-white/25"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>All QRs ({Array.isArray(data?.settings?.saved_table_qrs) ? data.settings.saved_table_qrs.length : 0})</span>
            </button>
            <a
              href="/counter"
              className="inline-flex min-h-[38px] items-center rounded-full bg-emerald-600 px-3 text-[11px] font-extrabold text-white"
            >
              Counter App
            </a>

            <button
              type="button"
              onClick={async () => {
                const res = await subscribeDevicePush({
                  swPath: '/owner-sw.js',
                  scope: '/owner',
                  appKind: 'owner',
                  publicVapidKey: data?.pushMeta?.publicKey || import.meta.env.VITE_VAPID_PUBLIC_KEY || '',
                });
                if (res.ok) {
                  setPushSubscribed(true);
                  setPushMsg('Owner push alerts enabled on this phone!');
                } else {
                  setPushMsg(res.error);
                }
              }}
              className={`inline-flex min-h-[38px] items-center gap-1 rounded-full px-3 text-[11px] font-extrabold ${
                pushSubscribed ? 'bg-emerald-600 text-white' : 'bg-white/15 text-white'
              }`}
            >
              {pushSubscribed ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
              <span>{pushSubscribed ? 'Push ON' : 'Push Alerts'}</span>
            </button>

            <button
              type="button"
              onClick={() => setInstallOpen(true)}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-white px-3 text-[11px] font-extrabold text-[#17120F]"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Install App</span>
            </button>

            <button
              type="button"
              onClick={() => fetchSnapshot()}
              aria-label="Sync Owner Console"
              className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-white/15 text-white"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="no-scrollbar mx-auto mt-3 flex max-w-5xl gap-1.5 overflow-x-auto">
          {[
            { id: 'overview', label: 'Home & Summary' },
            { id: 'orders', label: `Orders (${data?.telemetry?.pendingUpiCount || 0} UPI)` },
            { id: 'menu', label: 'Menu & Prices' },
            { id: 'settings', label: 'Settings & Backup' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[40px] shrink-0 rounded-full px-4 text-xs font-extrabold ${
                tab === t.id ? 'bg-[#F2B400] text-[#17120F]' : 'bg-white/12 text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-3 pt-4 sm:px-5">
        {isOffline && (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-red-600 px-5 py-4 text-white shadow-xl"
          >
            <div className="flex items-start gap-3">
              <WifiOff className="mt-0.5 h-6 w-6 shrink-0" />
              <div>
                <p className="font-display text-xl uppercase">Offline · Live Updates Paused</p>
                <p className="mt-0.5 text-xs font-bold">
                  Last update:{' '}
                  {lastSyncAt
                    ? new Date(lastSyncAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
                    : 'Not synced yet'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => fetchSnapshot()}
              className="min-h-[42px] rounded-full bg-white px-4 text-xs font-extrabold text-red-700"
            >
              Retry
            </button>
          </div>
        )}

        {pushMsg && (
          <div className="mb-3 flex items-center justify-between rounded-[16px] bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900 ring-1 ring-emerald-200">
            <span>{pushMsg}</span>
            <button type="button" onClick={() => setPushMsg('')} className="underline">
              OK
            </button>
          </div>
        )}

        {saveNotice && (
          <div
            role="status"
            className="mb-3 flex items-center justify-between gap-3 rounded-[18px] bg-emerald-600 px-4 py-3 text-xs font-extrabold text-white shadow"
          >
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4" />
              {saveNotice}
            </span>
            <button type="button" onClick={() => setSaveNotice('')} className="underline">
              OK
            </button>
          </div>
        )}

        {err && (
          <div
            role="alert"
            className="mb-4 space-y-2.5 rounded-[18px] bg-red-50 px-4 py-3.5 text-xs text-red-900 ring-1 ring-red-300"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-extrabold">{err}</span>
              <button
                type="button"
                onClick={() => {
                  setErr('');
                  setNeedsFreshAuth(false);
                }}
                className="shrink-0 font-extrabold underline"
              >
                Dismiss
              </button>
            </div>
            {needsFreshAuth && (
              <div className="flex flex-wrap items-center gap-3 rounded-[14px] bg-white p-3 ring-1 ring-red-200">
                <span className="font-bold text-[#17120F]">
                  Your login is over 5 minutes old. Tap Google Sign-In below once to unlock WhatsApp, Phone &amp; UPI changes (your typed edits are kept!):
                </span>
                <GoogleOneTap
                  user={null}
                  reauthMode={true}
                  promptEnabled={false}
                  onAuthChange={(nextUser) => {
                    onAuthChange(nextUser);
                    setErr('');
                    setNeedsFreshAuth(false);
                    setSaveNotice('Google account verified! Now tap Save below to push your changes live.');
                  }}
                />
              </div>
            )}
          </div>
        )}

        {confirmableNewOrders.length > 0 && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[22px] border-2 border-[#F2B400] bg-[#17120F] px-5 py-3.5 text-white shadow-xl"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 animate-pulse items-center justify-center rounded-full bg-[#F2B400] text-[#17120F]">
                <BellRing className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold tracking-widest text-[#F2B400] uppercase">
                  New Customer Order Live ({confirmableNewOrders.length})
                </p>
                <p className="truncate text-xs font-extrabold">
                  Token #{String(confirmableNewOrders[0].id || '').slice(-4)} ·{' '}
                  {confirmableNewOrders[0].table_number || confirmableNewOrders[0].order_mode} ·{' '}
                  {confirmableNewOrders[0].customer_name} · ₹{confirmableNewOrders[0].subtotal}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setTab('orders');
                setOrderFilter('all');
              }}
              className="min-h-[38px] rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F]"
            >
              View Order →
            </button>
          </div>
        )}

        {tab === 'overview' && data && (
          <div className="space-y-4">
            {/* 0. LIVE 4-TABLE VISUAL FLOOR SCREEN */}
            <LiveTableFloorBoard
              orders={data.orders || []}
              savedTableQrs={data.settings?.saved_table_qrs || []}
              savingKey={savingId}
              allowQuickActions={true}
              onRunAction={(payload) => runAction(payload, 'Updated table order')}
              onSelectOrder={() => {
                setTab('orders');
                setOrderFilter('all');
              }}
            />

            {/* 1. TODAY'S MONEY RECEIVED */}
            <section className="rounded-[26px] bg-[#17120F] p-5 text-white shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-bold text-[#F2B400] uppercase">
                    <IndianRupee className="h-3.5 w-3.5" />
                    Today&apos;s Money Received
                  </p>
                  <p className="font-display mt-1 text-4xl text-white sm:text-5xl">
                    ₹{data.telemetry?.todayRevenue || 0}
                  </p>
                  <p className="mt-1 text-xs text-white/75">
                    {data.telemetry?.todayOrdersCount || 0} paid/active orders today · Verified money only
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-center text-xs">
                  <div className="rounded-[16px] bg-white/10 px-4 py-2.5">
                    <p className="font-display text-2xl text-[#F2B400]">
                      {data.telemetry?.pendingUpiCount || 0}
                    </p>
                    <p className="text-[11px] text-white/75">Pending UPI</p>
                  </div>
                  <div className="rounded-[16px] bg-white/10 px-4 py-2.5">
                    <p className="font-display text-2xl text-red-400">
                      {data.telemetry?.refundDueCount || 0}
                    </p>
                    <p className="text-[11px] text-white/75">Refund Due</p>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. SHOP ON/OFF + DELIVERY ON/OFF */}
            <section className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-center justify-between rounded-[22px] bg-white p-4 shadow-sm">
                <div className="flex items-center gap-3">
                  <span
                    className={`flex h-11 w-11 items-center justify-center rounded-full ${
                      shopManualOpen ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
                    }`}
                  >
                    <Power className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-sm font-extrabold">
                      Shop is {shopManualOpen ? 'OPEN' : 'CLOSED'}
                    </p>
                    <p className="text-[11px] text-[#665B54]">
                      {shopManualOpen
                        ? data.settings?.manual_open_override === 'open'
                          ? 'Forced Open — taking counter orders anytime'
                          : 'Auto Hours — open 10:00 AM to 12:00 AM'
                        : 'Paused — customers cannot place new orders'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={Boolean(savingId)}
                  onClick={() =>
                    runAction(
                      {
                        action: 'update_settings',
                        manualOpenOverride: shopManualOpen ? 'closed' : 'auto',
                      },
                      shopManualOpen ? 'Shop paused for customers now' : 'Shop opened (Auto Hours)'
                    )
                  }
                  className={`min-h-[44px] rounded-full px-4 text-xs font-extrabold ${
                    shopManualOpen
                      ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  {savingId ? 'Saving...' : shopManualOpen ? 'Close Shop' : 'Open Shop'}
                </button>
              </div>

              <div className="flex items-center justify-between rounded-[22px] bg-white p-4 shadow-sm">
                <div className="flex items-center gap-3">
                  <span
                    className={`flex h-11 w-11 items-center justify-center rounded-full ${
                      loyaltyOn ? 'bg-emerald-600 text-white' : 'bg-[#E5DFD5] text-[#17120F]'
                    }`}
                  >
                    <Award className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-sm font-extrabold">
                      Loyalty Card: {loyaltyOn ? 'ON (Live)' : 'OFF'}
                    </p>
                    <p className="text-[11px] text-[#665B54]">
                      {loyaltyOn
                        ? 'Customers see Stamps & Google Wallet pass'
                        : 'Hidden from customers · Tap Turn ON to enable'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={Boolean(savingId)}
                  onClick={() =>
                    runAction(
                      {
                        action: 'update_settings',
                        loyaltyEnabled: !loyaltyOn,
                      },
                      loyaltyOn ? 'Loyalty Card turned OFF' : 'Loyalty Card turned ON live!'
                    )
                  }
                  className={`min-h-[44px] rounded-full px-4 text-xs font-extrabold ${
                    loyaltyOn
                      ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  {savingId ? 'Saving...' : loyaltyOn ? 'Turn OFF' : 'Turn ON'}
                </button>
              </div>
            </section>

            {/* 3. PROBLEMS NEEDING ATTENTION */}
            <section className="rounded-[24px] bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl uppercase">
                  Problems Needing Attention ({problems.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('menu')}
                  className="inline-flex items-center gap-1 text-xs font-extrabold text-[#A05D29] hover:underline"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  <span>Menu</span>
                </button>
              </div>
              {problems.length === 0 ? (
                <div className="mt-3 flex items-center gap-2 rounded-[16px] bg-emerald-50 p-3.5 text-xs font-bold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>Everything looks healthy — zero urgent issues right now.</span>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {problems.map((p) => (
                    <div
                      key={p.id}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-[16px] p-3 text-xs ${
                        p.severity === 'high'
                          ? 'bg-red-50 text-red-950 ring-1 ring-red-200'
                          : 'bg-[#FFFBEB] text-[#17120F] ring-1 ring-[#F2B400]/50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-extrabold">{p.title}</p>
                        <p className="text-[11px] opacity-80">{p.detail}</p>
                      </div>
                      <button
                        type="button"
                        onClick={p.onAction}
                        className="min-h-[38px] shrink-0 rounded-full bg-[#17120F] px-3.5 text-[11px] font-extrabold text-[#F2B400]"
                      >
                        {p.actionLabel}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 4. ONE CLOSING SUMMARY AT CLOSING TIME */}
            <section className="rounded-[24px] bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#A05D29] uppercase">
                    <ClipboardCheck className="h-4 w-4" />
                    End-of-Day Closing Report
                  </p>
                  <h2 className="font-display mt-0.5 text-xl uppercase">
                    Send One Summary at Closing Time
                  </h2>
                  <p className="mt-1 text-xs text-[#665B54]">
                    {data.closingSummaryStatus?.alreadySentToday
                      ? `Already sent today (${data.closingSummaryStatus.lastSentDate}).`
                      : 'Tap at closing time to compile today’s verified cash & UPI summary (once per day).'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={closingBusy}
                  onClick={handleSendClosingSummary}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-full bg-[#17120F] px-5 text-xs font-extrabold text-[#F2B400] shadow disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span>
                    {closingBusy
                      ? 'Building Summary...'
                      : data.closingSummaryStatus?.alreadySentToday
                        ? 'View Today’s Summary'
                        : 'Send Closing Summary'}
                  </span>
                </button>
              </div>

              {closingRes?.summary && (
                <div className="mt-4 rounded-[18px] bg-[#F6F2EB] p-4 text-xs">
                  <p className="font-extrabold text-[#17120F]">
                    {closingRes.alreadySentToday
                      ? `Already sent for ${closingRes.summary.istDate} (not duplicated)`
                      : `Closing summary logged & pushed for ${closingRes.summary.istDate}`}
                  </p>
                  <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-[#4B423D]">
                    {closingRes.summary.whatsappText}
                  </pre>
                  {waSummaryUrl && (
                    <a
                      href={waSummaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-emerald-600 px-4 text-xs font-extrabold text-white"
                    >
                      <MessageCircle className="h-4 w-4" />
                      <span>Send Summary to WhatsApp</span>
                    </a>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {tab === 'orders' && data && (
          <AdminOrdersTab
            orders={data.orders || []}
            isOwner={true}
            pendingUpiCount={data.telemetry?.pendingUpiCount || 0}
            orderFilter={orderFilter}
            setOrderFilter={setOrderFilter}
            savingKey={savingId}
            soundEnabled={false}
            onToggleSound={() => {}}
            onTestSound={() => {}}
            highlightedOrderIds={{}}
            onRunAction={runAction}
          />
        )}

        {tab === 'menu' && data && (
          <AdminMenuTab
            menuItems={data.menuItems || []}
            isOwner={true}
            savingKey={savingId}
            onRunAction={runAction}
          />
        )}

        {tab === 'settings' && settingsForm && (
          <AdminSettingsTab
            settingsForm={settingsForm}
            setSettingsForm={setSettingsForm}
            savedSettings={data?.settings || {}}
            orders={data?.orders || []}
            staffMembers={data?.staffMembers || []}
            ownerEmail={user?.email || ''}
            savingKey={savingId}
            onRunAction={runAction}
            onRefreshStoreData={() => fetchSnapshot({ silent: true })}
            onOpenAllQrs={() => setQrModalOpen(true)}
            onError={(m) => setErr(m)}
            saveError={err}
            requiresFreshAuth={needsFreshAuth}
            onClearError={() => {
              setErr('');
              setNeedsFreshAuth(false);
            }}
            onAuthChange={(nextUser) => {
              onAuthChange(nextUser);
              setErr('');
              setNeedsFreshAuth(false);
            }}
          />
        )}
      </main>

      {qrModalOpen && (
        <TableQrGalleryModal
          savedTableQrs={Array.isArray(data?.settings?.saved_table_qrs) ? data.settings.saved_table_qrs : []}
          tableQrEpoch={Number(data?.settings?.table_qr_epoch || 1)}
          shopName={data?.settings?.shop_name || 'INDIAN BAKERY'}
          isOwner={true}
          onGenerateMore={async (count) => {
            const res = await fetch('/api/admin', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ action: 'generate_table_qrs', tableCount: count }),
            });
            const json = await res.json().catch(() => ({}));
            if (res.ok) {
              await fetchSnapshot({ silent: true });
              return { ok: true, addedCount: json.addedCount || 0 };
            }
            return { ok: false, error: json.error };
          }}
          onClearAll={async () => {
            const res = await fetch('/api/admin', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ action: 'clear_table_qrs' }),
            });
            const json = await res.json().catch(() => ({}));
            if (res.ok) {
              await fetchSnapshot({ silent: true });
              return { ok: true };
            }
            return { ok: false, error: json.error };
          }}
          onClose={() => setQrModalOpen(false)}
        />
      )}

      {installOpen && (
        <PwaInstallGuideModal
          appName="IB Owner"
          appRoute="/owner"
          deferredPrompt={deferredPrompt}
          onTriggerNativeInstall={async () => {
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            await deferredPrompt.userChoice.catch(() => {});
            setDeferredPrompt(null);
            setInstallOpen(false);
          }}
          onClose={() => setInstallOpen(false)}
        />
      )}
    </div>
  );
}
