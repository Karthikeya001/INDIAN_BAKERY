const STATIC_ICON_CACHE = 'ib-counter-icons-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_ICON_CACHE).then((cache) =>
      cache.addAll(['/icons/counter-192.png', '/icons/counter-512.png']).catch(() => {})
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

  // Strictly NEVER cache API, orders, payments, or live kitchen state
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
    return;
  }

  if (event.request.mode === 'navigate' || url.pathname.startsWith('/counter')) {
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
    title: 'New Order · Indian Bakery',
    body: 'Open IB Counter to confirm & check payment.',
    url: '/counter',
    tag: 'ib-counter-order',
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
      icon: '/icons/counter-192.png',
      badge: '/icons/counter-192.png',
      tag: payload.tag || 'ib-counter-order',
      renotify: true,
      requireInteraction: true,
      vibrate: [300, 120, 300, 120, 450],
      data: { url: '/counter' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes('/counter') && 'focus' in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow('/counter');
    })
  );
});
