// offline.js: registers the service worker (sw.js) and shows "Offline, data from <time>" when the page is offline or
// when the service worker answered from its saved copies. <time> is the oldest saved copy used since the page loaded.
const el = () => document.getElementById("offline-banner");
let oldest = null;
const when = (ms) => {
  const d = new Date(ms), today = new Date().toDateString() === d.toDateString();
  return (today ? "" : d.toLocaleDateString("en-US", { weekday: "short" }) + " ") + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};
async function lastSaved() {
  try {
    const meta = await caches.open("ww-meta");
    const ts = await Promise.all((await meta.keys()).map(async (k) => Number(await (await meta.match(k)).text())));
    const ok = ts.filter(Number.isFinite);
    return ok.length ? Math.max(...ok) : null;
  } catch { return null; }
}
async function show() {
  const b = el(); if (!b) return;
  const offline = !navigator.onLine;
  if (!offline && oldest == null) { b.hidden = true; return; }
  const at = oldest ?? (await lastSaved());
  b.textContent = at ? `Offline, data from ${when(at)}` : "Offline, and no saved data yet";
  b.hidden = false;
}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type !== "ww-cached" || !Number.isFinite(e.data.at)) return;
    oldest = oldest == null ? e.data.at : Math.min(oldest, e.data.at);
    show();
  });
}
addEventListener("offline", show);
addEventListener("online", () => { oldest = null; show(); });
document.readyState === "loading" ? addEventListener("DOMContentLoaded", show) : show();
