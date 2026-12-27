/* ZOOIANS MATCH service worker: installable app + push notifications.
   Pages come from the network first, so updates show up straight away. If the network needs longer than
   2.5 seconds (or there is none) the copy on the phone opens instead, and the new one is ready next time. */
const VERSION = "1.1.15";      // always the same as APP_VERSION in index.html: open apps look here and update themselves
const CACHE = "zm-shell-v4";
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.png"];      // the page holds its own fonts, pictures and library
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
  /* app icons: the saved copy first */
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok && /^\/icons\//.test(url.pathname)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});

/* ---------- calls ----------
   The caller sees "Calling…" until this phone has the call, then "Ringing…". The key is the public one that is also in the page. */
const RING_URL = "https://atdajsyefekkwzxnjfvt.supabase.co/realtime/v1/api/broadcast", RING_KEY = "sb_publishable_oHA_yp5zmT-9x-gTjE40yw_ru_GfIzk";
const ringBack = (id) => fetch(RING_URL, { method: "POST", headers: { apikey: RING_KEY, "content-type": "application/json" },
  body: JSON.stringify({ messages: [{ topic: "zmring-" + id, event: "ring", payload: {}, private: false }] }) }).catch(() => {});
const callId = (tag) => (/^call-([0-9a-f-]{36})$/.exec(tag || "") || [])[1];

/* ---------- push ---------- */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : "" }; }
  const call = callId(d.tag);
  if (call) e.waitUntil(ringBack(call).then(() => new Promise((r) => setTimeout(r, 2000))).then(() => ringBack(call)));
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
