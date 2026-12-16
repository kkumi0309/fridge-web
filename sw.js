// 앱 화면만 캐시해서 빨리 열리게 합니다. 데이터(Supabase)와 /api는 항상 인터넷에서 가져옵니다.
const CACHE = 'fridge-v4';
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

// 푸시 알림 받기
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || '🧊 우리집 냉장고', {
    body: d.body || '냉장고를 확인해 보세요', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
    tag: 'fridge-daily', data: { url: d.url || '/' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    for (const w of ws) if ('focus' in w) return w.focus();
    return clients.openWindow(e.notification.data?.url || '/');
  }));
});
