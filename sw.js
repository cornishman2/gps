const CACHE_NAME = "detekta-cache-v232"; // <-- bump this on every deployment
const MAP_PICTURE_CACHE = "detekta-map-pictures-v1";  // map pictures you have viewed
const OFFLINE_CACHE = "detekta-offline-areas-v1";      // V3.94: areas saved in Explore - never trimmed
// Since V1.31 every library is built into index.html, so this list is
// everything the app needs to run with no signal.
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./privacy.html",
  "./assets/icon-192.png",
  "./assets/geotiff.js",
  "./assets/icon-512.png",
  "./assets/dig-it-hero.png"
];
// Install: pre-cache app shell.
// Each file is added on its own, so one missing picture can't stop the
// whole app being saved for offline use.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        APP_SHELL.map((url) => cache.add(new Request(url, { cache: "reload" })).catch((err) => {
          console.warn("SW: could not pre-cache", url, err);
        }))
      ))
      .then(() => self.skipWaiting())
  );
});
// Activate: cleanup old caches + take control
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      // Only Detekta's own old app caches are removed. Saved map pictures and
      // offline areas are kept, and other apps on this origin (Trekta, Stone
      // Botherer) are never touched.
      await Promise.all(
        keys.map((key) => (key.startsWith("detekta-cache-") && key !== CACHE_NAME ? caches.delete(key) : Promise.resolve()))
      );
      await self.clients.claim();
    })()
  );
});
// Helper: network-first (good for HTML so updates land)
// V3.99 (as Trekta V2.032): fetch by address, never adding options to the navigation request. Chrome refuses those,
// and the old code then fell back to the saved page, so phones could stay on, or go back to, an older version.
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const savedCopy = async () => (await cache.match(request, { ignoreSearch: true }))
    || (await cache.match("./index.html"))
    || (await cache.match("./"));
  try {
    const fresh = await fetch(request.url, { cache: "no-store", credentials: "same-origin" });
    if (fresh && fresh.ok && fresh.type === "basic") {
      const scope = new URL(self.registration.scope).pathname, path = new URL(request.url).pathname;
      if (path === scope || path === scope + "index.html") {
        await cache.put("./index.html", fresh.clone());
        await cache.put("./", fresh.clone());
      } else {
        await cache.put(request.url, fresh.clone());
      }
      return fresh;
    }
    return (await savedCopy()) || fresh;
  } catch (err) {
    const cached = await savedCopy();
    return cached || Promise.reject(err);
  }
}
// Helper: cache-first (good for icons/assets)
async function cacheFirst(request) {
  const own = await caches.open(CACHE_NAME);
  const cached = await own.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh && fresh.ok && fresh.type === "basic") {
    const cache = await caches.open(CACHE_NAME);
    cache.put(request, fresh.clone());
  }
  return fresh;
}
self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Only handle GET
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Only same-origin requests (avoid caching third-party)
  if (url.origin !== self.location.origin) return;
  // Treat navigations + HTML as network-first so index updates
  const isNavigation = req.mode === "navigate";
  const isHtml = req.headers.get("accept")?.includes("text/html");
  if (isNavigation || isHtml || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html")) {
    event.respondWith(networkFirst(req));
    return;
  }
  // Everything else: cache-first
  event.respondWith(cacheFirst(req));
});
