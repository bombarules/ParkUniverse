// Keeps the app working with weak or no signal: try the network for up to 3 seconds, otherwise open the saved copy
// right away (the network copy still finishes in the background and is used next time).
const C = "ppc-phone-v36", FILES = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "vendor/qrcode.js", "vendor/jsqr.js"];
self.addEventListener("install", e => { e.waitUntil(caches.open(C).then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;   // ParkUniverse, weather and maps go straight to the network
  const net = fetch(e.request).then(r => { if (r && r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); } return r; });
  e.waitUntil(net.catch(() => {}));
  const saved = caches.match(e.request, {ignoreSearch: true}).then(r => r || (e.request.mode === "navigate" ? caches.match("index.html") : null));
  e.respondWith(new Promise(resolve => {
    let done = false; const give = r => { if (!done && r) { done = true; resolve(r); } };
    net.then(give, () => saved.then(r => give(r || new Response("Offline", {status: 503}))));
    setTimeout(() => saved.then(give), 3000);
  }));
});
