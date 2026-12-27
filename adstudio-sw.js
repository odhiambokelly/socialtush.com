/* SocialTush AI Ad Studio: cross-origin isolation for /ai-ad-generator only.
 * GitHub Pages cannot send COOP/COEP headers, which browsers require before the AI model may use
 * several CPU threads (SharedArrayBuffer). This worker adds them to responses for pages it controls.
 * It is registered with scope "/ai-ad-generator" so no other SocialTush page is affected.
 * COEP "credentialless" lets public cross-origin files (fonts, the model files on Hugging Face) load normally. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  var r = e.request;
  if (r.cache === 'only-if-cached' && r.mode !== 'same-origin') return;
  var url = new URL(r.url);
  if (url.origin !== self.location.origin) return; // cross-origin requests go straight to the network
  e.respondWith(fetch(r).then(function (res) {
    if (res.status === 0 || res.type === 'opaque' || res.type === 'opaqueredirect') return res;
    var h = new Headers(res.headers);
    h.set('Cross-Origin-Embedder-Policy', 'credentialless');
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }).catch(function (err) { return new Response('Network error: ' + err.message, { status: 502 }); }));
});
