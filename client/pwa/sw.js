// Kronos service worker — Web Push alerts only.
//
// Served from ./assets/pwa/ with no Service-Worker-Allowed header, so its
// scope is this directory, not the Space page. Push events are still
// delivered to this registration, and the page subscribes through the
// registration returned by register() (never navigator.serviceWorker.ready,
// which would wait forever for a worker covering the page).

self.addEventListener("install", () => {
  self.skipWaiting();
});

function fallbackUrl() {
  try {
    return new URL("../../", self.registration.scope).href;
  } catch (_) {
    return self.registration.scope;
  }
}

// Only same-origin URLs may be opened/shown: a push payload must never steer
// a notification click (or icon fetch) to an arbitrary site.
function sameOriginUrl(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value, fallbackUrl());
    return url.origin === self.location.origin ? url.href : null;
  } catch (_) {
    return null;
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = {};
  }
  if (!data || typeof data !== "object") data = {};
  const title = typeof data.title === "string" && data.title ? data.title : "Kronos";
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    data: { url: sameOriginUrl(data.url) ?? fallbackUrl() },
  };
  if (typeof data.tag === "string" && data.tag) options.tag = data.tag;
  const icon = sameOriginUrl(data.icon);
  if (icon) options.icon = icon;
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = sameOriginUrl(data.url) ?? fallbackUrl();
  event.waitUntil((async () => {
    try {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of open) {
        if (client.url === target || client.url.startsWith(target)) {
          if (typeof client.focus === "function") return client.focus();
        }
      }
    } catch (_) { /* fall through to openWindow */ }
    if (self.clients.openWindow) return self.clients.openWindow(target);
    return undefined;
  })());
});
