import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, ExternalLink, Printer, QrCode, RefreshCw, Sparkles, Star } from 'lucide-react';

async function buildBrandedPosterPng({ qrUrl, topBadge, title, subtitle, footerLine }) {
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

  // Espresso card background
  ctx.fillStyle = '#17120F';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Inner saffron border
  ctx.strokeStyle = '#F2B400';
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  // Top badge
  ctx.fillStyle = '#F2B400';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(topBadge.toUpperCase(), canvas.width / 2, 82);

  // Title
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 42px system-ui, sans-serif';
  ctx.fillText(title, canvas.width / 2, 138, 540);

  // Subtitle (wrapped up to 2 lines)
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

  // White QR frame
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

  // Bottom prompt
  ctx.fillStyle = '#F2B400';
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillText(footerLine, canvas.width / 2, 735, 560);

  ctx.fillStyle = '#BEB3A7';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.fillText('Padmavathi Colony · Mahbubnagar · Open 10 AM – 12 AM', canvas.width / 2, 780, 560);

  return canvas.toDataURL('image/png');
}

export default function AdminQrStudio({
  settingsForm,
  setSettingsForm,
  shopName = 'INDIAN BAKERY',
  defaultMapsUrl = '',
  onError,
}) {
  const [tableCount, setTableCount] = useState(8);
  const [generatingTables, setGeneratingTables] = useState(false);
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
    try {
      const codes = [
        ...Array.from({ length: Math.min(20, Math.max(1, Number(tableCount) || 6)) }, (_, i) =>
          String(i + 1)
        ),
        'COUNTER',
      ];
      const results = [];
      for (const code of codes) {
        const res = await fetch('/api/admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ action: 'sign_table_qr', tableCode: code }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.url) {
          throw new Error(json.error || `Could not sign QR for ${code}`);
        }
        const fullUrl = `${origin}${json.url}`;
        const qrDataUrl = await QRCode.toDataURL(fullUrl, {
          width: 220,
          margin: 1,
          color: { dark: '#17120F', light: '#FFFFFF' },
        });
        results.push({
          code,
          label: code === 'COUNTER' ? 'COUNTER ORDER DESK' : `TABLE ${code}`,
          fullUrl,
          qrDataUrl,
        });
      }
      setTableQrCards(results);
      setTableStatusMsg(
        `Generated ${Math.max(0, results.length - 1)} Table QR(s) + 1 Counter QR! Tap "Print Page" or download any "Poster PNG" below.`
      );
    } catch (err) {
      if (onError) onError(err.message || 'Could not generate signed Table QRs.');
    } finally {
      setGeneratingTables(false);
    }
  };

  const downloadPng = (dataUrl, filename) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-4">
      {/* 1. Printable Signed Table & Counter QR Generator */}
      <section className="rounded-[24px] bg-white p-4 soft-card-shadow sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-extrabold tracking-wider text-[#A05D29] uppercase">
              Table Stickers &amp; Counter Ordering Standees
            </p>
            <h3 className="font-display text-lg uppercase text-[#17120F]">
              Table &amp; Counter QR Studio
            </h3>
            <p className="mt-0.5 text-xs text-[#665B54]">
              Print and stick a signed QR on every table and the counter glass. Scanning skips the
              door intro, fills the Table # automatically, and unlocks in-shop ordering without GPS.
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2.5">
          <div>
            <label className="mb-1 block text-xs font-extrabold text-[#17120F]">
              Number of Tables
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
            disabled={generatingTables}
            onClick={generateAllTableQrs}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#17120F] px-5 text-xs font-extrabold text-[#F2B400] shadow disabled:opacity-50"
          >
            {generatingTables ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <QrCode className="h-4 w-4" />
            )}
            <span>
              {generatingTables ? 'Signing Table QRs...' : 'Generate Table & Counter QRs'}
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
                    downloadPng(poster, fileName);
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
                  downloadPng(poster, 'indian-bakery-google-review-qr.png');
                  setReviewStatusMsg('Downloaded indian-bakery-google-review-qr.png! Scroll down and click Review & Save Changes to keep this URL.');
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
