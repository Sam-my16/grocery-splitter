const CACHE_NAME = "cuentas-claras-v19";
const APP_SHELL = [
  "./",
  "./index.html",
  "./css/style.css?v=25",
  "./js/app.js?v=34",
  "./js/core.js",
  "./js/purchase.js",
  "./js/identity.js",
  "./js/home.js",
  "./js/supabase-config.js",
  "./vendor/papaparse.min.js",
  "./vendor/focusgroup-polyfill.min.mjs",
  "./vendor/inter-latin-wght-normal.woff2",
  "./manifest.json",
  "./icons/icon-192.png?v=4",
  "./icons/icon-512.png?v=4",
  "./icons/apple-touch-icon.png?v=4"
];
// Third-party files whose URLs pin an exact version never change, so they can
// be served from the cache and keep the installed app working offline.
const PINNED_CDNS = ["https://cdn.jsdelivr.net"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function store(request, response) {
  if (response.ok) {
    const clone = response.clone();
    caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);

  if (PINNED_CDNS.includes(url.origin)) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).then((r) => store(event.request, r)))
    );
    return;
  }
  // Supabase and anything else external: always live data, never cached.
  if (url.origin !== self.location.origin) return;

  // Own files: network first, so every module of a new deploy arrives together
  // (cache-first served a new app.js with an old core.js after deploys).
  event.respondWith(
    fetch(event.request)
      .then((response) => store(event.request, response))
      .catch(() => caches.match(event.request).then((cached) => cached || Response.error()))
  );
});
