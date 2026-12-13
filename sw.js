// AsterDarts – Service Worker: App-Dateien zwischenspeichern, damit sie offline läuft
const CACHE = 'asterdarts-v4';
const FILES = [
  './', './index.html', './manifest.webmanifest', './css/style.css',
  './js/board.js', './js/caller.js', './js/game.js', './js/camera.js', './js/app.js',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Zuerst Netz (damit Änderungen sofort ankommen), sonst Cache
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })   // immer beim Server nachfragen, ob es eine neue Version gibt
      .then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request))
  );
});
