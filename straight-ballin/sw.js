const cacheName = 'straight-ballin-static-v4';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([
    './index.html', './style.css', './app.js', './domain.js', './config.js', './club-logo.jpg', './icon-192.png', './icon-512.png', './apple-touch-icon-180.png', './manifest.webmanifest'
  ])));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('straight-ballin-static-') && key !== cacheName)
    .map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && url.pathname.startsWith(new URL(self.registration.scope).pathname)) {
    event.respondWith(fetch(event.request).catch(() => caches.match('./index.html')));
  } else if (['style.css','app.js','domain.js','config.js','club-logo.jpg','icon-192.png','icon-512.png','apple-touch-icon-180.png','manifest.webmanifest'].some(asset => url.href === new URL(asset, self.registration.scope).href)) {
    event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
  }
});
