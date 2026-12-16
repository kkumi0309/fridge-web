// 앱 화면만 캐시해서 빨리 열리게 합니다. 데이터(Supabase)와 /api는 항상 인터넷에서 가져옵니다.
const CACHE = 'fridge-v3';
const SHELL = ['/', '/index.html', '/app.js', '/config.js', '/manifest.webmanifest', '/recipes.json',
  '/icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // 새 버전을 먼저 시도하고, 오프라인이면 캐시
  e.respondWith(
    fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('/index.html')))
  );
});
