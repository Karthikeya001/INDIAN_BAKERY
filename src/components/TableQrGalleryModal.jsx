import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Download,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';

export async function buildBrandedPosterPng({ qrUrl, topBadge, title, subtitle, footerLine }) {
  const qrDataUrl = await QRCode.toDataURL(qrUrl, {
    width: 420,
    margin: 2,
    color: { dark: '#17120F', light: '#FFFFFF' },
  });

  if (typeof document === 'undefined') return qrDataUrl;

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 840;
  const ctx = canvas.getContext('2d');
  if (!ctx) return qrDataUrl;

  ctx.fillStyle = '#17120F';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#F2B400';
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.fillStyle = '#F2B400';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(topBadge.toUpperCase(), canvas.width / 2, 82);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.fillText(title, canvas.width / 2, 138, 540);

  ctx.fillStyle = '#F5EDE0';
  ctx.font = '600 21px system-ui, sans-serif';
  const words = String(subtitle || '').split(/\s+/);
  let line1 = '';
  let line2 = '';
  for (const w of words) {
    if ((line1 + ' ' + w).trim().length <= 42) line1 = (line1 + ' ' + w).trim();
    else line2 = (line2 + ' ' + w).trim();
  }
  ctx.fillText(line1, canvas.width / 2, 184, 540);
  if (line2) ctx.fillText(line2.slice(0, 44), canvas.width / 2, 212, 540);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(110, 245, 420, 420);

  await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 125, 260, 390, 390);
      resolve();
    };
    img.onerror = resolve;
    img.src = qrDataUrl;
  });

  ctx.fillStyle = '#F2B400';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(footerLine, canvas.width / 2, 735, 560);

  ctx.fillStyle = '#BEB3A7';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('Padmavathi Colony · Mahbubnagar · Open 10 AM – 12 AM', canvas.width / 2, 780, 560);

  return canvas.toDataURL('image/png');
}

export function downloadQrPng(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export default function TableQrGalleryModal({
  savedTableQrs = [],
  tableQrEpoch = 1,
  shopName = 'INDIAN BAKERY',
  isOwner = false,
  onGenerateMore,
  onClearAll,
  onClose,
}) {
  const [renderedCards, setRenderedCards] = useState([]);
  const [tableCount, setTableCount] = useState(() =>
    Math.max(8, savedTableQrs.filter((q) => q.code !== 'COUNTER').length || 8)
  );
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://indianbakery-eta.vercel.app';

  useEffect(() => {
    let active = true;
    Promise.all(
      (savedTableQrs || []).map(async (entry) => {
        const fullUrl = entry.url?.startsWith('http') ? entry.url : `${origin}${entry.url}`;
        const qrDataUrl = await QRCode.toDataURL(fullUrl, {
          width: 240,
          margin: 1,
          color: { dark: '#17120F', light: '#FFFFFF' },
        });
        return { ...entry, fullUrl, qrDataUrl };
      })
    )
      .then((list) => {
        if (active) setRenderedCards(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [savedTableQrs, origin]);

  const handleGenerate = async () => {
    if (!isOwner || !onGenerateMore || busy) return;
    setBusy(true);
    setErrMsg('');
    setStatusMsg('');
    try {
      const res = await onGenerateMore(Math.min(20, Math.max(1, Number(tableCount) || 8)));
      if (res?.ok) {
        setStatusMsg(
          res.addedCount > 0
            ? `Added ${res.addedCount} new locked QR(s)! Existing Table QRs were kept unchanged.`
            : `All ${savedTableQrs.length} existing QRs are already locked and unchanged.`
        );
      } else {
        setErrMsg(res?.error || 'Could not generate Table QRs.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClearConfirmed = async () => {
    if (!isOwner || !onClearAll || busy) return;
    setBusy(true);
    setErrMsg('');
    setStatusMsg('');
    try {
      const res = await onClearAll();
      setConfirmClear(false);
      if (res?.ok) {
        setStatusMsg('Cleared all QRs! Old printed stickers are now expired. Generate a fresh batch anytime.');
      } else {
        setErrMsg(res?.error || 'Could not clear Table QRs.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="All Table and Counter QR Codes"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="max-h-[94vh] w-full max-w-5xl overflow-y-auto rounded-t-[28px] bg-[#FAF7F2] p-5 text-[#17120F] shadow-2xl sm:rounded-[28px] sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-black/10 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#17120F] px-3 py-1 text-[10px] font-extrabold text-[#F2B400] uppercase">
                <Lock className="h-3 w-3" />
                Permanent Locked QRs · Batch v{tableQrEpoch}
              </span>
              {!isOwner && (
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-900 uppercase">
                  Counter View Only (Owner Controls Generation)
                </span>
              )}
            </div>
            <h2 className="font-display mt-2 text-2xl uppercase sm:text-3xl">
              All Table &amp; Counter QRs ({renderedCards.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#665B54]">
              Once generated by the Owner, these QRs stay locked forever unless the Owner clears them.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {renderedCards.length > 0 && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#17120F] px-4 text-xs font-extrabold text-[#F2B400]"
              >
                <Printer className="h-4 w-4" />
                <span>Print All QRs</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Table QRs modal"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Owner-Only Controls */}
        {isOwner && (
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-[20px] bg-white p-4 shadow-sm ring-1 ring-black/8">
            <div className="flex flex-wrap items-end gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-extrabold uppercase text-[#665B54]">
                  Tables Needed (1–20)
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={tableCount}
                  onChange={(e) => setTableCount(e.target.value)}
                  className="min-h-[42px] w-24 rounded-[12px] bg-[#F6F2EB] px-3 text-sm font-extrabold"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleGenerate}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#17120F] px-5 text-xs font-extrabold text-[#F2B400] disabled:opacity-50"
              >
                {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
                <span>
                  {renderedCards.length === 0
                    ? 'Generate Permanent QRs'
                    : 'Add Missing Tables (Keep Existing)'}
                </span>
              </button>
            </div>

            {renderedCards.length > 0 && (
              <div>
                {!confirmClear ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClear(true)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-red-50 px-4 text-xs font-extrabold text-red-700 ring-1 ring-red-200 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear All QRs &amp; Start Again</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 rounded-[14px] bg-red-50 p-2 ring-1 ring-red-300">
                    <span className="text-[11px] font-extrabold text-red-900">
                      Expire all old printed QRs?
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleClearConfirmed}
                      className="min-h-[34px] rounded-full bg-red-600 px-3 text-[11px] font-extrabold text-white"
                    >
                      Yes, Clear &amp; Reset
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
        )}

        {statusMsg && (
          <p className="mt-3 rounded-[14px] bg-emerald-50 px-4 py-2.5 text-xs font-extrabold text-emerald-900 ring-1 ring-emerald-200">
            {statusMsg}
          </p>
        )}
        {errMsg && (
          <p className="mt-3 rounded-[14px] bg-red-50 px-4 py-2.5 text-xs font-extrabold text-red-900 ring-1 ring-red-200">
            {errMsg}
          </p>
        )}

        {renderedCards.length === 0 ? (
          <div className="mt-6 rounded-[24px] border border-dashed border-black/20 bg-white p-10 text-center">
            <QrCode className="mx-auto h-10 w-10 text-[#A05D29]" />
            <p className="mt-2 font-display text-xl uppercase">No Table QRs Generated Yet</p>
            <p className="mt-1 text-xs text-[#665B54]">
              {isOwner
                ? 'Choose how many tables you have above and click "Generate Permanent QRs" to save them for both IB Owner & IB Counter.'
                : 'Ask the Bakery Owner to generate the Table & Counter QRs in IB Owner first.'}
            </p>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {renderedCards.map((card) => (
              <div
                key={card.code}
                className="flex flex-col items-center rounded-[22px] border-2 border-[#17120F] bg-white p-3.5 text-center shadow-sm"
              >
                <span className="rounded-full bg-[#17120F] px-3 py-0.5 text-[10px] font-extrabold text-[#F2B400] uppercase">
                  {card.label}
                </span>
                <img
                  src={card.qrDataUrl}
                  alt={`QR code for ${card.label}`}
                  className="mt-2.5 h-36 w-36 rounded-[12px] bg-white p-1 ring-1 ring-black/10"
                />
                <p className="mt-1.5 text-[10px] font-bold text-[#665B54]">
                  {card.code === 'COUNTER'
                    ? 'Counter Ordering QR'
                    : `Auto-selects Table ${card.code}`}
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
                    setStatusMsg(`Downloaded ${fileName}!`);
                  }}
                  className="mt-2.5 inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-full bg-[#17120F] px-3 text-[11px] font-extrabold text-white"
                >
                  <Download className="h-3.5 w-3.5 text-[#F2B400]" />
                  <span>Poster PNG</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
