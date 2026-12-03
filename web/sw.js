// 서비스워커: 앱 셸 캐시 + 데이터는 네트워크 우선(오프라인 폴백)
const VERSION = 'v46';
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = `data-${VERSION}`;
const SHELL = [
  './',
  'index.html',
  'css/app.css',
  'js/app.js',
  'js/analysis.mjs',
  'js/calc.mjs',
  'js/charts.mjs',
  'js/data.mjs',
  'js/format.mjs',
  'js/map.mjs',
  'js/profit-model.mjs',
  'js/placelist.mjs',
  'js/rates.mjs',
  'js/signals.mjs',
  'js/vworld.mjs',
  'js/map-filter.mjs',
  'js/maplibre-loader.mjs',
  'js/locmap.mjs',
  'js/insights.mjs',
  'js/permit.mjs',
  'js/listing.mjs',
  'js/listing-lib.mjs',
  'js/proxy.mjs',
  'js/ivs.mjs',
  'js/sources.mjs',
  'manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => ![SHELL_CACHE, DATA_CACHE].includes(k)).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // 지도 분할 파일: 캐시 우선 + 배경 갱신 (하루 묵은 데이터 허용, 재방문 즉시 표시)
  if (url.origin === location.origin && url.pathname.includes('/data/map/')) {
    e.respondWith(
      caches.match(e.request).then((hit) => {
        const net = fetch(e.request)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(DATA_CACHE).then((c) => c.put(e.request, copy));
            }
            return res;
          })
          .catch(() => hit);
        return hit || net;
      }),
    );
    return;
  }
  // 데이터: 네트워크 우선, 실패 시 캐시
  if (url.origin === location.origin && url.pathname.includes('/data/')) {
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(DATA_CACHE).then((c) => c.put(e.request, copy));
          return res;
        })
        .catch(() => caches.match(e.request)),
    );
    return;
  }
  // 타일은 캐시하지 않음 (OSM 정책)
  if (url.hostname.endsWith('openstreetmap.org')) return;

  // 셸·CDN: 캐시 우선
  e.respondWith(
    caches.match(e.request).then(
      (hit) =>
        hit ||
        fetch(e.request).then((res) => {
          if (res.ok && (url.origin === location.origin || url.hostname === 'unpkg.com' || url.hostname === 'cdn.jsdelivr.net')) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        }),
    ),
  );
});
