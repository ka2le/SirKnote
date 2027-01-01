const CACHE = `sir-knote-${self.registration.scope}-v9`;
const CACHE_PREFIX = `sir-knote-${self.registration.scope}-`;
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./native-patterns.js",
  "./model.js",
  "./ledger.js",
  "./deep.js",
  "./floating.js",
  "./history.js",
  "./language.js",
  "./storage.js",
  "./icons.js",
  "./manifest.webmanifest",
  "./assets/favicon.svg",
  "./assets/instrument_sans_regular.ttf",
  "./assets/instrument_sans_medium.ttf",
  "./assets/instrument_sans_semibold.ttf",
  "./assets/plex_mono_regular.ttf",
  "./assets/plex_mono_medium.ttf",
];
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !url.pathname.startsWith(new URL("./", self.location).pathname)
  )
    return;
  // Network-first keeps releases fresh, with the installed shell available offline.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE).then((cache) => cache.put(event.request, copy)),
          );
        }
        return response;
      })
      .catch(() =>
        caches
          .match(event.request)
          .then(
            (cached) =>
              cached ||
              (event.request.mode === "navigate"
                ? caches.match("./index.html")
                : Response.error()),
          ),
      ),
  );
});
