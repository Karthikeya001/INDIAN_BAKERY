import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Download,
  ExternalLink,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { buildBrandedPosterPng, downloadQrPng } from './TableQrGalleryModal';

export default function AdminQrStudio({
  settingsForm,
  setSettingsForm,
  savedSettings = {},
  shopName = 'INDIAN BAKERY',
  defaultMapsUrl = '',
  onOpenAllQrs,
  onRefreshStoreData,
  onError,
}) {
  const savedList = Array.isArray(savedSettings?.saved_table_qrs)
    ? savedSettings.saved_table_qrs
    : [];
  const qrEpoch = Number(savedSettings?.table_qr_epoch || 1);

  const [tableCount, setTableCount] = useState(
    () => Math.max(8, savedList.filter((q) => q.code !== 'COUNTER').length || 8)
  );
  const [generatingTables, setGeneratingTables] = useState(false);
  const [clearingTables, setClearingTables] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [tableQrCards, setTableQrCards] = useState([]);
  const [tableStatusMsg, setTableStatusMsg] = useState('');
  const [reviewQrDataUrl, setReviewQrDataUrl] = useState('');
  const [reviewStatusMsg, setReviewStatusMsg] = useState('');

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://indianbakery-eta.vercel.app';

  const effectiveReviewUrl = (settingsForm?.googleReviewUrl || '').trim() || defaultMapsUrl;
  const reviewHeadline =
    (settingsForm?.googleReviewHeadline || '').trim() ||
    'Loved our bakes at Indian Bakery? Scan to share an honest Google Review!';

  // Render QR images from persisted saved_table_qrs so they never change on reload
  useEffect(() => {
    let active = true;
    Promise.all(
      savedList.map(async (entry) => {
        const fullUrl = entry.url?.startsWith('http') ? entry.url : `${origin}${entry.url}`;
        const qrDataUrl = await QRCode.toDataURL(fullUrl, {
          width: 220,
          margin: 1,
          color: { dark: '#17120F', light: '#FFFFFF' },
        });
        return { ...entry, fullUrl, qrDataUrl };
      })
    )
      .then((rendered) => {
        if (active) setTableQrCards(rendered);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [savedSettings?.saved_table_qrs, origin]);

  useEffect(() => {
    let active = true;
    if (!effectiveReviewUrl) {
      setReviewQrDataUrl('');
      return undefined;
    }
    QRCode.toDataURL(effectiveReviewUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#17120F', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setReviewQrDataUrl(url);
      })
      .catch(() => {
        if (active) setReviewQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [effectiveReviewUrl]);

  const generateAllTableQrs = async () => {
    if (generatingTables) return;
    setGeneratingTables(true);
    setTableStatusMsg('');
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'generate_table_qrs',
          tableCount: Math.min(20, Math.max(1, Number(tableCount) || 8)),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Could not generate persistent Table QRs.');
      }
      if (onRefreshStoreData) await onRefreshStoreData();
      setTableStatusMsg(
        json.addedCount > 0
          ? `Added ${json.addedCount} permanent QR(s)! Existing Table QRs were kept unchanged.`
          : `All ${(json.savedTableQrs || []).length} Table & Counter QRs are already locked and saved.`
      );
    } catch (err) {
      if (onError) onError(err.message || 'Could not generate signed Table QRs.');
    } finally {
      setGeneratingTables(false);
    }
  };

  const clearAllTableQrs = async () => {
    if (clearingTables) return;
    setClearingTables(true);
    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'clear_table_qrs' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.error || 'Could not clear Table QRs.');
      }
      setConfirmClear(false);
      if (onRefreshStoreData) await onRefreshStoreData();
      setTableStatusMsg('Cleared all QRs! Old printed stickers are invalidated. Generate a fresh batch whenever ready.');
    } catch (err) {
      if (onError) onError(err.message || 'Could not clear QRs.');
    } finally {
      setClearingTables(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Persistent Printable Table & Counter QR Generator (Owner-Only Lock) */}
      <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="inline-flex items-center gap-1 text-[11px] font-extrabold tracking-wider text-[#A05D29] uppercase">
              <Lock className="h-3 w-3" />
              Permanent Locked QRs · Batch v{qrEpoch}
            </p>
            <h3 className="font-display text-lg uppercase text-[#17120F]">
              Table &amp; Counter QR Studio
            </h3>
            <p className="mt-0.5 text-xs text-[#665B54]">
              Once generated, Table QRs stay saved forever across IB Owner &amp; IB Counter and never
              change again unless you click <strong>Clear All QRs</strong>.
            </p>
          </div>
          {onOpenAllQrs && (
            <button
              type="button"
              onClick={onOpenAllQrs}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F6F2EB] px-4 text-xs font-extrabold text-[#17120F] hover:bg-[#EBE4D8]"
            >
              <QrCode className="h-3.5 w-3.5 text-[#A05D29]" />
              <span>View All QRs Screen ({tableQrCards.length})</span>
            </button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-end justify-between gap-2.5">
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-extrabold text-[#17120F]">
                Number of Tables (1–20)
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={tableCount}
                onChange={(e) => setTableCount(e.target.value)}
                className="min-h-[42px] w-28 rounded-[14px] bg-[#F6F2EB] px-3.5 text-sm font-extrabold text-[#17120F]"
              />
            </div>
            <button
              type="button"
              disabled={generatingTables || clearingTables}
              onClick={generateAllTableQrs}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#17120F] px-5 text-xs font-extrabold text-[#F2B400] shadow disabled:opacity-50"
            >
              {generatingTables ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <QrCode className="h-4 w-4" />
              )}
              <span>
                {generatingTables
                  ? 'Saving Permanent QRs...'
                  : tableQrCards.length === 0
                    ? 'Generate Permanent Table & Counter QRs'
                    : 'Add Missing Tables (Keep Existing)'}
              </span>
            </button>

            {tableQrCards.length > 0 && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#F6F2EB] px-4 text-xs font-extrabold text-[#17120F]"
              >
                <Printer className="h-4 w-4" />
                <span>Print Page</span>
              </button>
            )}
          </div>

          {tableQrCards.length > 0 && (
            <div>
              {!confirmClear ? (
                <button
                  type="button"
                  disabled={clearingTables}
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-red-50 px-3.5 text-xs font-extrabold text-red-700 ring-1 ring-red-200 hover:bg-red-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear All QRs &amp; Start Again</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 rounded-[14px] bg-red-50 p-2 ring-1 ring-red-300">
                  <span className="text-[11px] font-extrabold text-red-900">
                    Expire old QRs and start fresh?
                  </span>
                  <button
                    type="button"
                    disabled={clearingTables}
                    onClick={clearAllTableQrs}
                    className="min-h-[34px] rounded-full bg-red-600 px-3 text-[11px] font-extrabold text-white"
                  >
                    {clearingTables ? 'Clearing...' : 'Yes, Clear All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[34px] rounded-full bg-white px-3 text-[11px] font-bold"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {tableStatusMsg && (
          <p className="mt-3 rounded-[14px] bg-emerald-50 px-3.5 py-2.5 text-xs font-extrabold text-emerald-900 ring-1 ring-emerald-200">
            {tableStatusMsg}
          </p>
        )}

        {tableQrCards.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {tableQrCards.map((card) => (
              <div
                key={card.code}
                className="flex flex-col items-center rounded-[20px] border-2 border-[#17120F] bg-[#FAF8F4] p-3 text-center"
              >
                <span className="rounded-full bg-[#17120F] px-3 py-0.5 text-[10px] font-extrabold text-[#F2B400] uppercase">
                  {card.label}
                </span>
                <img
                  src={card.qrDataUrl}
                  alt={`QR code for ${card.label}`}
                  className="mt-2 h-32 w-32 rounded-[12px] bg-white p-1.5 shadow-sm"
                />
                <p className="mt-1.5 text-[10px] font-bold text-[#665B54]">
                  Scan to view menu &amp; order at {card.code === 'COUNTER' ? 'Counter' : `Table ${card.code}`}
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    const poster = await buildBrandedPosterPng({
                      qrUrl: card.fullUrl,
                      topBadge: shopName,
                      title: card.label,
                      subtitle:
                        card.code === 'COUNTER'
                          ? 'Scan to browse full menu & place your counter order'
                          : `Scan to browse menu & order right from Table ${card.code}`,
                      footerLine: 'Dine-In · Takeaway · Fresh Counter Bakes',
                    });
                    const fileName = `indian-bakery-${card.code.toLowerCase()}-qr.png`;
                    downloadQrPng(poster, fileName);
                    setTableStatusMsg(`Downloaded ${fileName}! Print and stick it at ${card.label}.`);
                  }}
                  className="mt-2 inline-flex min-h-[34px] w-full items-center justify-center gap-1 rounded-full bg-[#17120F] px-3 text-[11px] font-extrabold text-white"
                >
                  <Download className="h-3 w-3 text-[#F2B400]" />
                  <span>Poster PNG</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Customizable Google Review QR Standee */}
      <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex items-center gap-2">
          <Star className="h-4 w-4 fill-[#F2B400] text-[#F2B400]" />
          <h3 className="font-display text-lg uppercase text-[#17120F]">
            Customizable Google Review QR Standee
          </h3>
        </div>
        <p className="mt-0.5 text-xs text-[#665B54]">
          Paste your Google Review link (<code>g.page/r/.../review</code>) and customize the poster
          headline below. Save Settings above/below to keep it permanently, or download PNG now for
          table tents &amp; cake boxes.
        </p>

        <div className="mt-3 grid gap-4 md:grid-cols-5">
          <div className="space-y-3 md:col-span-3">
            <div>
              <label className="mb-1 block text-xs font-extrabold">
                Google Review URL (Leave empty to use Shop Google Maps Pin)
              </label>
              <input
                type="url"
                value={settingsForm.googleReviewUrl || ''}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, googleReviewUrl: e.target.value }))
                }
                placeholder="https://g.page/r/YOUR-ID/review"
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold text-[#17120F]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-extrabold">
                Custom Poster Headline (Shown on QR Standee)
              </label>
              <input
                type="text"
                maxLength={140}
                value={settingsForm.googleReviewHeadline || ''}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, googleReviewHeadline: e.target.value }))
                }
                placeholder="Loved our bakes at Indian Bakery? Scan to share an honest Google Review!"
                className="min-h-[44px] w-full rounded-[14px] bg-[#F6F2EB] px-3.5 text-xs font-bold text-[#17120F]"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={!effectiveReviewUrl}
                onClick={async () => {
                  const poster = await buildBrandedPosterPng({
                    qrUrl: effectiveReviewUrl,
                    topBadge: `${shopName} · GOOGLE REVIEW`,
                    title: 'SHARE YOUR EXPERIENCE',
                    subtitle: reviewHeadline,
                    footerLine: 'Scan Camera / Google Lens to Review',
                  });
                  downloadQrPng(poster, 'indian-bakery-google-review-qr.png');
                  setReviewStatusMsg(
                    'Downloaded indian-bakery-google-review-qr.png! Scroll down and click Review & Save Changes to keep this URL.'
                  );
                  setTimeout(() => setReviewStatusMsg(''), 4500);
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#17120F] px-5 text-xs font-extrabold text-[#F2B400] shadow disabled:opacity-45"
              >
                <Download className="h-4 w-4" />
                <span>Download Custom Review QR (PNG)</span>
              </button>
              {effectiveReviewUrl && (
                <a
                  href={effectiveReviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#F6F2EB] px-4 text-xs font-bold text-[#17120F]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Test Link</span>
                </a>
              )}
            </div>

            {reviewStatusMsg && (
              <p className="rounded-[14px] bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-900 ring-1 ring-emerald-200">
                {reviewStatusMsg}
              </p>
            )}
          </div>

          {/* Live Branded Poster Preview */}
          <div className="flex flex-col items-center justify-center rounded-[22px] border-2 border-[#F2B400] bg-[#17120F] p-4 text-center text-white md:col-span-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F2B400] px-3 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
              <Sparkles className="h-3 w-3" /> {shopName}
            </span>
            <p className="mt-2 text-xs font-extrabold leading-snug text-white">{reviewHeadline}</p>
            {reviewQrDataUrl ? (
              <img
                src={reviewQrDataUrl}
                alt="Google Review QR Code"
                className="mt-3 h-36 w-36 rounded-[14px] bg-white p-2 shadow-lg"
              />
            ) : (
              <div className="mt-3 flex h-36 w-36 items-center justify-center rounded-[14px] bg-white/10 text-xs">
                Enter URL
              </div>
            )}
            <p className="mt-2 text-[10px] font-bold text-[#F2B400] uppercase">
              Honest Customer Feedback · Counter Standee
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
