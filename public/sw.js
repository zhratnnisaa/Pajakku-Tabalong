const CACHE = 'pajakku-v1';
const ASET = ['/login.html', '/style.css', '/app.js', '/offline.html', '/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASET)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(nama => Promise.all(nama.filter(n => n !== CACHE).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);

  // Hanya GET dari domain sendiri; data dan foto selalu langsung ke server
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

  // Halaman: utamakan jaringan, cadangan dari cache, lalu halaman offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(res => {
          const salinan = res.clone();
          caches.open(CACHE).then(c => c.put(req, salinan));
          return res;
        })
        .catch(() => caches.match(req).then(r => r || caches.match('/offline.html')))
    );
    return;
  }

  // File statis: tampilkan dari cache, perbarui di belakang layar
  e.respondWith(
    caches.match(req).then(cache => {
      const dariJaringan = fetch(req).then(res => {
        const salinan = res.clone();
        caches.open(CACHE).then(c => c.put(req, salinan));
        return res;
      }).catch(() => cache);
      return cache || dariJaringan;
    })
  );
});