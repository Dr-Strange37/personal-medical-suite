const CACHE_VERSION = "v177";
const CACHE_NAME = `medical-suite-${CACHE_VERSION}`;
const APP_FILES = [
  "./",
  "./index.html",
  "./manifest.json",
  "./sw.js",
  "./modules.js?v=118",
  "./settings-studio.js?v=1",
  "./prescription-desk.html?v=103",
  "./assets/shifa-mark.svg?v=142",
  "./assets/shifa-mark.jpg",
  "./data/shifa-clinical-templates.json.gz.b64",
  "./data/shifa-clinical-templates-part2.b64",
  "./data/shifa-clinical-templates-part3.b64",
  "./data/shifa-clinical-templates-part4.b64"
];
const APP_SCOPE = new URL("./", self.registration.scope);
const INDEX_URL = new URL("./index.html", APP_SCOPE).href;
const DESK_URL = new URL("./prescription-desk.html?v=102", APP_SCOPE).href;
const DATA_PATH = new URL("./data/", APP_SCOPE).pathname;

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_FILES.map(path => new URL(path, APP_SCOPE).href)))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key.startsWith("medical-suite-") && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    const isDesk = url.pathname === new URL("./prescription-desk.html", APP_SCOPE).pathname;
    const fallbackUrl = isDesk ? DESK_URL : INDEX_URL;
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy))
          );
        }
        return response;
      }).catch(async () =>
        await caches.match(request) ||
        await caches.match(fallbackUrl) ||
        await caches.match(INDEX_URL) ||
        await caches.match(new URL("./", APP_SCOPE).href)
      )
    );
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response && response.ok && url.pathname.startsWith(DATA_PATH)) {
        const copy = response.clone();
        event.waitUntil(
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy))
        );
      }
      return response;
    } catch {
      return Response.error();
    }
  })());
});