// Hält die Oberfläche offline bereit. Daten kommen immer frisch vom Server.
const CACHE = "ioniq-1.1.0";
const SHELL = ["/ioniq/", "/ioniq/static/app.css?v=1.1.0", "/ioniq/static/app.js?v=1.1.0", "/ioniq/static/vendor/inter.woff2", "/ioniq/static/icons/icon-192.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("ioniq-") && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith("/ioniq/")) return;
  if (e.request.mode === "navigate") {
    e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put("/ioniq/", copy)); return r; }).catch(() => caches.match("/ioniq/")));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
    if (r.ok && u.pathname.startsWith("/ioniq/static/")) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  })));
});
