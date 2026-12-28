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

async function waitForReadyServiceWorker(swPath, scope = '/') {
  const reg = await navigator.serviceWorker.register(swPath, {
    scope,
    updateViaCache: 'none',
  });
  try {
    await reg.update();
  } catch {
    // ignore transient update failure
  }
  if (reg.active) return reg;
  const ready = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise((resolve) => setTimeout(() => resolve(reg), 3500)),
  ]);
  return ready || reg;
}

function formatPushErrorMessage(err) {
  const msg = String(err?.message || err || '');
  if (msg === 'PUSH_TIMEOUT' || /push service error|AbortError/i.test(msg)) {
    return 'This browser blocked Google Push Alerts (common on Brave unless Settings → Privacy → Use Google services for push messaging is ON, or in Private/Incognito tabs). Your live on-screen order alerts will still work whenever Indian Bakery is open!';
  }
  return msg || 'Push notifications are unavailable right now. Tap Continue to use live on-screen alerts.';
}

async function subscribeWithFreshRetry(reg, cleanPublicKey) {
  const appServerKey = urlBase64ToUint8Array(cleanPublicKey);
  try {
    return await Promise.race([
      reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('PUSH_TIMEOUT')), 6000)),
    ]);
  } catch (err) {
    // Clear potentially stale subscription on AbortError / InvalidStateError and retry once
    if (/push service error|AbortError|InvalidStateError/i.test(String(err?.message || err || ''))) {
      const stale = await reg.pushManager.getSubscription().catch(() => null);
      if (stale) {
        await stale.unsubscribe().catch(() => {});
        return await Promise.race([
          reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey,
          }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('PUSH_TIMEOUT')), 5500)),
        ]);
      }
    }
    throw err;
  }
}

export async function subscribeDevicePush({ swPath, scope, appKind, publicVapidKey }) {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return { ok: false, error: 'Push notifications are not supported in this browser.' };
  }
  const cleanPublicKey = String(publicVapidKey || '').trim().replace(/^['"]|['"]$/g, '');
  if (!cleanPublicKey) {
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

  const reg = await waitForReadyServiceWorker(swPath, scope);
  if (!reg || !reg.pushManager) {
    return { ok: false, error: 'Service worker push manager is unavailable (on iPhone, install to Home Screen first).' };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    try {
      sub = await subscribeWithFreshRetry(reg, cleanPublicKey);
    } catch (err) {
      return { ok: false, error: formatPushErrorMessage(err) };
    }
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
  const cleanPublicKey = String(publicVapidKey || '').trim().replace(/^['"]|['"]$/g, '');
  if (!cleanPublicKey) {
    return { ok: false, error: 'Offer notifications are not configured on the server yet.' };
  }

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    return {
      ok: false,
      error: 'Notification permission was blocked. Allow notifications in browser Settings to get hot-batch alerts.',
    };
  }

  const activeReg = await waitForReadyServiceWorker('/customer-sw.js', '/');
  if (!activeReg || !activeReg.active || !activeReg.pushManager) {
    return {
      ok: false,
      error: 'Service worker is still finishing setup — tap once more or tap Continue.',
    };
  }

  let sub = await activeReg.pushManager.getSubscription();
  if (!sub) {
    try {
      sub = await subscribeWithFreshRetry(activeReg, cleanPublicKey);
    } catch (err) {
      return { ok: false, error: formatPushErrorMessage(err) };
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
