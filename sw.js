// sw.js: offline support (Scott, 2026-12-18). The app shell is cached on install. Every GET the page makes (forecasts,
// avalanche, NWS, SNOTEL, summaries, cam stills, fonts) goes to the network first; a good answer is saved, and when
// the network fails the saved copy is served and the page is told how old it is, so it can show "Offline, data from <time>".
// Bump VERSION when the shell list changes.
const VERSION = "v5";   // v5 (2026-12-31): adds ratio.js. v4 (2026-12-30): adds pills.js. v3 (2026-12-28): adds tips.js. v2 (2026-12-25): adds bands.js, best.js and wxstatic.js, which totals.js imports
const SHELL = "ww-shell-" + VERSION, DATA = "ww-data", META = "ww-meta", MAX_DATA = 400;
const FILES = [ "./",   "./app.js",   "./bands.js",   "./best.js",   "./brief.json",   "./cams.json",   "./digest.json",   "./engine.js",   "./engine/areas.js",   "./engine/avalanche.js",   "./engine/best.js",   "./engine/clouds.js",   "./engine/daycard.js",   "./engine/forecast.js",   "./engine/hours.js",   "./engine/models.js",   "./engine/now.js",   "./engine/parse.js",   "./engine/periods.js",   "./engine/picks.js",   "./engine/plainclouds.js",   "./engine/regions.js",   "./engine/request.js",   "./engine/snotel.js",   "./engine/snowline.js",   "./engine/week.js",   "./engine/window.js",   "./extras.js",   "./guide.js",   "./index.html",   "./net.js",   "./place.js",   "./pills.js",   "./places.json",   "./rank.js",   "./ratio.js",   "./render.js",   "./ski-areas.json",   "./styles.css",   "./summaries.json",   "./tips.js",   "./totals.js",   "./ui.js",   "./vm.js",   "./wxstatic.js",  "./offline.js", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png" ];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("ww-shell-") && k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const metaKey = (url) => "/__ww-at?u=" + encodeURIComponent(url);
async function save(req, res) {
  const [data, meta] = await Promise.all([caches.open(DATA), caches.open(META)]);
  await data.put(req, res);
  await meta.put(metaKey(req.url), new Response(String(Date.now())));
  const keys = await data.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DATA))) { await data.delete(k); await meta.delete(metaKey(k.url)); }
}
async function tell(clientId, at) {
  const cs = clientId ? [await self.clients.get(clientId)] : await self.clients.matchAll();
  for (const c of cs) c?.postMessage({ type: "ww-cached", at });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || !req.url.startsWith("http")) return;
  const same = new URL(req.url).origin === self.location.origin;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok || res.type === "opaque") {
        const copy = res.clone();
        e.waitUntil(same ? caches.open(SHELL).then((c) => c.put(req.url.split("?")[0].split("#")[0], copy)) : save(req, copy));
      }
      return res;
    } catch (err) {
      if (same) {
        const hit = (await caches.match(req, { ignoreSearch: true })) || (req.mode === "navigate" ? await caches.match("./") : null);
        if (hit) return hit;
        throw err;
      }
      const hit = await (await caches.open(DATA)).match(req);
      if (!hit) throw err;
      const at = Number(await (await (await caches.open(META)).match(metaKey(req.url)))?.text());
      if (Number.isFinite(at)) e.waitUntil(tell(e.clientId, at));
      return hit;
    }
  })());
});
