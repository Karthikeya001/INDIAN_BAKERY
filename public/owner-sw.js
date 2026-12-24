const STATIC_ICON_CACHE = 'ib-owner-icons-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_ICON_CACHE).then((cache) =>
      cache.addAll(['/icons/owner-192.png', '/icons/owner-512.png']).catch(() => {})
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== STATIC_ICON_CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Strictly NEVER cache API, orders, payments, auth, or telemetry
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }

  if (event.request.mode === 'navigate' || url.pathname.startsWith('/owner')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }

  if (url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Indian Bakery · Owner Alert',
    body: 'New update waiting in Owner app.',
    url: '/owner',
    tag: 'ib-owner-alert',
  };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    // ignore invalid push json
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icons/owner-192.png',
      badge: '/icons/owner-192.png',
      tag: payload.tag || 'ib-owner-alert',
      renotify: true,
      requireInteraction: true,
      vibrate: [200, 100, 200],
      data: { url: payload.url || '/owner' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/owner';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes('/owner') && 'focus' in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
