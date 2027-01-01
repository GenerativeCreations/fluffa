// Only page loads pass through here, and always to the network first, so a release is live at once.
// With no connection the visitor gets offline.html instead of the browser's error page.
const CACHE = "fluffa-offline-1";
const KEPT = ["/offline.html", "/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(KEPT)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("fluffa-") && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html")));
  } else if (new URL(request.url).pathname === "/icon-192.png") {
    event.respondWith(fetch(request).catch(() => caches.match("/icon-192.png")));
  }
});
