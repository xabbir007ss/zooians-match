/* ZOOIANS MATCH service worker: installable app + push notifications.
   Pages come from the network first, so updates show up straight away. If the network needs longer than
   2.5 seconds (or there is none) the copy on the phone opens instead, and the new one is ready next time. */
const CACHE = "zm-shell-v3";
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/favicon-64.png", "/vendor/supabase-2.121.0.js",
  "/fonts/baloo2-v23.woff2", "/fonts/jakarta-v12.woff2", "/img/icon-1.webp", "/img/panda-1.webp", "/img/panda-happy-1.webp"];
const WAIT_MS = 2500;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("zm-shell") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, maps, CDN: browser handles them as usual

  if (req.mode === "navigate") {
    const net = fetch(req).then(async (res) => {
      if (res.ok && url.pathname === "/") { const c = await caches.open(CACHE); await c.put("/", res.clone()); }
      return res;
    });
    e.waitUntil(net.then(() => {}, () => {}));
    e.respondWith((async () => {
      const slow = new Promise((r) => setTimeout(r, WAIT_MS, null));
      const first = await Promise.race([net.catch(() => null), slow]);
      if (first) return first;
      return (url.pathname === "/" && await caches.match("/")) || net.catch(() => caches.match("/"));
    })());
    return;
  }
  /* pictures, fonts and the library have a version in their name, so the saved copy is always right */
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok && /^\/(img|fonts|vendor|icons)\//.test(url.pathname)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});

/* ---------- push ---------- */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      const looking = wins.some((w) => w.focused && w.visibilityState === "visible");
      return self.registration.showNotification(d.title || "ZOOIANS MATCH", {
        body: d.body || "",
        icon: d.icon || "/icons/icon-192.png",
        tag: d.tag || undefined,
        renotify: !!d.tag,
        silent: looking, // app already open in front: no sound
        data: { url: d.url || "/" },
      });
    })
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          w.postMessage({ zmOpen: url });
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    })
  );
});
