// The production build supplies SHELL and VERSION.
const prefix = 'krikbuzz-shell-';
const cacheName = prefix + VERSION;
self.addEventListener('install', (event) => {
  // Activate only after the entire new build is available offline.
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.addAll(
          SHELL.map((path) => new Request(path, { cache: 'reload' })),
        ),
      )
      .then(() => self.skipWaiting()),
  );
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
      // Use current HTML online. Hashed scripts and styles stay cache-first.
      if (path === '/index.html') {
        try {
          const latest = await fetch(req, {
            cache: 'no-store',
            signal: AbortSignal.timeout(3500),
          });
          if (latest.ok) return latest;
        } catch {
          /* Restore the installed shell when offline. */
        }
      }
      return (await cache.match(path)) || fetch(req);
    })(),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  const { seq, title, body, testId } = event.data.json();
  const test = typeof testId === 'string' && testId.length === 36;
  if (
    (!test && !Number.isSafeInteger(seq)) ||
    typeof title !== 'string' ||
    typeof body !== 'string'
  )
    return;
  event.waitUntil(
    (async () => {
      // A successful call cannot tell us whether Windows presented a banner.
      const pages = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      }).catch(() => []);
      const background = !pages.some(p => p.focused && p.visibilityState === 'visible');
      let displayed = false;
      try {
        await self.registration.showNotification(title, {
          body,
          icon: '/krik-192.png',
          // Replace the old background wicket instead of stacking sticky alerts.
          tag: test ? 'krik-test-' + testId : background ? 'krik-latest-wicket' : 'krik-wicket-' + seq,
          requireInteraction: background,
          renotify: background && !test,
          silent: false,
        });
        displayed = true;
      } catch {
        // Still tell open tabs that the push arrived but display failed.
      } finally {
        for (const page of pages)
          page.postMessage({
            type: 'krik-push',
            testId,
            seq,
            title,
            body,
            displayed,
            background,
          });
      }
    })(),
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
