self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Customer offers & fresh-batch Web Push (zero caching of live /api/ endpoints)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Fresh Bakes at INDIAN BAKERY',
    body: 'Hot items & special counter offers waiting in Padmavathi Colony!',
    url: '/',
    tag: 'ib-customer-offer',
  };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    // ignore malformed payload
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icons/counter-192.png',
      badge: '/icons/counter-192.png',
      tag: payload.tag || 'ib-customer-offer',
      renotify: true,
      data: { url: payload.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url && !client.url.includes('/owner') && !client.url.includes('/counter') && 'focus' in client) {
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
