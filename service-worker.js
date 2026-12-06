/* Service worker : met tous les fichiers en cache pour l'usage hors ligne.
   Si tu modifies un fichier, change le numéro de VERSION pour forcer la mise à jour. */
const VERSION = 'v3';
const CACHE = 'cockpit-' + VERSION;
const FICHIERS = ['./', './index.html', './style.css', './db.js', './app.js', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(noms => Promise.all(noms.filter(n => n !== CACHE).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});
// Cache d'abord, réseau en secours
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
