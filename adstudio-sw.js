/* AI Ad Studio was removed from SocialTush. This replaces its old service worker and removes it from visitors' browsers. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(self.registration.unregister().then(function () { return self.clients.matchAll(); }).then(function (cs) { cs.forEach(function (c) { if (c.url && c.navigate) c.navigate(c.url); }); }));
});
