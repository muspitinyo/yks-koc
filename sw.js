// YKS Koçum service worker: çevrimdışı çalışma ve bildirimler
const VERSION = 'v18';
importScripts('program.js', 'summary.js');
const CACHE = 'yks-koc-' + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'program.js', 'config.js', 'summary.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Önce ağ, olmazsa önbellek: güncellemeler hemen gelir, internet yokken de açılır
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});

// Telefondaki kayıtları okur (uygulamanın IndexedDB'si)
function readState() {
  return new Promise(res => {
    const r = indexedDB.open('yks-koc', 1);
    r.onupgradeneeded = () => { r.transaction.abort(); res(null); };
    r.onerror = () => res(null);
    r.onsuccess = () => {
      try {
        const g = r.result.transaction('kv').objectStore('kv').get('state');
        g.onsuccess = () => { res(g.result || null); r.result.close(); }; g.onerror = () => res(null);
      } catch { res(null); }
    };
  });
}
const localYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

self.addEventListener('push', e => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    let body = data.body || 'Bugünün görevleri seni bekliyor.';
    if (data.tag === 'sabah') {
      // Sabah bildirimine dünün özetini ekle
      try {
        const S = await readState();
        const sum = S && self.yksYesterday(S, self.PROGRAM, localYmd());
        if (sum) body = (sum.text.length <= 170 ? sum.text : sum.short + '.') + ' Bugünün görevleri hazır 💪';
      } catch (err) { /* özet olmazsa standart mesaj */ }
    }
    await self.registration.showNotification(data.title || 'YKS Koçum', {
      body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
      data: { url: data.url || './' }, tag: data.tag || 'yks',
    });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
