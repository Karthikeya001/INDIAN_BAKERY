import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Database,
  Download,
  ExternalLink,
  IndianRupee,
  MapPin,
  MessageCircle,
  Navigation,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { requestCustomerLocation } from '../utils/location';
import { EASE_OUT } from '../utils/motion';
import AdminQrStudio from './AdminQrStudio';
import GoogleOneTap from './GoogleOneTap';

function RadiusVisualizerMap({ shopLat, shopLng, codRadiusKm, prepayRadiusKm, orders = [] }) {
  const maxR = Math.max(2, Number(prepayRadiusKm) || 15);
  const codRatio = Math.min(1, Math.max(0.08, (Number(codRadiusKm) || 5) / maxR));
  const cx = 160;
  const cy = 110;
  const maxPx = 90;
  const codPx = Math.round(maxPx * codRatio);

  const latDegPerKm = 1 / 111;
  const cosLat = Math.cos(((Number(shopLat) || 16.75) * Math.PI) / 180) || 0.95;
  const lngDegPerKm = 1 / (111 * cosLat);

  const dots = (orders || [])
    .filter((o) => Number.isFinite(o.gps_lat) && Number.isFinite(o.gps_lng))
    .slice(0, 20)
    .map((o) => {
      const dxKm = (o.gps_lng - shopLng) / lngDegPerKm;
      const dyKm = (shopLat - o.gps_lat) / latDegPerKm;
      const dist = Math.hypot(dxKm, dyKm);
      const scale = dist > maxR ? maxR / dist : 1;
      return {
        id: o.id,
        x: cx + (dxKm * scale * maxPx) / maxR,
        y: cy + (dyKm * scale * maxPx) / maxR,
        zone: o.location_zone,
      };
    });

  return (
    <div className="rounded-[20px] bg-[#17120F] p-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-extrabold text-[#F2B400] uppercase">
          <MapPin className="h-3.5 w-3.5" />
          Live Delivery &amp; COD Geofence Map
        </span>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${shopLat},${shopLng}`
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-bold text-white/80 underline hover:text-white"
        >
          <span>Open Pin in Google Maps</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      <svg
        viewBox="0 0 320 220"
        className="mt-3 w-full rounded-[16px] bg-[#100D0B] ring-1 ring-white/10"
        role="img"
        aria-label={`Radius map showing ${codRadiusKm} km COD circle inside ${prepayRadiusKm} km Prepay circle`}
      >
        <line x1="160" y1="12" x2="160" y2="208" stroke="rgba(255,255,255,0.06)" />
        <line x1="20" y1="110" x2="300" y2="110" stroke="rgba(255,255,255,0.06)" />
        <circle
          cx={cx}
          cy={cy}
          r={maxPx}
          fill="rgba(242,180,0,0.08)"
          stroke="#F2B400"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <circle
          cx={cx}
          cy={cy}
          r={codPx}
          fill="rgba(22,163,74,0.22)"
          stroke="#22C55E"
          strokeWidth="2"
        />
        {dots.map((d) => (
          <circle
            key={d.id}
            cx={d.x}
            cy={d.y}
            r="3.5"
            fill={d.zone === 'out_of_area' ? '#EF4444' : d.zone === 'local_cod' ? '#4ADE80' : '#F2B400'}
          />
        ))}
        <circle cx={cx} cy={cy} r="6" fill="#F2B400" stroke="#17120F" strokeWidth="2" />
        <text x={cx} y={cy - 10} textAnchor="middle" fill="#FFFFFF" fontSize="8" fontWeight="700">
          SHOP PIN
        </text>
        <text x={cx} y={cy + codPx + 11} textAnchor="middle" fill="#4ADE80" fontSize="8" fontWeight="700">
          COD ≤ {codRadiusKm} km
        </text>
        <text x={cx} y={cy + maxPx + 12} textAnchor="middle" fill="#F2B400" fontSize="8" fontWeight="700">
          UPI Prepay ≤ {prepayRadiusKm} km
        </text>
      </svg>

      <div className="mt-2.5 flex flex-wrap gap-3 text-[11px] text-white/75">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          COD + Delivery (≤ {codRadiusKm} km)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#F2B400]" />
          UPI Prepay Only ({codRadiusKm}–{prepayRadiusKm} km)
        </span>
      </div>
    </div>
  );
}

function normalizeWaDisplayDigits(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return '';
}

export default function AdminSettingsTab({
  settingsForm,
  setSettingsForm,
  savedSettings = {},
  orders = [],
  staffMembers = [],
  ownerEmail = '',
  savingKey,
  onRunAction,
  onRefreshStoreData = null,
  onOpenAllQrs = null,
  onError,
  saveError = '',
  requiresFreshAuth = false,
  onClearError = null,
  onAuthChange = null,
}) {
  const prefersReduced = useReducedMotion();
  const [confirmStep, setConfirmStep] = useState(0); // 0 = closed, 1 = first check, 2 = final check
  const [noChangesHint, setNoChangesHint] = useState(false);
  const [inlineSavedOk, setInlineSavedOk] = useState('');
  const [gpsStatus, setGpsStatus] = useState({
    state: 'idle', // 'idle' | 'loading' | 'success' | 'error'
    message: '',
  });
  const [staffEmail, setStaffEmail] = useState('');
  const [staffName, setStaffName] = useState('');
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');

  const handleDownloadBackup = async () => {
    if (exportingBackup) return;
    setExportingBackup(true);
    setBackupNotice('');
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'export_backup' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.backup) {
        if (onError) onError(json.error || 'Could not export daily backup.');
        return;
      }
      const dateStr = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(json.backup, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `indian-bakery-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupNotice(
        `Downloaded backup (${json.counts?.orders || 0} orders, ${json.counts?.customers || 0} customers).`
      );
    } catch {
      if (onError) onError('Network error downloading backup.');
    } finally {
      setExportingBackup(false);
    }
  };

  const codNum = Number(settingsForm?.codRadiusKm);
  const prepayNum = Number(settingsForm?.prepayRadiusKm);
  const upiVal = (settingsForm?.upiId || '').trim();
  const fssaiClean = (settingsForm?.fssaiNumber || '').replace(/\s+/g, '');
  const cleanWa = normalizeWaDisplayDigits(settingsForm?.whatsappNumber);
  const phoneDigits = String(settingsForm?.phoneDisplay || '').replace(/\D/g, '');

  const upiValid = !upiVal || /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(upiVal);
  const fssaiValid = !fssaiClean || /^\d{14}$/.test(fssaiClean);
  const waValid = Boolean(cleanWa && /^91[6-9]\d{9}$/.test(cleanWa));
  const phoneValid = phoneDigits.length >= 10 && phoneDigits.length <= 13;
  const nameValid = String(settingsForm?.shopName || '').trim().length >= 2;
  const radiusValid = Number.isFinite(codNum) && codNum >= 0.2 && codNum <= 5;
  const loyaltyTargetNum = Number(settingsForm?.loyaltyTargetVisits ?? 5);
  const loyaltyValid = Number.isInteger(loyaltyTargetNum) && loyaltyTargetNum >= 2 && loyaltyTargetNum <= 20;

  const blockingReasons = [
    !waValid && 'WhatsApp number must be a 10-digit Indian mobile number',
    !phoneValid && 'Call Phone Display must have 10–13 digits',
    !nameValid && 'Bakery Display Name is required',
    !radiusValid && 'In-Shop Counter GPS Radius must be between 0.2 and 5 km',
    !loyaltyValid && 'Loyalty Visits Needed must be a whole number from 2 to 20',
    !upiValid && 'UPI ID format looks invalid (example: name@ybl)',
    !fssaiValid && 'FSSAI number must be 14 digits (or leave blank)',
  ].filter(Boolean);

  const canSubmit =
    Boolean(settingsForm) &&
    blockingReasons.length === 0 &&
    savingKey !== 'settings';

  // Build exact Before -> After diff list so owner confirms twice before pushing live
  const changedFields = useMemo(() => {
    if (!settingsForm) return [];
    const checks = [
      {
        label: 'WhatsApp Order Number',
        from: savedSettings.whatsapp_number || '919666669169',
        to: cleanWa || settingsForm.whatsappNumber,
      },
      {
        label: 'Call Phone Number',
        from: savedSettings.phone_display || '096666 69169',
        to: (settingsForm.phoneDisplay || '').trim(),
      },
      {
        label: 'Verified Shop UPI ID',
        from: savedSettings.upi_id || '(Not set)',
        to: upiVal || '(Not set)',
      },
      {
        label: 'UPI Merchant Name',
        from: savedSettings.upi_name || 'INDIAN BAKERY',
        to: (settingsForm.upiName || '').trim(),
      },
      {
        label: 'FSSAI License',
        from: savedSettings.fssai_number || '(Not set)',
        to: fssaiClean || '(Not set)',
      },
      {
        label: 'Bakery Display Name',
        from: savedSettings.shop_name || 'INDIAN BAKERY',
        to: (settingsForm.shopName || '').trim(),
      },
      {
        label: 'Tagline',
        from: savedSettings.shop_tagline || '',
        to: (settingsForm.shopTagline || '').trim(),
      },
      {
        label: 'Hero Headline',
        from: savedSettings.hero_headline || '',
        to: (settingsForm.heroHeadline || '').trim(),
      },
      {
        label: 'Full Shop Address',
        from: savedSettings.shop_address || '',
        to: (settingsForm.shopAddress || '').trim(),
      },
      {
        label: 'Short Visit Line',
        from: savedSettings.short_address || '',
        to: (settingsForm.shortAddress || '').trim(),
      },
      {
        label: 'Counter Open Mode',
        from: savedSettings.manual_open_override || 'auto',
        to: settingsForm.manualOpenOverride,
      },
      {
        label: 'In-Shop Counter GPS Radius (km)',
        from: String(savedSettings.cod_radius_km ?? 0.5),
        to: String(codNum),
      },
      {
        label: 'Customer Loyalty Card',
        from: Boolean(savedSettings.loyalty_enabled) ? 'ON' : 'OFF',
        to: settingsForm.loyaltyEnabled ? 'ON' : 'OFF',
      },
      {
        label: 'Loyalty Visits Required',
        from: String(savedSettings.loyalty_target_visits ?? 5),
        to: String(loyaltyTargetNum),
      },
      {
        label: 'Loyalty Reward Text',
        from: savedSettings.loyalty_reward_text || '',
        to: (settingsForm.loyaltyRewardText || '').trim(),
      },
      {
        label: 'Google Review Link',
        from: savedSettings.google_review_url || '',
        to: (settingsForm.googleReviewUrl || '').trim(),
      },
      {
        label: 'Google Review Poster Headline',
        from: savedSettings.google_review_headline || '',
        to: (settingsForm.googleReviewHeadline || '').trim(),
      },
      {
        label: 'Shop GPS Pin',
        from: `${savedSettings.shop_lat ?? 16.753488}, ${savedSettings.shop_lng ?? 78.022172}`,
        to: `${Number(settingsForm.shopLat)}, ${Number(settingsForm.shopLng)}`,
      },
      {
        label: 'Custom Cake Advance %',
        from: String(savedSettings.custom_cake_advance_pct ?? 50),
        to: String(Number(settingsForm.customCakeAdvancePct)),
      },
      {
        label: 'Counter Hours Text',
        from: savedSettings.hours_counter || '',
        to: (settingsForm.hoursCounter || '').trim(),
      },
    ];
    return checks.filter((c) => String(c.from).trim() !== String(c.to).trim());
  }, [settingsForm, savedSettings, cleanWa, upiVal, fssaiClean, codNum, prepayNum]);

  if (!settingsForm) return null;

  const requestSaveWithDoubleConfirm = (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (changedFields.length === 0) {
      setNoChangesHint(true);
      setTimeout(() => setNoChangesHint(false), 2600);
      return;
    }
    setNoChangesHint(false);
    setConfirmStep(1);
  };

  const executeConfirmedSave = async () => {
    setConfirmStep(0);
    setInlineSavedOk('');
    if (onClearError) onClearError();
    const ok = await onRunAction(
      {
        action: 'update_settings',
        shopName: settingsForm.shopName.trim(),
        shopTagline: settingsForm.shopTagline.trim(),
        heroHeadline: settingsForm.heroHeadline.trim(),
        shopAddress: settingsForm.shopAddress.trim(),
        shortAddress: settingsForm.shortAddress.trim(),
        hoursCounter: settingsForm.hoursCounter.trim(),
        hoursDelivery: settingsForm.hoursDelivery.trim(),
        whatsappNumber: cleanWa,
        phoneDisplay: settingsForm.phoneDisplay.trim(),
        manualOpenOverride: settingsForm.manualOpenOverride,
        deliveryEnabled: false,
        codRadiusKm: codNum,
        prepayRadiusKm: Math.max(codNum, Number(settingsForm.prepayRadiusKm || 15)),
        shopLat: Number(settingsForm.shopLat),
        shopLng: Number(settingsForm.shopLng),
        upiId: upiVal,
        upiName: settingsForm.upiName.trim(),
        fssaiNumber: fssaiClean,
        customCakeAdvancePct: Number(settingsForm.customCakeAdvancePct),
        loyaltyEnabled: Boolean(settingsForm.loyaltyEnabled),
        loyaltyTargetVisits: loyaltyTargetNum,
        loyaltyRewardText: (settingsForm.loyaltyRewardText || '').trim(),
        googleReviewUrl: (settingsForm.googleReviewUrl || '').trim(),
        googleReviewHeadline: (settingsForm.googleReviewHeadline || '').trim(),
      },
      'All shop settings confirmed & pushed live!',
      null,
      'settings'
    );
    if (ok) {
      setInlineSavedOk('Settings saved live on server!');
      setTimeout(() => setInlineSavedOk(''), 3500);
    }
  };

  return (
    <>
      <form onSubmit={requestSaveWithDoubleConfirm} className="space-y-4">
        {/* 1. Storefront Identity, WhatsApp & Call Numbers */}
        <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
          <div className="flex items-center gap-2">
            <Store className="h-4 w-4 text-[#A05D29]" />
            <h3 className="font-display text-lg uppercase text-[#17120F]">
              1. Shop Identity, WhatsApp &amp; Phone
            </h3>
          </div>
          <p className="mt-1 text-xs text-[#665B54]">
            Changes here update every WhatsApp order button, Call button, header &amp; footer on customers&apos; phones.
          </p>
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#F6F2EB] px-3 py-1 text-[11px] font-bold text-[#665B54]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#A05D29]" />
            <span>
              Security protection: changing WhatsApp or Call Phone asks for a fresh Google Sign-In if you logged in over 5 minutes ago.
            </span>
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-extrabold">
                <MessageCircle className="h-3.5 w-3.5 text-emerald-700" />
                <span>WhatsApp Order Number *</span>
              </label>
              <input
                type="tel"
                value={settingsForm.whatsappNumber}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, whatsappNumber: e.target.value }))
                }
                placeholder="919666669169 or 10-digit mobile"
                className={`min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold ${
                  !waValid ? 'ring-2 ring-red-500' : ''
                }`}
              />
              {!waValid && (
                <p className="mt-1 text-[11px] font-bold text-red-700">
                  Enter a valid 10-digit Indian mobile number (with or without 91).
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-extrabold">Call Phone Display *</label>
              <input
                type="tel"
                value={settingsForm.phoneDisplay}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, phoneDisplay: e.target.value }))
                }
                placeholder="e.g. 096666 69169"
                className={`min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold ${
                  !phoneValid ? 'ring-2 ring-red-500' : ''
                }`}
              />
              {!phoneValid && (
                <p className="mt-1 text-[11px] font-bold text-red-700">
                  Must contain at least 10 digits.
                </p>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-extrabold">Bakery Display Name *</label>
              <input
                type="text"
                maxLength={60}
                value={settingsForm.shopName}
                onChange={(e) => setSettingsForm((s) => ({ ...s, shopName: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-bold"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-extrabold">Short Visit Address</label>
              <input
                type="text"
                maxLength={100}
                value={settingsForm.shortAddress}
                onChange={(e) => setSettingsForm((s) => ({ ...s, shortAddress: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-extrabold">Shop Tagline</label>
              <input
                type="text"
                maxLength={100}
                value={settingsForm.shopTagline}
                onChange={(e) => setSettingsForm((s) => ({ ...s, shopTagline: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-extrabold">Storefront Welcome Headline</label>
              <textarea
                rows={2}
                maxLength={260}
                value={settingsForm.heroHeadline}
                onChange={(e) => setSettingsForm((s) => ({ ...s, heroHeadline: e.target.value }))}
                className="w-full rounded-[14px] bg-[#F6F2EB] p-3 text-xs font-semibold"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-extrabold">Full Shop Address (Footer &amp; Tracker)</label>
              <input
                type="text"
                maxLength={220}
                value={settingsForm.shopAddress}
                onChange={(e) => setSettingsForm((s) => ({ ...s, shopAddress: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-semibold"
              />
            </div>
          </div>
        </section>

        {/* 2. Operating Hours */}
        <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#A05D29]" />
            <h3 className="font-display text-lg uppercase text-[#17120F]">2. Operating Hours</h3>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-extrabold">Counter Open Override</label>
              <select
                value={settingsForm.manualOpenOverride}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, manualOpenOverride: e.target.value }))
                }
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3 text-xs font-bold"
              >
                <option value="auto">Automatic (10:00 AM – 12:00 AM IST)</option>
                <option value="open">Force Open Now</option>
                <option value="closed">Force Closed (Holiday / Counter Paused)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-extrabold">Counter Hours Label</label>
              <input
                type="text"
                maxLength={80}
                value={settingsForm.hoursCounter}
                onChange={(e) => setSettingsForm((s) => ({ ...s, hoursCounter: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3 text-xs font-bold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-extrabold">Delivery Hours Label</label>
              <input
                type="text"
                maxLength={80}
                value={settingsForm.hoursDelivery}
                onChange={(e) => setSettingsForm((s) => ({ ...s, hoursDelivery: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3 text-xs font-bold"
              />
            </div>
          </div>
          <p className="mt-2.5 rounded-[14px] bg-[#F6F2EB] px-3.5 py-2 text-xs font-semibold text-[#17120F]">
            {settingsForm.manualOpenOverride === 'open'
              ? 'Preview: Storefront shows OPEN NOW even if outside 10 AM – 12 AM.'
              : settingsForm.manualOpenOverride === 'closed'
                ? 'Preview: Storefront pauses all online orders with a Closed notice until switched back.'
                : 'Preview: Storefront automatically opens at 10:00 AM and closes at 12:00 AM IST.'}
          </p>
        </section>

        {/* 3. In-Shop GPS Check & Customer Loyalty Card */}
        <section className="space-y-4 rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#A05D29]" />
            <h3 className="font-display text-lg uppercase text-[#17120F]">
              3. In-Shop GPS Check &amp; Loyalty Card
            </h3>
          </div>

          {/* Unmistakable Loyalty Card Switch Box */}
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-[18px] border-2 p-3.5 transition ${
              settingsForm.loyaltyEnabled
                ? 'border-emerald-500 bg-emerald-50/70'
                : 'border-[#E5DFD5] bg-[#FAF7F2]'
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase ${
                    settingsForm.loyaltyEnabled
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#17120F]/10 text-[#17120F]'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      settingsForm.loyaltyEnabled ? 'bg-white' : 'bg-red-500'
                    }`}
                  />
                  {settingsForm.loyaltyEnabled ? 'Currently ON' : 'Currently OFF'}
                </span>
                {Boolean(savedSettings.loyalty_enabled) !== Boolean(settingsForm.loyaltyEnabled) && (
                  <span className="rounded-full bg-[#F2B400] px-2.5 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                    Unsaved — Click Save Below
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs font-bold text-[#17120F]">
                {settingsForm.loyaltyEnabled
                  ? `Customers collect 1 stamp per verified paid visit and earn "${
                      (settingsForm.loyaltyRewardText || '').trim() || 'a free counter reward'
                    }" after ${loyaltyTargetNum} visits (+ Google Wallet button).`
                  : 'Loyalty Stamp Card & Google Wallet Pass are hidden from customers right now. Flip this switch ON and click Review & Save Changes below to activate.'}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={Boolean(settingsForm.loyaltyEnabled)}
              onClick={() =>
                setSettingsForm((s) => ({ ...s, loyaltyEnabled: !s.loyaltyEnabled }))
              }
              className={`flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-full px-3.5 text-xs font-extrabold transition ${
                settingsForm.loyaltyEnabled
                  ? 'bg-emerald-600 text-white shadow'
                  : 'bg-[#17120F] text-[#F2B400] shadow'
              }`}
            >
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full p-0.5 transition ${
                  settingsForm.loyaltyEnabled ? 'bg-white/30' : 'bg-white/20'
                }`}
              >
                <span
                  className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                    settingsForm.loyaltyEnabled ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </span>
              <span>{settingsForm.loyaltyEnabled ? 'ON · Turn OFF' : 'OFF · Turn ON'}</span>
            </button>
          </div>

          <p className="text-xs text-[#665B54]">
            Delivery is disabled — everyone can view the menu, and only customers who scan a
            Table/Counter QR inside the bakery or verify GPS within this radius can place orders.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-extrabold">
                In-Shop Counter GPS Radius (km)
              </label>
              <input
                type="number"
                step="0.1"
                min="0.2"
                max="5"
                value={settingsForm.codRadiusKm}
                onChange={(e) => setSettingsForm((s) => ({ ...s, codRadiusKm: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-extrabold">
                Loyalty Visits Needed for Reward
              </label>
              <input
                type="number"
                min="2"
                max="20"
                value={settingsForm.loyaltyTargetVisits ?? 5}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, loyaltyTargetVisits: e.target.value }))
                }
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-extrabold">
                Loyalty Reward Promise (Shown Only When Loyalty Card is ON)
              </label>
              <input
                type="text"
                maxLength={120}
                value={settingsForm.loyaltyRewardText ?? ''}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, loyaltyRewardText: e.target.value }))
                }
                placeholder="e.g. Free Honey or Pineapple Pastry at the Counter"
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-extrabold">Shop Latitude</label>
              <input
                type="number"
                step="0.000001"
                value={settingsForm.shopLat}
                onChange={(e) => setSettingsForm((s) => ({ ...s, shopLat: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-extrabold">Shop Longitude</label>
              <input
                type="number"
                step="0.000001"
                value={settingsForm.shopLng}
                onChange={(e) => setSettingsForm((s) => ({ ...s, shopLng: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold"
              />
            </div>
          </div>

          {!radiusValid && (
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700">
              <AlertCircle className="h-4 w-4" />
              In-Shop Counter GPS radius must be between 0.2 and 5 km.
            </p>
          )}

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={gpsStatus.state === 'loading'}
                onClick={async () => {
                  setGpsStatus({ state: 'loading', message: 'Requesting your current GPS location from browser...' });
                  try {
                    const pos = await requestCustomerLocation();
                    const latStr = Number(pos.lat).toFixed(6);
                    const lngStr = Number(pos.lng).toFixed(6);
                    const acc = pos.accuracy ? ` (±${Math.round(pos.accuracy)}m accuracy)` : '';
                    setSettingsForm((s) => ({
                      ...s,
                      shopLat: latStr,
                      shopLng: lngStr,
                    }));
                    setGpsStatus({
                      state: 'success',
                      message: `GPS Captured! Shop Latitude updated to ${latStr} and Longitude to ${lngStr}${acc}. Scroll down and tap "Review & Save Changes" to make this pin live.`,
                    });
                  } catch (err) {
                    const msg =
                      err?.message ||
                      'Could not read GPS location. Allow Location permission in your browser settings and try again.';
                    setGpsStatus({ state: 'error', message: msg });
                    if (onError) onError(msg);
                  }
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#17120F] px-5 text-xs font-extrabold text-[#F2B400] shadow disabled:opacity-60"
              >
                {gpsStatus.state === 'loading' ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Navigation className="h-3.5 w-3.5" />
                )}
                <span>
                  {gpsStatus.state === 'loading'
                    ? 'Detecting Shop GPS...'
                    : 'Use My Current GPS as Shop Pin'}
                </span>
              </button>

              {settingsForm.shopLat && settingsForm.shopLng && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    `${settingsForm.shopLat},${settingsForm.shopLng}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#F6F2EB] px-4 text-xs font-bold text-[#17120F] hover:bg-[#EBE4D8]"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#A05D29]" />
                  <span>Check Pin on Google Maps</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            {gpsStatus.message && (
              <div
                role="status"
                className={`rounded-[14px] px-3.5 py-2.5 text-xs font-bold ${
                  gpsStatus.state === 'success'
                    ? 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200'
                    : gpsStatus.state === 'error'
                      ? 'bg-red-50 text-red-900 ring-1 ring-red-200'
                      : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'
                }`}
              >
                {gpsStatus.message}
              </div>
            )}
          </div>
        </section>

        {/* Printable Table QRs & Custom Google Review QR */}
        <AdminQrStudio
          settingsForm={settingsForm}
          setSettingsForm={setSettingsForm}
          savedSettings={savedSettings}
          shopName={settingsForm.shopName || 'INDIAN BAKERY'}
          defaultMapsUrl={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${settingsForm.shopLat || 16.753488},${settingsForm.shopLng || 78.022172}`
          )}`}
          onOpenAllQrs={onOpenAllQrs}
          onRefreshStoreData={onRefreshStoreData}
          onError={onError}
        />

        {/* 4. Payments */}
        <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <IndianRupee className="h-4 w-4 text-emerald-700" />
              <h3 className="font-display text-lg uppercase text-[#17120F]">4. UPI &amp; Payments</h3>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                upiVal
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {upiVal ? 'UPI Active for Custom Cakes' : 'UPI Not Set (Custom Cake Prepay Disabled)'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#665B54]">
            Custom Cake advance QR codes pay straight into this UPI ID. Requires a fresh Google Sign-In (&lt; 5 min) when changing.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-extrabold">Verified Shop UPI ID</label>
              <input
                type="text"
                value={settingsForm.upiId}
                onChange={(e) => setSettingsForm((s) => ({ ...s, upiId: e.target.value }))}
                placeholder="e.g. 9666669169@ybl"
                className={`min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-bold ${
                  !upiValid ? 'ring-2 ring-red-500' : ''
                }`}
              />
              {!upiValid && (
                <p className="mt-1 text-[11px] font-bold text-red-700">
                  Enter a valid UPI ID (e.g. name@ybl or 9666669169@okicici).
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-extrabold">Cake Advance (%)</label>
              <input
                type="number"
                min={10}
                max={100}
                value={settingsForm.customCakeAdvancePct}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, customCakeAdvancePct: e.target.value }))
                }
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-extrabold">UPI Merchant Display Name</label>
              <input
                type="text"
                maxLength={60}
                value={settingsForm.upiName}
                onChange={(e) => setSettingsForm((s) => ({ ...s, upiName: e.target.value }))}
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold"
              />
            </div>
          </div>
        </section>

        {/* 5. Legal */}
        <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-[#A05D29]" />
            <h3 className="font-display text-lg uppercase text-[#17120F]">
              5. Legal &amp; FSSAI License
            </h3>
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs font-extrabold">14-Digit FSSAI Registration</label>
            <input
              type="text"
              inputMode="numeric"
              value={settingsForm.fssaiNumber}
              onChange={(e) => setSettingsForm((s) => ({ ...s, fssaiNumber: e.target.value }))}
              placeholder="e.g. 13624011000123"
              className={`min-h-[44px] w-full max-w-md rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-bold ${
                !fssaiValid ? 'ring-2 ring-red-500' : ''
              }`}
            />
            {!fssaiValid ? (
              <p className="mt-1 text-[11px] font-bold text-red-700">
                FSSAI license must contain exactly 14 digits.
              </p>
            ) : fssaiClean ? (
              <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Valid 14-digit FSSAI ready for customer footer.
              </p>
            ) : null}
          </div>
        </section>

        {noChangesHint && (
          <p className="rounded-[14px] bg-amber-100 px-4 py-2.5 text-xs font-bold text-amber-900">
            No settings were changed yet. Edit any field above, then save.
          </p>
        )}

        {blockingReasons.length > 0 && (
          <div className="rounded-[16px] border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
            <p className="font-extrabold">Fix before saving:</p>
            <ul className="mt-1 list-disc pl-4 font-semibold">
              {blockingReasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}

        {inlineSavedOk && (
          <p className="flex items-center gap-2 rounded-[16px] bg-emerald-600 px-4 py-3 text-xs font-extrabold text-white shadow">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{inlineSavedOk}</span>
          </p>
        )}

        {saveError && (
          <div
            role="alert"
            className="space-y-2.5 rounded-[18px] border border-red-300 bg-red-50 px-4 py-3.5 text-xs text-red-900 shadow-sm"
          >
            <p className="font-extrabold">{saveError}</p>
            {requiresFreshAuth && onAuthChange && (
              <div className="flex flex-wrap items-center gap-3 rounded-[14px] bg-white p-3 ring-1 ring-red-200">
                <span className="font-bold text-[#17120F]">
                  Tap Google Sign-In once to verify your Owner identity, then click Review &amp; Save again:
                </span>
                <GoogleOneTap
                  user={null}
                  reauthMode={true}
                  promptEnabled={false}
                  onAuthChange={onAuthChange}
                />
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-semibold text-[#665B54]">
            {changedFields.length > 0
              ? `${changedFields.length} setting(s) edited — you will be asked to confirm twice.`
              : 'All settings match live customer view.'}
          </span>
          <button
            type="submit"
            disabled={!canSubmit}
            className="min-h-[48px] w-full rounded-full bg-[#17120F] px-8 text-sm font-extrabold text-[#F2B400] shadow-lg transition hover:brightness-110 disabled:opacity-45 sm:w-auto"
          >
            {savingKey === 'settings' ? 'Saving to Counter...' : 'Review & Save Changes'}
          </button>
        </div>
      </form>

      {/* 6. Owner-Only Staff Access & Lost-Phone Device Revocation */}
      <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-extrabold tracking-wider text-[#A05D29] uppercase">
              Team &amp; Lost-Phone Security (Owner Only)
            </p>
            <h3 className="font-display text-lg uppercase text-[#17120F]">
              6. Counter Staff &amp; Instant Device Logout
            </h3>
          </div>
          {ownerEmail && (
            <button
              type="button"
              disabled={savingKey === 'revoke_sessions'}
              onClick={() =>
                onRunAction(
                  { action: 'revoke_sessions', email: ownerEmail },
                  `Logged out all signed-in devices for ${ownerEmail}`,
                  null,
                  'revoke_sessions'
                )
              }
              className="min-h-[38px] rounded-full bg-red-600 px-4 text-xs font-extrabold text-white hover:bg-red-700 disabled:opacity-50"
            >
              Lost Owner Phone? Log Out All Devices
            </button>
          )}
        </div>

        <p className="mt-2 text-xs text-[#665B54]">
          Staff can view orders, update order steps, record cash/UPI payment, and mark items sold
          out. Staff cannot edit prices, UPI ID, settings, offers, or roles.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="email"
            placeholder="Staff Google Gmail (e.g. ravi@gmail.com)"
            value={staffEmail}
            onChange={(e) => setStaffEmail(e.target.value)}
            className="min-h-[42px] flex-1 rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold text-[#17120F]"
          />
          <input
            type="text"
            placeholder="Name (optional)"
            value={staffName}
            onChange={(e) => setStaffName(e.target.value)}
            className="min-h-[42px] w-40 rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold text-[#17120F]"
          />
          <button
            type="button"
            disabled={!staffEmail.trim() || savingKey === 'add_staff'}
            onClick={async () => {
              const ok = await onRunAction(
                { action: 'add_staff', email: staffEmail.trim(), name: staffName.trim() },
                `Added staff: ${staffEmail.trim()}`,
                null,
                'add_staff'
              );
              if (ok) {
                setStaffEmail('');
                setStaffName('');
              }
            }}
            className="min-h-[42px] rounded-full bg-[#17120F] px-5 text-xs font-extrabold text-[#F2B400] disabled:opacity-45"
          >
            Add Staff
          </button>
        </div>

        <div className="mt-4 space-y-2">
          {staffMembers.filter((s) => s.active).length === 0 ? (
            <p className="rounded-[14px] bg-[#F6F2EB] px-3.5 py-2.5 text-xs text-[#665B54]">
              No active staff accounts added yet.
            </p>
          ) : (
            staffMembers
              .filter((s) => s.active)
              .map((st) => (
                <div
                  key={st.email}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[16px] bg-[#F6F2EB] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-extrabold text-[#17120F]">
                      {st.name || 'Counter Staff'} · <span className="text-[#A05D29]">{st.email}</span>
                    </p>
                    <p className="text-[11px] text-[#665B54]">Role: Staff (Orders &amp; Stock only)</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onRunAction(
                          { action: 'revoke_sessions', email: st.email },
                          `Logged out lost phone for ${st.email}`,
                          null,
                          st.email
                        )
                      }
                      className="min-h-[34px] rounded-full bg-white px-3 text-[11px] font-bold text-[#17120F] ring-1 ring-black/15"
                    >
                      Log Out Phone
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onRunAction(
                          { action: 'remove_staff', email: st.email },
                          `Removed staff & revoked ${st.email}`,
                          null,
                          st.email
                        )
                      }
                      className="min-h-[34px] rounded-full bg-red-600 px-3 text-[11px] font-extrabold text-white"
                    >
                      Remove Immediately
                    </button>
                  </div>
                </div>
              ))
          )}
        </div>
      </section>

      {/* SECTION 7: DAILY DATA BACKUP & WRITTEN RESTORE STEPS */}
      <section className="rounded-[24px] bg-white p-5 soft-card-shadow">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[#A05D29]" />
              <h3 className="font-display text-xl uppercase text-[#17120F]">
                7. Daily Backup &amp; Written Restore Guide
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-[#665B54]">
              Download all orders, customers, menu prices, offers, feedback, and settings in one
              JSON file every night before closing.
            </p>
          </div>
          <button
            type="button"
            disabled={exportingBackup}
            onClick={handleDownloadBackup}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#17120F] px-4 text-xs font-extrabold text-[#F2B400] shadow disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>{exportingBackup ? 'Exporting Backup...' : 'Download Daily Backup (.json)'}</span>
          </button>
        </div>

        <div className="mt-3 rounded-[16px] bg-[#F6F2EB] p-3.5 text-xs text-[#17120F]">
          <p className="font-bold">
            Last server backup export:{' '}
            {savedSettings?.last_backup_exported_at
              ? new Date(savedSettings.last_backup_exported_at).toLocaleString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                })
              : 'Not exported yet — download today’s copy now.'}
          </p>
          {backupNotice && (
            <p className="mt-1 font-extrabold text-emerald-700">{backupNotice}</p>
          )}
          <ol className="mt-2 list-decimal space-y-1 pl-4 text-[11px] text-[#665B54]">
            <li>
              <strong>If a table is wiped or corrupted:</strong> Create a fresh Supabase project
              and run schema SQL files in order (<code>supabase_schema.sql</code> through{' '}
              <code>supabase_upgrade_v6.sql</code>).
            </li>
            <li>
              <strong>Restore data:</strong> Import rows from your saved{' '}
              <code>indian-bakery-backup-YYYY-MM-DD.json</code> using the SQL steps written in{' '}
              <code>BACKUP_AND_RESTORE.md</code> inside the project root.
            </li>
            <li>
              <strong>Reconnect Vercel:</strong> Set <code>SUPABASE_URL</code> and{' '}
              <code>SUPABASE_SERVICE_ROLE_KEY</code> in Vercel Project Settings and redeploy.
            </li>
          </ol>
        </div>
      </section>

      {/* Two-Step Double Confirmation Modal */}
      <AnimatePresence>
        {confirmStep > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setConfirmStep(0)}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          >
            <motion.div
              initial={prefersReduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={prefersReduced ? { opacity: 0 } : { y: 20, opacity: 0 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white p-5 text-[#17120F] shadow-2xl sm:rounded-[28px]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F2B400] text-[#17120F]">
                    {confirmStep === 1 ? (
                      <AlertTriangle className="h-5 w-5" />
                    ) : (
                      <ShieldAlert className="h-5 w-5 text-red-700" />
                    )}
                  </span>
                  <div>
                    <p className="text-[11px] font-extrabold text-[#A05D29] uppercase">
                      Confirmation {confirmStep} of 2
                    </p>
                    <h3 className="font-display text-xl uppercase">
                      {confirmStep === 1
                        ? 'Are you sure you want to change these?'
                        : 'Final Check: Push Live to Customers?'}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmStep(0)}
                  aria-label="Cancel confirmation"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F6F2EB]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {confirmStep === 1 ? (
                <>
                  <p className="mt-3 text-xs text-[#665B54]">
                    Please verify the exact Before → After changes before confirming:
                  </p>
                  <div className="mt-3 max-h-56 space-y-2 overflow-y-auto rounded-[16px] bg-[#F6F2EB] p-3 text-xs">
                    {changedFields.map((ch) => (
                      <div key={ch.label} className="rounded-lg bg-white p-2.5 shadow-sm">
                        <p className="font-extrabold text-[#17120F]">{ch.label}</p>
                        <p className="mt-0.5 text-[11px] text-[#665B54] line-through">
                          Old: {ch.from || '(empty)'}
                        </p>
                        <p className="text-[11px] font-extrabold text-emerald-700">
                          New: {ch.to || '(empty)'}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmStep(0)}
                      className="min-h-[44px] flex-1 rounded-full bg-[#F6F2EB] text-xs font-bold"
                    >
                      Go Back
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmStep(2)}
                      className="min-h-[44px] flex-1 rounded-full bg-[#17120F] text-xs font-extrabold text-[#F2B400]"
                    >
                      Yes, Continue (1/2)
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-3 rounded-[16px] border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
                    <p className="font-extrabold">Final confirmation required:</p>
                    <p className="mt-1 leading-relaxed">
                      As soon as you tap confirm below, customers on all phones will immediately use the updated WhatsApp, phone, UPI ID, and shop details.
                    </p>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmStep(1)}
                      className="min-h-[44px] flex-1 rounded-full bg-[#F6F2EB] text-xs font-bold"
                    >
                      Wait, Review Again
                    </button>
                    <button
                      type="button"
                      onClick={executeConfirmedSave}
                      className="min-h-[44px] flex-1 rounded-full bg-red-600 text-xs font-extrabold text-white"
                    >
                      Confirm &amp; Push Live (2/2)
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
