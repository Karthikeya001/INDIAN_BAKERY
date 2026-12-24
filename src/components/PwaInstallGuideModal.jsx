import React from 'react';
import { Bell, Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { getInstallPlatform, isStandalonePwa } from '../utils/pwaInstall';

export default function PwaInstallGuideModal({
  appName,
  appRoute,
  deferredPrompt,
  onTriggerNativeInstall,
  onClose,
}) {
  const platform = getInstallPlatform();
  const alreadyInstalled = isStandalonePwa();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Install ${appName}`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white p-5 text-[#17120F] shadow-2xl sm:rounded-[28px]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#17120F] text-[#F2B400]">
              <Smartphone className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[11px] font-extrabold tracking-wider text-[#A05D29] uppercase">
                Private Install · No Play/App Store
              </p>
              <h2 className="font-display text-xl uppercase">{appName}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F6F2EB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {alreadyInstalled && (
          <div className="mt-3 rounded-[16px] bg-emerald-50 p-3 text-xs font-bold text-emerald-900 ring-1 ring-emerald-200">
            This device is already running {appName} as an installed app!
          </div>
        )}

        {deferredPrompt && (
          <button
            type="button"
            onClick={onTriggerNativeInstall}
            className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 text-sm font-extrabold text-white shadow-lg"
          >
            <Download className="h-4 w-4" />
            <span>Install {appName} Now (1-Tap)</span>
          </button>
        )}

        <div className="mt-4 space-y-3 text-xs">
          <div
            className={`rounded-[18px] p-4 ${
              platform === 'android' ? 'bg-[#FFF8E1] ring-2 ring-[#F2B400]' : 'bg-[#F6F2EB]'
            }`}
          >
            <p className="font-extrabold uppercase text-[#17120F]">
              Android (Chrome Browser)
            </p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[#4B423D]">
              <li>
                Open <strong>{appRoute}</strong> in <strong>Google Chrome</strong> and sign in with
                your Bakery Google account.
              </li>
              <li>
                Tap the top-right menu <MoreVertical className="inline h-3.5 w-3.5" />{' '}
                <strong>(3 dots)</strong>.
              </li>
              <li>
                Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong> →{' '}
                <strong>Install</strong>).
              </li>
              <li>
                Open <strong>{appName}</strong> from your home screen and tap{' '}
                <strong>Enable Push Alerts</strong>.
              </li>
            </ol>
          </div>

          <div
            className={`rounded-[18px] p-4 ${
              platform === 'ios' ? 'bg-[#FFF8E1] ring-2 ring-[#F2B400]' : 'bg-[#F6F2EB]'
            }`}
          >
            <p className="font-extrabold uppercase text-[#17120F]">
              iPhone / iPad (Safari · iOS 16.4+)
            </p>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-[#4B423D]">
              <li>
                Open <strong>{appRoute}</strong> in <strong>Safari</strong> (not Chrome or
                WhatsApp) and sign in.
              </li>
              <li>
                Tap the bottom <Share className="inline h-3.5 w-3.5" /> <strong>Share</strong>{' '}
                button.
              </li>
              <li>
                Scroll down and tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.
              </li>
              <li>
                <Bell className="inline h-3.5 w-3.5 text-emerald-700" /> Launch{' '}
                <strong>{appName}</strong> from your Home Screen icon, then tap{' '}
                <strong>Enable Push Alerts</strong> so Apple allows push alerts.
              </li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
