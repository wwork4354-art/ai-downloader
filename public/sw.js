// Self-healing Service Worker: clears stale caches and never intercepts Vite dev modules or API streams.
const CACHE_NAME = 'ai-downloader-static-v2';
const STATIC_ASSETS = ['/manifest.webmanifest', '/icon.svg', '/pwa-192x192.png', '/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API endpoints, Vite dev internals, source modules, or versioned dependency bundles
  const p = url.pathname;
  if (
    p.startsWith('/api/') ||
    p.startsWith('/@vite') ||
    p.startsWith('/@fs') ||
    p.startsWith('/@id') ||
    p.startsWith('/src/') ||
    p.startsWith('/node_modules/') ||
    url.searchParams.has('v') ||
    url.searchParams.has('t')
  ) {
    return;
  }

  // Only handle static icon/manifest requests from cache-first; leave HTML & JS bundles to network
  if (STATIC_ASSETS.includes(p)) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req))
    );
  }
});
