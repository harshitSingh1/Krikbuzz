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
