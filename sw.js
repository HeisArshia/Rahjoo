/* Service worker for the Azad Kerman campus map.
   - Map data + app code (geojson, overrides, data.js, app.js, map3d-style.js, html/css): NETWORK-FIRST.
     You always get the newest file when online; the cached copy is used offline or on very slow
     connections (4 s timeout). So after you replace university_buildings.geojson you do NOT need
     to bump the cache version.
   - Photos, icons, local libraries, map tiles, CDN libraries: CACHE-FIRST (fast, works offline).
   Bump CACHE_VERSION only if you want to force-delete all old caches. */

const CACHE_VERSION = 'azad-map-v4';
const STATIC_CACHE = `static-${CACHE_VERSION}`;
const TILE_CACHE = `tiles-${CACHE_VERSION}`;
const CDN_CACHE = `cdn-${CACHE_VERSION}`;

// must exist, otherwise install fails
const CORE_ASSETS = [
  './', './index.html', './css/style.css',
  './js/app.js', './js/data.js', './js/bounds.js',
  './manifest.webmanifest',
  './lib/leaflet.css', './lib/leaflet.js', './lib/leaflet-rotate.js',
  './icons/icon-192.png', './icons/icon-512.png'
];

// cached if present, silently skipped if missing
const OPTIONAL_ASSETS = [
  './js/map3d-style.js', './js/routing.js',
  './data/university_buildings.geojson', './data/3d-overrides.json',
  './lib/maplibre-gl.js', './lib/maplibre-gl.css', './lib/turf.min.js'
];

const NETWORK_FIRST = [
  /\.geojson$/i,
  /3d-overrides\.json$/i,
  /\/data\.js$/i,
  /\/bounds\.js$/i,
  /\/app\.js$/i,
  /\/map3d-style\.js$/i,
  /\/routing\.js$/i,
  /\/style\.css$/i,
  /\/index\.html$/i
];

async function getPhotoUrlsFromData() {
  try {
    const res = await fetch('./js/data.js', { cache: 'no-store' });
    if (!res.ok) return [];
    const text = await res.text();
    const match = text.match(/const\s+DATA\s*=\s*(\[[\s\S]*?\]);/);
    if (!match) return [];
    const items = JSON.parse(match[1]);
    const photos = items.map(it => it && it.photo).filter(p => typeof p === 'string' && p.trim());
    return [...new Set(photos.map(p => (p.startsWith('./') ? p : `./${p}`)))];
  } catch (_) {
    return [];
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await cache.addAll(CORE_ASSETS);
    await Promise.allSettled(OPTIONAL_ASSETS.map(u => cache.add(u)));
    const photoUrls = await getPhotoUrlsFromData();
    await Promise.allSettled(photoUrls.map(async url => {
      if (!(await cache.match(url))) await cache.add(url);
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = [STATIC_CACHE, TILE_CACHE, CDN_CACHE];
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => !keep.includes(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isTileRequest = url =>
  url.hostname.includes('arcgisonline.com') || /mt\d*\.google\.com/.test(url.hostname);

const isCdn = url =>
  /(^|\.)unpkg\.com$|(^|\.)cdnjs\.cloudflare\.com$|(^|\.)cdn\.jsdelivr\.net$/.test(url.hostname);

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone());
    return res;
  } catch (_) {
    return Response.error();
  }
}

async function networkFirst(req, cacheName, timeoutMs = 4000) {
  const cache = await caches.open(cacheName);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const init = { signal: ctrl.signal };
    if (req.mode !== 'navigate') init.cache = 'no-cache';
    const res = await fetch(req, init);
    clearTimeout(timer);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (_) {
    clearTimeout(timer);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const idx = await cache.match('./index.html');
      if (idx) return idx;
    }
    return Response.error();
  }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (isTileRequest(url)) {
    event.respondWith(cacheFirst(req, TILE_CACHE));
    return;
  }
  if (isCdn(url)) {
    event.respondWith(cacheFirst(req, CDN_CACHE));
    return;
  }
  if (url.origin === self.location.origin) {
    const wantsFresh = req.mode === 'navigate' || NETWORK_FIRST.some(re => re.test(url.pathname));
    event.respondWith(wantsFresh ? networkFirst(req, STATIC_CACHE) : cacheFirst(req, STATIC_CACHE));
  }
});
