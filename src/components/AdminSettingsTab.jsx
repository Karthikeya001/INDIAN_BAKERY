import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  IndianRupee,
  MapPin,
  Navigation,
  Scale,
  Truck,
} from 'lucide-react';
import { requestCustomerLocation } from '../utils/location';

function RadiusVisualizerMap({ shopLat, shopLng, codRadiusKm, prepayRadiusKm, orders = [] }) {
  const maxR = Math.max(2, Number(prepayRadiusKm) || 15);
  const codRatio = Math.min(1, Math.max(0.08, (Number(codRadiusKm) || 5) / maxR));
  const cx = 160;
  const cy = 110;
  const maxPx = 90;
  const codPx = Math.round(maxPx * codRatio);

  // Project recent order GPS points cleanly relative to shop coordinates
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
        {/* Subtle Grid */}
        <line x1="160" y1="12" x2="160" y2="208" stroke="rgba(255,255,255,0.06)" />
        <line x1="20" y1="110" x2="300" y2="110" stroke="rgba(255,255,255,0.06)" />

        {/* Prepay Outer Zone */}
        <circle
          cx={cx}
          cy={cy}
          r={maxPx}
          fill="rgba(242,180,0,0.08)"
          stroke="#F2B400"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />

        {/* COD Inner Zone */}
        <circle
          cx={cx}
          cy={cy}
          r={codPx}
          fill="rgba(22,163,74,0.22)"
          stroke="#22C55E"
          strokeWidth="2"
        />

        {/* Recent Order GPS Pins */}
        {dots.map((d) => (
          <circle
            key={d.id}
            cx={d.x}
            cy={d.y}
            r="3.5"
            fill={d.zone === 'out_of_area' ? '#EF4444' : d.zone === 'local_cod' ? '#4ADE80' : '#F2B400'}
          />
        ))}

        {/* Shop Center Pin */}
        <circle cx={cx} cy={cy} r="6" fill="#F2B400" stroke="#17120F" strokeWidth="2" />
        <text x={cx} y={cy - 10} textAnchor="middle" fill="#FFFFFF" fontSize="8" fontWeight="700">
          INDIAN BAKERY (Q23C+9VV)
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

export default function AdminSettingsTab({
  settingsForm,
  setSettingsForm,
  orders = [],
  savingKey,
  onRunAction,
  onError,
}) {
  if (!settingsForm) return null;

  const codNum = Number(settingsForm.codRadiusKm);
  const prepayNum = Number(settingsForm.prepayRadiusKm);
  const upiVal = settingsForm.upiId.trim();
  const fssaiClean = settingsForm.fssaiNumber.replace(/\s+/g, '');

  const upiValid = !upiVal || /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/.test(upiVal);
  const fssaiValid = !fssaiClean || /^\d{14}$/.test(fssaiClean);
  const radiusValid =
    Number.isFinite(codNum) &&
    Number.isFinite(prepayNum) &&
    codNum >= 0.5 &&
    prepayNum >= 1 &&
    codNum <= prepayNum;

  const canSubmit = upiValid && fssaiValid && radiusValid && savingKey !== 'settings';

  const handleSave = (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    onRunAction(
      {
        action: 'update_settings',
        manualOpenOverride: settingsForm.manualOpenOverride,
        deliveryEnabled: settingsForm.deliveryEnabled,
        codRadiusKm: codNum,
        prepayRadiusKm: prepayNum,
        shopLat: Number(settingsForm.shopLat),
        shopLng: Number(settingsForm.shopLng),
        upiId: upiVal,
        upiName: settingsForm.upiName.trim(),
        fssaiNumber: fssaiClean,
        customCakeAdvancePct: Number(settingsForm.customCakeAdvancePct),
      },
      'All store settings saved live!',
      null,
      'settings'
    );
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {/* 1. Hours */}
      <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[#A05D29]" />
          <h3 className="font-display text-lg uppercase text-[#17120F]">1. Operating Hours</h3>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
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
          <div className="flex items-center rounded-[14px] bg-[#F6F2EB] px-3.5 py-2.5 text-xs text-[#665B54]">
            <span>Standard web 5 km delivery runs 8:00 AM – 9:00 PM IST when open.</span>
          </div>
        </div>
      </section>

      {/* 2. Delivery & Geofence Map */}
      <section className="space-y-4 rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Truck className="h-4 w-4 text-[#A05D29]" />
            <h3 className="font-display text-lg uppercase text-[#17120F]">
              2. Delivery &amp; GPS Radius
            </h3>
          </div>
          <button
            type="button"
            onClick={() =>
              setSettingsForm((s) => ({ ...s, deliveryEnabled: !s.deliveryEnabled }))
            }
            className={`min-h-[38px] rounded-full px-4 text-xs font-extrabold text-white ${
              settingsForm.deliveryEnabled ? 'bg-emerald-600' : 'bg-red-600'
            }`}
          >
            {settingsForm.deliveryEnabled ? 'Delivery ON' : 'Delivery Paused'}
          </button>
        </div>

        <RadiusVisualizerMap
          shopLat={Number(settingsForm.shopLat)}
          shopLng={Number(settingsForm.shopLng)}
          codRadiusKm={codNum}
          prepayRadiusKm={prepayNum}
          orders={orders}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-extrabold">COD Allowed Radius (km)</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="25"
              value={settingsForm.codRadiusKm}
              onChange={(e) => setSettingsForm((s) => ({ ...s, codRadiusKm: e.target.value }))}
              className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-extrabold">Max Prepay Radius (km)</label>
            <input
              type="number"
              step="0.5"
              min="1"
              max="50"
              value={settingsForm.prepayRadiusKm}
              onChange={(e) => setSettingsForm((s) => ({ ...s, prepayRadiusKm: e.target.value }))}
              className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold"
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
            COD radius must be less than or equal to Max Prepay radius.
          </p>
        )}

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
            } catch (err) {
              if (onError) onError(err.message);
            }
          }}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#F6F2EB] px-4 text-xs font-extrabold text-[#17120F] hover:bg-[#EBE4D8]"
        >
          <Navigation className="h-3.5 w-3.5 text-[#A05D29]" />
          <span>Use My Current GPS as Shop Pin</span>
        </button>
      </section>

      {/* 3. Payments */}
      <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex items-center gap-2">
          <IndianRupee className="h-4 w-4 text-emerald-700" />
          <h3 className="font-display text-lg uppercase text-[#17120F]">3. UPI &amp; Payments</h3>
        </div>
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

      {/* 4. Legal */}
      <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-[#A05D29]" />
          <h3 className="font-display text-lg uppercase text-[#17120F]">
            4. Legal &amp; FSSAI License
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

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={!canSubmit}
          className="min-h-[48px] w-full rounded-full bg-[#17120F] px-8 text-sm font-extrabold text-[#F2B400] shadow-lg transition hover:brightness-110 disabled:opacity-45 sm:w-auto"
        >
          {savingKey === 'settings' ? 'Saving to Counter...' : 'Save All Shop Settings'}
        </button>
      </div>
    </form>
  );
}
