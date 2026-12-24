import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AlertTriangle, Check, Copy, ExternalLink, QrCode } from 'lucide-react';

export default function UpiQrCard({
  upiId = '',
  upiName = 'INDIAN BAKERY',
  amount = 0,
  note = 'Indian Bakery Order',
  utr = '',
  onUtrChange,
}) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);

  const cleanUpi = String(upiId || '').trim();
  const safeAmount = Math.max(1, Math.round(Number(amount) || 0));
  const upiUri = cleanUpi
    ? `upi://pay?pa=${encodeURIComponent(cleanUpi)}&pn=${encodeURIComponent(
        upiName || 'INDIAN BAKERY'
      )}&am=${safeAmount}&cu=INR&tn=${encodeURIComponent(note.slice(0, 45))}`
    : '';

  useEffect(() => {
    let active = true;
    if (!upiUri) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(upiUri, { width: 220, margin: 1, color: { dark: '#0E0C0E', light: '#FFFFFF' } })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [upiUri]);

  if (!cleanUpi) {
    return (
      <div className="rounded-[18px] border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-[var(--ink)]">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold">Store UPI ID not configured yet</p>
            <p className="mt-1 text-[var(--ink-muted)]">
              The bakery owner must set a verified UPI ID inside the Owner Console (`/admin` →
              Settings) before UPI prepayment orders can be submitted.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-[20px] border border-[var(--accent)]/35 bg-[var(--card)] p-4 soft-card-shadow">
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="flex shrink-0 flex-col items-center">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`UPI QR to pay ₹${safeAmount} to ${upiName}`}
              className="h-32 w-32 rounded-[14px] bg-white p-1.5 shadow ring-1 ring-black/10"
            />
          ) : (
            <div className="flex h-32 w-32 items-center justify-center rounded-[14px] bg-[var(--surface)]">
              <QrCode className="h-10 w-10 text-[var(--ink-muted)]" />
            </div>
          )}
          <span className="mt-1.5 text-[11px] font-extrabold text-[var(--accent)]">
            Pay ₹{safeAmount}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div>
            <p className="text-[11px] font-bold tracking-wider text-[var(--ink-muted)] uppercase">
              Step 1 · Pay via any UPI App
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <code className="rounded-lg bg-[var(--surface)] px-2.5 py-1 text-xs font-bold text-[var(--ink)]">
                {cleanUpi}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(cleanUpi).then(() => {
                    setCopiedUpi(true);
                    setTimeout(() => setCopiedUpi(false), 1800);
                  });
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-1 text-[11px] font-bold text-[var(--ink)] hover:opacity-80"
              >
                {copiedUpi ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                <span>{copiedUpi ? 'Copied' : 'Copy UPI'}</span>
              </button>
              <a
                href={upiUri}
                className="inline-flex items-center gap-1 rounded-full bg-[#0E0C0E] px-3 py-1 text-[11px] font-bold text-white"
              >
                <span>Open UPI App</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          <div>
            <label
              htmlFor="upi-utr-input"
              className="block text-[11px] font-bold tracking-wider text-[var(--ink)] uppercase"
            >
              Step 2 · Enter 12-Digit UPI UTR / Ref No. *
            </label>
            <input
              id="upi-utr-input"
              type="text"
              inputMode="numeric"
              maxLength={22}
              value={utr}
              onChange={(e) => onUtrChange(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase())}
              placeholder="e.g. 435812904411"
              className="mt-1 min-h-[42px] w-full rounded-[12px] bg-[var(--surface)] px-3 text-sm font-extrabold tracking-wider text-[var(--ink)] placeholder:font-normal placeholder:tracking-normal focus:outline-2 focus:outline-[var(--accent)]"
            />
            <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
              After paying ₹{safeAmount}, paste the 12-digit UTR from GPay / PhonePe / Paytm. Counter
              verifies and starts preparing immediately.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
