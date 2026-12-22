const CACHE_NAME = 'tripnote-pwa-v1.0.4';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];
const OPTIONAL_ASSETS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/pdfjs-dist@4.2.67/legacy/build/pdf.min.js',
  'https://unpkg.com/pdfjs-dist@4.2.67/legacy/build/pdf.worker.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // 앱 셸 리소스는 모두 저장되어야 새 서비스 워커를 설치한다.
    await cache.addAll(CORE_ASSETS);
    // CDN은 네트워크 상태에 따라 실패할 수 있으므로 선택 리소스로 분리한다.
    const optionalResults = await Promise.allSettled(OPTIONAL_ASSETS.map(url => cache.add(url)));
    optionalResults.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.warn('TripNote 선택 리소스 precache 실패:', OPTIONAL_ASSETS[index], result.reason);
      }
    });
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);

  // Cache-first for OpenStreetMap tiles (helpful when traveling offline)
  if (reqUrl.hostname.includes('tile.openstreetmap.org')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          const networkFetch = fetch(event.request)
            .then(async (res) => {
              if (res && (res.ok || res.type === 'opaque')) {
                try { await cache.put(event.request, res.clone()); } catch (cacheError) {
                  console.warn('TripNote 지도 타일 캐시 실패:', cacheError);
                }
              }
              return res;
            })
            .catch(() => cached || Response.error());
          return cached || networkFetch;
        })
      )
    );
    return;
  }

  // Network-first with cache fallback for app shell & CDN libraries
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.ok && (reqUrl.origin === self.location.origin || reqUrl.hostname.includes('unpkg.com'))) {
          const cloned = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, cloned));
        }
        return res;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => {
          if (cached) return cached;
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return Response.error();
        })
      )
  );
});
