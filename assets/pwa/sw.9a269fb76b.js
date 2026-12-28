// Kronos service worker — offline shell cache (PWA installability).
//
// Served from ./assets/pwa/ with no Service-Worker-Allowed header, so its
// scope is this directory, not the Space page.
//
// Offline shell (M19): install precaches the manifest/icons and the app
// document (../../) into a versioned cache; same-origin GETs under this
// scope are cache-first, navigations network-first with the cached shell
// as fallback. Honest limit: while the host scopes this worker to
// assets/pwa/, the app page itself is outside the scope, so its navigation
// does not pass through here — the precache warms the shell assets and the
// fallback takes effect wherever a host grants a wider scope. Nothing is
// cached cross-origin, and non-GET requests are never intercepted.

// Replaced by client/build.mjs with the hashed precache list + version.
const PRECACHE = ["./manifest.17b5c5c155.json","./apple-touch-icon.be5c406e84.png","./icon-192.28e3a1d37c.png","./icon-512.8dda57f6bf.png","./icon-maskable-512.cbbdaafae3.png"];
const CACHE_VERSION = "8b2f63ce0c";
const CACHE_NAME = `kronos-shell-${CACHE_VERSION}`;

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      const urls = new Set(PRECACHE);
      try { urls.add(new URL("../../", self.registration.scope).href); } catch (_) { /* scope only */ }
      // addAll is atomic; one missing asset must not sink the whole shell.
      await Promise.all([...urls].map(async (url) => {
        try { await cache.add(url); } catch (_) { /* asset unavailable offline-first */ }
      }));
    } catch (_) { /* cache unavailable: app still works online */ }
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    try {
      const names = await caches.keys();
      await Promise.all(names
        .filter((name) => name.startsWith("kronos-shell-") && name !== CACHE_NAME)
        .map((name) => caches.delete(name)));
    } catch (_) { /* old caches are harmless */ }
  })());
});

function fallbackUrl() {
  try {
    return new URL("../../", self.registration.scope).href;
  } catch (_) {
    return self.registration.scope;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    // Network-first: a live page always wins; the cached shell is only an
    // offline fallback, never a stale live call.
    event.respondWith((async () => {
      try {
        return await fetch(req);
      } catch (_) {
        const cache = await caches.open(CACHE_NAME);
        const shell = await cache.match(fallbackUrl());
        if (shell) return shell;
        throw _;
      }
    })());
    return;
  }
  // Hashed shell assets under this scope: cache-first, fill on miss.
  if (!url.href.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok) {
      try { await cache.put(req, res.clone()); } catch (_) { /* quota etc. */ }
    }
    return res;
  })());
});
