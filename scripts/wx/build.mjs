// scripts/wx/build.mjs: writes wx/<key>.json (one per tracked spot) and wx/index.json for the ski page (Scott, 2026-12-19).
// Runs in .github/workflows/pages.yml every hour and on each push to main. Reads the last run's files (restored from
// the Actions cache) and refreshes only what is stale: places.json resorts and backcountry zones after 55 minutes,
// OpenSkiMap areas after 6 hours. A failed request keeps the older file, so a 429 never blanks the page.
//   node scripts/wx/build.mjs [outDir]       live (GitHub Actions)
//   OM_SYNTH=1 node scripts/wx/build.mjs      synthetic data from tests/om-fixtures.mjs, for local tests (no API calls)
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { wxKey, areaOk, fromPlace, fromArea, omWeight } from "../../wxstatic.js";
import { forecastUrl, miles } from "../../totals.js";
import { auxUrl } from "../../extras.js";

const OUT = process.argv[2] || "wx";
const CHUNK = 50;                    // locations per request
const MAX_WEIGHT = Number(process.env.WX_MAX_WEIGHT || 1500);   // weighted calls per run, a hard stop
const TTL = { place: 55 * 60000, area: 6 * 3600000 };
const synth = process.env.OM_SYNTH ? (await import("../../tests/om-fixtures.mjs")).synthFor : null;

const places = JSON.parse(readFileSync("places.json", "utf8"));
const list = Array.isArray(places) ? places : places.places;
const tracked = list.filter((p) => p.mode === "resort" || p.mode === "backcountry").map((p) => ({ ...fromPlace(p), group: "place" }));
const resorts = tracked.filter((s) => list.find((p) => p.id === s.id)?.mode === "resort");
const areas = JSON.parse(readFileSync("ski-areas.json", "utf8")).areas.map(([name, st, lat, lon, base, top]) => ({ name, st, lat, lon, base, top }))
  .filter(areaOk).filter((a) => !resorts.some((r) => miles(r, a) < 3)).map((a) => ({ ...fromArea(a), group: "area" }));
const spots = [...tracked, ...areas].filter((s, i, all) => all.findIndex((x) => wxKey(x) === wxKey(s)) === i);

mkdirSync(OUT, { recursive: true });
const now = Date.now();
const old = (s) => { const f = join(OUT, `${wxKey(s)}.json`); try { return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; } catch { return null; } };
const stale = spots.filter((s) => { const o = old(s); return !o || now - Date.parse(o.at) > TTL[s.group]; });
// Places first, so a weight cap or a 429 leaves the named spots fresh.
stale.sort((a, b) => (a.group === b.group ? 0 : a.group === "place" ? -1 : 1));

async function get(url) {
  if (synth) return synth(url);
  for (let t = 0; t < 2; t++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    if (r.status !== 429 || t) throw new Error(`HTTP ${r.status}`);
    await new Promise((res) => setTimeout(res, 65000));   // a per-minute 429: wait once
  }
}
let weight = 0, wrote = 0, failed = 0;
// Two requests per chunk: the 4-model snow forecast, and current conditions plus hourly visibility, cloud and wind.
for (let i = 0; i < stale.length; i += CHUNK) {
  const part = stale.slice(i, i + CHUNK);
  const urls = [["fc", forecastUrl(part)], ["aux", auxUrl(part)]];
  const w = urls.reduce((a, [, u]) => a + omWeight(u), 0);
  if (weight + w > MAX_WEIGHT) { console.log(`weight cap ${MAX_WEIGHT} reached; ${stale.length - i} spots keep their older file`); break; }
  try {
    const got = {};
    for (const [k, u] of urls) { const d = await get(u); got[k] = Array.isArray(d) ? d : [d]; weight += omWeight(u); }
    part.forEach((s, j) => {
      writeFileSync(join(OUT, `${wxKey(s)}.json`), JSON.stringify({ at: new Date().toISOString(), id: s.id, fc: got.fc[j], aux: got.aux[j] }));
      wrote++;
    });
  } catch (e) { failed += part.length; console.log(`chunk ${i / CHUNK + 1} failed (${e.message}); older files kept`); if (/429/.test(e.message)) break; }
}
writeFileSync(join(OUT, "index.json"), JSON.stringify({ at: new Date().toISOString(), spots: spots.length, refreshed: wrote, failed, weight: Math.round(weight * 10) / 10 }));
console.log(`wx: ${spots.length} spots, ${stale.length} stale, ${wrote} written, ${failed} failed, weighted calls ${weight.toFixed(1)}`);
