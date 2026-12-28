import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Check,
  ClipboardList,
  History,
  Home,
  Loader2,
  Lock,
  MessageSquareWarning,
  QrCode,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Tag,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import GoogleOneTap from './GoogleOneTap';
import AdminHomeTab from './AdminHomeTab';
import AdminOrdersTab from './AdminOrdersTab';
import AdminMenuTab from './AdminMenuTab';
import AdminOffersTab from './AdminOffersTab';
import AdminCustomersTab from './AdminCustomersTab';
import AdminFeedbackTab from './AdminFeedbackTab';
import AdminAnalyticsTab from './AdminAnalyticsTab';
import AdminSettingsTab from './AdminSettingsTab';
import AdminActivityDrawer from './AdminActivityDrawer';
import AdminPhonePreview from './AdminPhonePreview';
import TableQrGalleryModal from './TableQrGalleryModal';
import { getConfirmableNewOrders } from '../utils/counterAlerts';
import { EASE_OUT } from '../utils/motion';
import { playOrderChime, unlockOrderChime } from '../utils/sound';

const TABS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'orders', label: 'Orders & UPI', icon: ClipboardList },
  { id: 'menu', label: 'Menu & Stock', icon: ShoppingBag },
  { id: 'offers', label: 'Offers', icon: Tag },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'feedback', label: 'Feedback', icon: MessageSquareWarning },
  { id: 'telemetry', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Shop & GPS', icon: Settings },
];

export default function AdminDashboard({
  user,
  authMeta = { authConfigured: true, ownerConfigured: true },
  onAuthChange,
  onBackToStore,
  onRefreshStore,
}) {
  const prefersReduced = useReducedMotion();
  const [tab, setTab] = useState('home');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [needsFreshAuth, setNeedsFreshAuth] = useState(false);
  const [orderFilter, setOrderFilter] = useState('all');
  const [savingId, setSavingId] = useState('');
  const [settingsForm, setSettingsForm] = useState(null);
  const [saveState, setSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'failed'
  const [saveMessage, setSaveMessage] = useState('');
  const [undoEntry, setUndoEntry] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [highlightedOrderIds, setHighlightedOrderIds] = useState({});
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [offlineReason, setOfflineReason] = useState('');
  const [lastSyncAt, setLastSyncAt] = useState('');
  const saveTimerRef = useRef(null);
  const undoTimerRef = useRef(null);
  const seenOrderIdsRef = useRef(null);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const showSaved = (msg) => {
    setSaveState('saved');
    setSaveMessage(msg || 'Saved');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      setSaveState('idle');
      setSaveMessage('');
    }, 2800);
  };

  const queueUndo = (undoConfig) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    if (!undoConfig) {
      setUndoEntry(null);
      return;
    }
    setUndoEntry(undoConfig);
    undoTimerRef.current = setTimeout(() => {
      setUndoEntry(null);
    }, 6500);
  };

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
        setOfflineReason(json.error || `Server error ${res.status}`);
        if (!silent) {
          setErr(json.error || `Error ${res.status}`);
          setData(null);
        }
        return;
      }
      setIsOffline(false);
      setOfflineReason('');
      setLastSyncAt(new Date().toISOString());

      // Detect newly arrived orders after initial snapshot for chime + card highlight
      const incomingOrders = json.orders || [];
      if (seenOrderIdsRef.current === null) {
        seenOrderIdsRef.current = new Set(incomingOrders.map((o) => o.id));
      } else {
        const freshIds = incomingOrders
          .filter((o) => !seenOrderIdsRef.current.has(o.id))
          .map((o) => o.id);
        for (const o of incomingOrders) seenOrderIdsRef.current.add(o.id);

        if (freshIds.length > 0) {
          setHighlightedOrderIds((prev) => {
            const next = { ...prev };
            for (const id of freshIds) next[id] = true;
            return next;
          });
          setTimeout(() => {
            setHighlightedOrderIds((prev) => {
              const next = { ...prev };
              for (const id of freshIds) delete next[id];
              return next;
            });
          }, 25000);
          if (soundEnabledRef.current) {
            playOrderChime();
          }
        }
      }

      setData(json);
      if (!silent && json.settings) {
        setSettingsForm({
          shopName: json.settings.shop_name || 'INDIAN BAKERY',
          shopTagline:
            json.settings.shop_tagline || 'Fresh bakes by day. Midnight bites till 12.',
          heroHeadline: json.settings.hero_headline || '',
          shopAddress: json.settings.shop_address || '',
          shortAddress: json.settings.short_address || '',
          hoursCounter: json.settings.hours_counter || '10:00 AM – 12:00 AM (Mon – Sun)',
          hoursDelivery: json.settings.hours_delivery || 'Dine-In & At-Counter Only (No Delivery)',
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
      setOfflineReason('No internet connection or server unreachable.');
      if (!silent) setErr('Network error loading Owner Console.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const hasAdminAccess = Boolean(user?.isOwner || user?.isStaff);
  const isOwner = Boolean(user?.isOwner);
  const visibleTabs = useMemo(
    () => (isOwner ? TABS : TABS.filter((t) => t.id === 'orders' || t.id === 'menu')),
    [isOwner]
  );

  useEffect(() => {
    if (user?.isStaff && !['orders', 'menu'].includes(tab)) {
      setTab('orders');
    }
  }, [user?.isStaff, tab]);

  useEffect(() => {
    const onOnline = () => {
      setIsOffline(false);
      setOfflineReason('');
      if (hasAdminAccess) fetchSnapshot({ silent: true });
    };
    const onOffline = () => {
      setIsOffline(true);
      setOfflineReason('Browser lost internet / Wi-Fi connection.');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [hasAdminAccess]);

  useEffect(() => {
    if (!hasAdminAccess) {
      setLoading(false);
      return;
    }
    fetchSnapshot();
    const pollId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchSnapshot({ silent: true });
      }
    }, 15000);
    return () => {
      clearInterval(pollId);
    };
  }, [hasAdminAccess]);

  const runAction = async (payload, successMsg, undoConfig = null, customSavingKey = null) => {
    const key =
      customSavingKey ||
      payload.orderId ||
      payload.itemId ||
      payload.sub ||
      payload.feedbackId ||
      'settings';
    setSavingId(key);
    setSaveState('saving');
    setSaveMessage('Saving to counter...');
    setErr('');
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
        setSaveState('failed');
        setSaveMessage('Save failed');
        if (json.requiresFreshAuth) {
          setNeedsFreshAuth(true);
          setErr('SECURITY CHECK: Re-verify your Google account below (signed in > 5 mins ago) to change UPI ID, WhatsApp, or Phone.');
          if (window.google?.accounts?.id) {
            window.google.accounts.id.prompt();
          }
        } else {
          setNeedsFreshAuth(false);
          setErr(json.error || 'Action failed on server');
        }
        return false;
      }
      await fetchSnapshot();
      if (onRefreshStore) onRefreshStore();
      showSaved(successMsg || 'Saved to counter');
      queueUndo(undoConfig);
      return true;
    } catch {
      setSaveState('failed');
      setSaveMessage('Save failed');
      setErr('Network error saving change. Nothing was changed.');
      return false;
    } finally {
      setSavingId('');
    }
  };

  const newOrdersCount = useMemo(
    () => (data?.orders || []).filter((o) => o.order_status === 'new').length,
    [data]
  );
  const confirmableNewOrders = useMemo(
    () => getConfirmableNewOrders(data?.orders || []),
    [data]
  );
  const prevNewAlertCountRef = useRef(0);
  useEffect(() => {
    if (confirmableNewOrders.length > prevNewAlertCountRef.current) {
      playOrderChime();
    }
    prevNewAlertCountRef.current = confirmableNewOrders.length;
  }, [confirmableNewOrders]);
  useEffect(() => {
    const onUnlock = () => unlockOrderChime();
    window.addEventListener('pointerdown', onUnlock, { passive: true });
    return () => window.removeEventListener('pointerdown', onUnlock);
  }, []);
  const unresolvedFeedbackCount = useMemo(
    () => (data?.feedback || []).filter((f) => !f.resolved).length,
    [data]
  );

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

  // Admin Gate Screen (for non-signed-in or customer Google accounts)
  if (!user || !hasAdminAccess) {
    const missingClientId = !import.meta.env.VITE_GOOGLE_CLIENT_ID;
    return (
      <div className="min-h-screen bg-[#120D0A] px-4 py-12 text-white">
        <div className="mx-auto max-w-md rounded-[28px] border border-[#D1AE6E]/35 bg-[#1D1612] p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F2B400]/20 text-[#F2B400]">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="font-display mt-3 text-2xl uppercase">Counter &amp; Owner Console</h1>
          <p className="mt-2 text-xs leading-relaxed text-white/75">
            {!authMeta.ownerConfigured
              ? 'OWNER_EMAIL is not configured in Vercel Environment Variables yet. Add your Gmail under Settings → Environment Variables → OWNER_EMAIL, then click Redeploy in Vercel.'
              : user
                ? `Signed in as ${user.email}, which is not listed as Owner or authorized Staff.`
                : 'Sign in with the Owner or authorized Counter Staff Google account to manage orders, payments, and sold-out stock.'}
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
    <div className="min-h-screen bg-[#F6F2EB] pb-24 text-[#17120F]">
      {/* Espresso Control Room Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#17120F] px-3 py-3 text-white shadow-lg sm:px-5">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={onBackToStore}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/12 transition hover:bg-white/22"
              aria-label="Back to Storefront"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <img
              src="/assets/cinematic/chef-badge.webp"
              alt=""
              className="hidden h-9 w-9 shrink-0 rounded-full bg-white p-0.5 object-contain sm:block"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#F2B400]" />
                <span className="font-display truncate text-base uppercase sm:text-lg">
                  Indian Bakery · Control Room
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                    isOwner ? 'bg-[#F2B400] text-[#17120F]' : 'bg-white/20 text-white'
                  }`}
                >
                  {isOwner ? 'Owner' : 'Staff'}
                </span>
              </div>
              <p className="truncate text-[11px] text-white/65">{user.email}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Honest Server Save State Pill */}
            <AnimatePresence mode="wait">
              {saveState !== 'idle' && (
                <motion.span
                  key={saveState}
                  initial={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-extrabold ${
                    saveState === 'saving'
                      ? 'bg-[#F2B400] text-[#17120F]'
                      : saveState === 'saved'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-red-600 text-white'
                  }`}
                >
                  {saveState === 'saving' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {saveState === 'saved' && <Check className="h-3.5 w-3.5" />}
                  {saveState === 'failed' && <AlertTriangle className="h-3.5 w-3.5" />}
                  <span>
                    {saveState === 'saving'
                      ? 'Saving…'
                      : saveState === 'saved'
                        ? 'Saved'
                        : 'Failed'}
                  </span>
                </motion.span>
              )}
            </AnimatePresence>

            {isOwner && (
              <a
                href="/owner"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#F2B400] px-3.5 text-xs font-extrabold text-[#17120F]"
              >
                <span>Owner App</span>
              </a>
            )}
            <a
              href="/counter"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-extrabold text-white"
            >
              <span>Counter App</span>
            </a>
            <a
              href="/token"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/12 px-3.5 text-xs font-extrabold text-white hover:bg-white/22"
            >
              <span>TV Token Board</span>
            </a>

            {isOwner && (
              <button
                type="button"
                onClick={() => setQrModalOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/12 px-3.5 text-xs font-bold text-[#F2B400] transition hover:bg-white/22"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">All QRs</span>
              </button>
            )}

            {isOwner && (
              <button
                type="button"
                onClick={() => setActivityOpen(true)}
                aria-label="Activity log"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/12 px-3.5 text-xs font-bold text-white transition hover:bg-white/22"
              >
                <History className="h-3.5 w-3.5 text-[#F2B400]" />
                <span className="hidden sm:inline">Activity</span>
              </button>
            )}

            {isOwner && (
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/12 px-3.5 text-xs font-bold text-white transition hover:bg-white/22 xl:hidden"
              >
                <Smartphone className="h-4 w-4 text-[#F2B400]" />
                <span>Phone View</span>
              </button>
            )}

            <button
              onClick={() => fetchSnapshot()}
              className="flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/12 px-3.5 text-xs font-bold transition hover:bg-white/22"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">
                {lastSyncAt
                  ? `Synced ${new Date(lastSyncAt).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : 'Sync'}
              </span>
            </button>
          </div>
        </div>

        {/* Sliding Control Room Tab Bar */}
        <nav
          aria-label="Console Sections"
          className="no-scrollbar mx-auto mt-3 flex max-w-[1440px] gap-1.5 overflow-x-auto pb-0.5"
        >
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            const ordersAttention = (data?.telemetry?.pendingUpiCount || 0) + newOrdersCount;
            const badge =
              t.id === 'orders' && ordersAttention > 0
                ? ordersAttention
                : t.id === 'feedback' && unresolvedFeedbackCount > 0
                  ? unresolvedFeedbackCount
                  : null;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className="relative flex min-h-[44px] shrink-0 items-center gap-2 rounded-full px-4 text-xs font-extrabold transition"
              >
                {active && (
                  <motion.span
                    layoutId="admin-nav-pill"
                    transition={prefersReduced ? { duration: 0 } : { duration: 0.22, ease: EASE_OUT }}
                    className="absolute inset-0 rounded-full bg-[#F2B400] shadow-md"
                  />
                )}
                <Icon
                  className={`relative z-10 h-4 w-4 ${active ? 'text-[#17120F]' : 'text-white/75'}`}
                />
                <span className={`relative z-10 ${active ? 'text-[#17120F]' : 'text-white/85'}`}>
                  {t.label}
                </span>
                {badge !== null && (
                  <span
                    className={`relative z-10 rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      active ? 'bg-[#17120F] text-[#F2B400]' : 'bg-red-600 text-white'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-[1440px] px-3 pt-5 sm:px-5">
        {/* Large High-Visibility OFFLINE Warning for Both Staff & Owner */}
        {isOffline && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[22px] border-2 border-red-600 bg-red-600 px-5 py-4 text-white shadow-xl"
          >
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-red-600">
                <WifiOff className="h-6 w-6" />
              </span>
              <div>
                <p className="font-display text-xl leading-none uppercase sm:text-2xl">
                  Offline · Not Receiving Orders
                </p>
                <p className="mt-1 text-xs font-bold text-white/95">
                  {offlineReason || 'Connection or database error detected.'}{' '}
                  Online customer ordering auto-pauses after 2 minutes without counter check-in.
                </p>
                <p className="mt-1 text-[11px] font-semibold text-white/85">
                  Last update:{' '}
                  {lastSyncAt
                    ? new Date(lastSyncAt).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'medium',
                        timeStyle: 'medium',
                      })
                    : 'Not synced yet in this session'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => fetchSnapshot()}
              className="min-h-[44px] shrink-0 rounded-full bg-white px-5 text-xs font-extrabold text-red-700 shadow"
            >
              Retry Connection
            </button>
          </div>
        )}

        {isOwner && Array.isArray(data?.ownerAlerts) && data.ownerAlerts.length > 0 && (
          <div className="mb-4 space-y-2">
            {data.ownerAlerts.map((al) => (
              <div
                key={al.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] border-2 border-red-500 bg-red-50 px-4 py-3 text-xs text-red-900"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                  <div>
                    <p className="font-extrabold uppercase">{al.title}</p>
                    <p className="text-[11px] text-red-800">{al.detail}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    runAction({ action: 'acknowledge_alert', alertId: al.id }, 'Alert acknowledged')
                  }
                  className="min-h-[34px] rounded-full bg-red-600 px-3.5 text-[11px] font-extrabold text-white"
                >
                  Acknowledge
                </button>
              </div>
            ))}
          </div>
        )}

        {err && (
          <div className="mb-4 space-y-2.5 rounded-[18px] bg-red-600/12 px-4 py-3 text-xs text-red-900 ring-1 ring-red-600/25">
            <div className="flex items-center justify-between gap-3 font-bold">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{err}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setErr('');
                  setNeedsFreshAuth(false);
                }}
                className="text-red-900 underline"
              >
                Dismiss
              </button>
            </div>
            {needsFreshAuth && (
              <div className="flex flex-wrap items-center gap-3 rounded-[14px] bg-white p-3 ring-1 ring-red-200">
                <span className="font-bold text-[#17120F]">
                  Your login is over 5 minutes old. Tap Google Sign-In below once to unlock WhatsApp, Phone, UPI &amp; Staff changes:
                </span>
                <GoogleOneTap
                  user={null}
                  reauthMode={true}
                  promptEnabled={false}
                  onAuthChange={(nextUser) => {
                    onAuthChange(nextUser);
                    setErr('');
                    setNeedsFreshAuth(false);
                    showSaved('Google verified! Now click Save again.');
                  }}
                />
              </div>
            )}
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

        {confirmableNewOrders.length > 0 && (
          <div
            role="status"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[22px] border-2 border-[#F2B400] bg-[#17120F] px-5 py-3.5 text-white shadow-xl"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 animate-pulse items-center justify-center rounded-full bg-[#F2B400] text-[#17120F]">
                <Bell className="h-5 w-5" />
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

        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start xl:gap-6">
          <div className="min-w-0">
            {/* TAB 0: SHOPKEEPER HOME CONTROL ROOM */}
            {tab === 'home' && data && (
              <AdminHomeTab
                data={data}
                savingKey={savingId}
                onRunAction={runAction}
                onNavigateTab={(nextTab) => setTab(nextTab)}
                onJumpOrders={(nextFilter) => {
                  setOrderFilter(nextFilter || 'all');
                  setTab('orders');
                }}
              />
            )}

        {/* TAB 1: ORDERS & UPI LIVE BOARD */}
        {tab === 'orders' && data && (
          <AdminOrdersTab
            orders={data.orders || []}
            isOwner={isOwner}
            pendingUpiCount={data.telemetry?.pendingUpiCount || 0}
            orderFilter={orderFilter}
            setOrderFilter={setOrderFilter}
            savingKey={savingId}
            soundEnabled={soundEnabled}
            onToggleSound={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playOrderChime();
            }}
            onTestSound={() => playOrderChime()}
            highlightedOrderIds={highlightedOrderIds}
            onRunAction={runAction}
          />
        )}

        {/* TAB 2: REAL TELEMETRY & ANALYTICS */}
        {isOwner && tab === 'telemetry' && data?.telemetry && (
          <AdminAnalyticsTab telemetry={data.telemetry} />
        )}

        {/* TAB 3: MENU & STOCK STUDIO */}
        {tab === 'menu' && data?.menuItems && (
          <AdminMenuTab
            menuItems={data.menuItems}
            isOwner={isOwner}
            savingKey={savingId}
            onRunAction={runAction}
          />
        )}

        {/* TAB 3B: OFFERS, BANNERS & COMBOS */}
        {isOwner && tab === 'offers' && data && (
          <AdminOffersTab
            offers={data.offers || []}
            savingKey={savingId}
            onRunAction={runAction}
          />
        )}

        {/* TAB 4: CUSTOMERS, HISTORY & BLOCKLIST */}
        {isOwner && tab === 'customers' && data?.customers && (
          <AdminCustomersTab
            customers={data.customers}
            orders={data.orders || []}
            savingKey={savingId}
            onRunAction={runAction}
          />
        )}

        {/* TAB 5: PRIVATE FEEDBACK */}
        {isOwner && tab === 'feedback' && data?.feedback && (
          <AdminFeedbackTab
            feedback={data.feedback}
            savingKey={savingId}
            onRunAction={runAction}
          />
        )}

        {/* TAB 6: SHOP, GPS ZONES & UPI SETTINGS */}
        {isOwner && tab === 'settings' && settingsForm && (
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
            onError={(msg) => setErr(msg)}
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
          </div>

          {/* Sticky Live Customer Phone Preview on Desktop (xl+) */}
          {data && (
            <aside className="hidden xl:sticky xl:top-28 xl:block">
              <AdminPhonePreview
                settings={
                  tab === 'settings' && settingsForm
                    ? {
                        ...data.settings,
                        shop_name: settingsForm.shopName || data.settings.shop_name,
                        manual_open_override: settingsForm.manualOpenOverride,
                        delivery_enabled: settingsForm.deliveryEnabled,
                        cod_radius_km: Number(settingsForm.codRadiusKm) || data.settings.cod_radius_km,
                        prepay_radius_km:
                          Number(settingsForm.prepayRadiusKm) || data.settings.prepay_radius_km,
                        upi_id: settingsForm.upiId,
                        fssai_number: settingsForm.fssaiNumber,
                      }
                    : data.settings
                }
                status={data.status}
                menuItems={data.menuItems}
                offers={data.offers || []}
              />
            </aside>
          )}
        </div>
      </main>

      <AdminActivityDrawer
        open={activityOpen}
        activityLog={data?.activityLog || []}
        onClose={() => setActivityOpen(false)}
      />

      {qrModalOpen && (
        <TableQrGalleryModal
          savedTableQrs={Array.isArray(data?.settings?.saved_table_qrs) ? data.settings.saved_table_qrs : []}
          tableQrEpoch={Number(data?.settings?.table_qr_epoch || 1)}
          shopName={data?.settings?.shop_name || 'INDIAN BAKERY'}
          isOwner={Boolean(isOwner)}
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

      {/* Mobile / Tablet Live Phone Preview Sheet */}
      <AnimatePresence>
        {previewOpen && data && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreviewOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm xl:hidden"
          >
            <motion.div
              initial={prefersReduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { y: 20, opacity: 0 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="relative max-h-[92vh] w-full max-w-sm overflow-y-auto rounded-[28px] bg-[#17120F] p-4 shadow-2xl"
            >
              <div className="mb-3 flex items-center justify-between text-white">
                <span className="text-xs font-extrabold tracking-wider text-[#F2B400] uppercase">
                  Live Customer Phone Preview
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="Close Phone Preview"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/14 text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <AdminPhonePreview
                settings={
                  tab === 'settings' && settingsForm
                    ? {
                        ...data.settings,
                        manual_open_override: settingsForm.manualOpenOverride,
                        delivery_enabled: settingsForm.deliveryEnabled,
                        cod_radius_km: Number(settingsForm.codRadiusKm) || data.settings.cod_radius_km,
                        prepay_radius_km:
                          Number(settingsForm.prepayRadiusKm) || data.settings.prepay_radius_km,
                        upi_id: settingsForm.upiId,
                        fssai_number: settingsForm.fssaiNumber,
                      }
                    : data.settings
                }
                status={data.status}
                menuItems={data.menuItems}
                offers={data.offers || []}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reversible Action Undo Bar */}
      <AnimatePresence>
        {undoEntry && (
          <motion.div
            initial={prefersReduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { y: 20, opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
            className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-full bg-[#17120F] py-2 pr-2.5 pl-4 text-white shadow-2xl ring-1 ring-[#F2B400]/50"
          >
            <span className="truncate text-xs font-bold">{saveMessage || 'Updated counter'}</span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const u = undoEntry;
                  setUndoEntry(null);
                  await runAction(u.payload, u.successMsg || 'Reverted change');
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#F2B400] px-3.5 text-xs font-extrabold text-[#17120F]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{undoEntry.label || 'Undo'}</span>
              </button>
              <button
                type="button"
                onClick={() => setUndoEntry(null)}
                aria-label="Dismiss undo"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/75 hover:bg-white/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
