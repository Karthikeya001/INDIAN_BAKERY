import { urlBase64ToUint8Array } from './counterAlerts';

export { urlBase64ToUint8Array };

export function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator?.standalone === true
  );
}

export function getInstallPlatform() {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export async function registerAppServiceWorker({ swPath, scope }) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const reg = await navigator.serviceWorker.register(swPath, {
      scope,
      updateViaCache: 'none',
    });
    return reg;
  } catch {
    return null;
  }
}

export async function requestCounterWakeLock() {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
    return { supported: false, sentinel: null };
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    return { supported: true, sentinel };
  } catch {
    return { supported: true, sentinel: null };
  }
}

export async function subscribeDevicePush({ swPath, scope, appKind, publicVapidKey }) {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return { ok: false, error: 'Push notifications are not supported in this browser.' };
  }
  if (!publicVapidKey) {
    return {
      ok: false,
      error: 'Push keys (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY) are not configured on Vercel yet.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      error: 'Notification permission denied. Enable notifications in browser/iPhone Settings.',
    };
  }

  const reg = (await registerAppServiceWorker({ swPath, scope })) || (await navigator.serviceWorker.ready);
  if (!reg || !reg.pushManager) {
    return { ok: false, error: 'Service worker push manager is unavailable (on iPhone, install to Home Screen first).' };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicVapidKey),
    });
  }

  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      action: 'subscribe_push',
      appKind,
      subscription: sub.toJSON(),
    }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: json.error || 'Could not register push subscription.' };
  }
  return { ok: true, subscription: sub };
}

/**
 * Waits cleanly until a freshly registered Service Worker is active so PushManager.subscribe()
 * never throws "Subscription failed - no active Service Worker".
 */
async function waitForActiveServiceWorker(swPath, scope = '/') {
  const reg = await navigator.serviceWorker.register(swPath, { scope });
  if (reg.active) return reg;

  const deadline = Date.now() + 2600;
  while (Date.now() < deadline) {
    if (reg.active) return reg;
    await new Promise((r) => setTimeout(r, 140));
  }
  return reg;
}

export async function subscribeCustomerOfferPush({ publicVapidKey }) {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return {
      ok: false,
      error: 'On iPhone: tap Share → Add to Home Screen first to turn on phone notifications.',
    };
  }
  if (!publicVapidKey) {
    return { ok: false, error: 'Offer notifications are not configured on the server yet.' };
  }

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    return {
      ok: false,
      error: 'Notification permission was blocked. Allow notifications in browser Settings to get hot-batch alerts.',
    };
  }

  const activeReg = await waitForActiveServiceWorker('/customer-sw.js', '/');
  if (!activeReg || !activeReg.active || !activeReg.pushManager) {
    return {
      ok: false,
      error: 'Service worker is still finishing setup — tap once more or tap Maybe later.',
    };
  }

  let sub = await activeReg.pushManager.getSubscription();
  if (!sub) {
    try {
      sub = await Promise.race([
        activeReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicVapidKey),
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('PUSH_TIMEOUT')), 5500)
        ),
      ]);
    } catch (err) {
      if (err?.message === 'PUSH_TIMEOUT') {
        return {
          ok: false,
          error:
            'Your browser push service did not respond (in Brave, turn on "Use Google services for push messaging" in Settings). You can skip for now!',
        };
      }
      return {
        ok: false,
        error: err?.message || 'Push service is blocked in this browser. Tap Maybe later to continue.',
      };
    }
  }

  const res = await fetch('/api/store', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ eventType: 'subscribe_customer_push', subscription: sub.toJSON() }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, error: json.error || 'Could not save alert subscription.' };
  }
  return { ok: true, subscription: sub };
}
