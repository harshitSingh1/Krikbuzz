// The production build supplies SHELL and VERSION.
const prefix = 'krikbuzz-shell-';
const cacheName = prefix + VERSION;
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(SHELL)));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && name !== cacheName)
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (
    req.method !== 'GET' ||
    url.origin !== self.location.origin ||
    req.headers.has('authorization')
  )
    return;
  const path =
    req.mode === 'navigate' && url.pathname === '/'
      ? '/index.html'
      : url.pathname;
  if (!SHELL.includes(path)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      return (await cache.match(path)) || fetch(req);
    })(),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  const { seq, title, body } = event.data.json();
  if (
    !Number.isSafeInteger(seq) ||
    typeof title !== 'string' ||
    typeof body !== 'string'
  )
    return;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/krik-192.png',
      tag: 'krik-wicket-' + seq,
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const app = windows.find((w) => new URL(w.url).pathname === '/');
      if (app) return app.focus();
      return self.clients.openWindow('/');
    })(),
  );
});
