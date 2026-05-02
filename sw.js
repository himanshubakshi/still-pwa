/**
 * sw.js — Service worker for Still PWA.
 *
 * Strategy: cache-first for all static assets.
 * Total payload ~12 KB — cache the whole app on install.
 */

const CACHE = 'still-v1.0.0';

const PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './aura.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// -----------------------------------------------------------------------
// Install — pre-cache all static files
// -----------------------------------------------------------------------
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

// -----------------------------------------------------------------------
// Activate — delete old caches
// -----------------------------------------------------------------------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(
        names.filter(n => n !== CACHE).map(n => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

// -----------------------------------------------------------------------
// Fetch — cache-first, network fallback
// -----------------------------------------------------------------------
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;

      return fetch(event.request).then(response => {
        if (!response || response.status !== 200 || response.type === 'opaque') {
          return response;
        }
        const clone = response.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, clone));
        return response;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
