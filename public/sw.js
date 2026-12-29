/*
 * OZRAN service worker. Makes the installed app start fast and show a clear offline page.
 *
 * What it caches: only the app shell's static build files (/_next/static, hashed and immutable), the icons and the offline page.
 * What it NEVER caches: /api/* (prices, balances, quotes, transactions, sessions), cross-origin requests (RPC, Jupiter,
 * wallets), non-GET requests and HTML pages. Financial data is always live; when the network is down the app says so
 * instead of showing stale numbers.
 */
const VERSION = "ozran-v4";
const STATIC = `${VERSION}-static`;
const PRECACHE = ["/offline.html", "/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("ozran-") && !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // "/en/..." only sets the language and redirects. Answered through here, the browser follows the redirect before the
  // new language is stored, and the page opens in the visitor's earlier language (BUG-024). The browser does it itself.
  if (req.mode === "navigate" && /^\/en(\/|$)/.test(url.pathname)) return;

  // Page navigations: always from the network; the offline page only when the network is unreachable.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/offline.html").then((r) => r || Response.error())));
    return;
  }

  // Hashed build assets and icons never change for a given URL: cache-first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname === "/icon.svg") {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(STATIC).then((c) => c.put(req, copy));
        }
        return res;
      })),
    );
  }
});

/*
 * Push notifications. Pushes carry no payload: on each push the worker asks the app (over the signed-in session)
 * for the newest unread notification, already rendered in the user's language. Nothing to sign, nothing to approve.
 */
self.addEventListener("push", (event) => {
  event.waitUntil(
    fetch("/api/push/latest", { credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const n = j && j.data && j.data.notification;
        if (!n) return self.registration.showNotification("OZRAN", { body: "You have a new notification.", icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: "ozran", data: { href: "/app/notifications" } });
        return self.registration.showNotification(n.title, { body: n.body, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", tag: n.id, data: { href: n.href } });
      })
      .catch(() => self.registration.showNotification("OZRAN", { body: "You have a new notification.", icon: "/icons/icon-192.png", tag: "ozran", data: { href: "/app/notifications" } })),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.href) || "/app/notifications";
  // Same-origin paths only.
  const href = typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/app/notifications";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) if ("focus" in w) { w.navigate(href).catch(() => {}); return w.focus(); }
      return self.clients.openWindow(href);
    }),
  );
});
