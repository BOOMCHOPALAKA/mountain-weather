// scripts/wx/build.mjs: writes wx/<key>.json (one per tracked spot) and wx/index.json for the ski page (Scott, 2026-12-19).
// Runs in .github/workflows/pages.yml every hour and on each push to main. Reads the last run's files (restored from
// the Actions cache) and refreshes only what is stale: places.json resorts and backcountry zones after 55 minutes,
// OpenSkiMap areas after 6 hours. A failed request keeps the older file, so a 429 never blanks the page.
//   node scripts/wx/build.mjs [outDir]       live (GitHub Actions)
//   OM_SYNTH=1 node scripts/wx/build.mjs      synthetic data from tests/om-fixtures.mjs, for local tests (no API calls)
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { wxKey, areaOk, fromPlace, fromArea, omWeight } from "../../wxstatic.js";
import { forecastUrl, miles } from "../../totals.js";
import { auxUrl } from "../../extras.js";
import { placeBands, reach, bandUrl, PRESSURE_VARS } from "../../bands.js";

const OUT = process.argv[2] || "wx";
const CHUNK = 25;                    // locations per request (50 on 2026-12-19, when one batch of 48 failed)
const MAX_WEIGHT = Number(process.env.WX_MAX_WEIGHT || 1500);   // weighted calls per run, a hard stop
const TTL = { place: 55 * 60000, area: 6 * 3600000, band: 115 * 60000 };
// Elevation bands (Scott, 2026-12-25): the 30 places get 3 band forecasts (bands.js), refreshed every second hourly
// run, and pressure-level temperature and wind on their aux request. Budget by omWeight, hourly runs:
//   today 4,480/day + bands 30 x 3.0 x 12 = 1,080 + pressure 30 x 0.6 x 24 = 432  ->  about 5,990 a day
// (plan: 6,640), under Open-Meteo's free 10,000 a day and 5,000 an hour. The biggest run (with the 6-hourly areas)
// is about 850 weighted calls, which the retry and backoff below spread past the 600 a minute limit.
const BAND_CHUNK = 8;                // places per band request (3 locations each)
const synth = process.env.OM_SYNTH ? (await import("../../tests/om-fixtures.mjs")).synthFor : null;

const places = JSON.parse(readFileSync("places.json", "utf8"));
const list = Array.isArray(places) ? places : places.places;
const tracked = list.filter((p) => p.mode === "resort" || p.mode === "backcountry").map((p) => ({ ...fromPlace(p), group: "place", bands: placeBands(p), place: p }));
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

// One request with retries (2026-12-19: one batch failed with Node's bare "fetch failed", a network error with no
// HTTP status, and the script logged no cause). Retries network errors, timeouts, 5xx and 429 with backoff, logs the
// underlying cause each time, and gives up after 4 tries.
const BACKOFF = [3000, 10000, 30000, 65000].map((ms) => ms * Number(process.env.WX_BACKOFF_SCALE ?? 1));   // the last one clears Open-Meteo's per-minute window
const why = (e) => [e?.message, e?.cause?.code, e?.cause?.message].filter(Boolean).join(" · ");
const errors = [];
async function get(url, label) {
  if (synth) return synth(url);
  for (let t = 0; ; t++) {
    let err;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (r.ok) return r.json();
      const body = (await r.text().catch(() => "")).slice(0, 120);
      err = new Error(`HTTP ${r.status} ${body}`);
      if (r.status === 429 && /daily/i.test(body)) throw err;   // the daily limit: retrying only burns time
      if (r.status < 500 && r.status !== 429) throw err;
    } catch (e) { if (/daily/i.test(e.message)) throw e; err = err || e; }
    console.log(`${label}: try ${t + 1} failed (${why(err)})`);
    if (t >= BACKOFF.length - 1) throw err;
    await new Promise((res) => setTimeout(res, BACKOFF[t]));
  }
}
// Pacing (Scott, 2026-12-31): Open-Meteo allows 600 weighted calls a minute. When GitHub skips scheduled runs, one run
// finds every spot stale and used to send about 850 in under a minute; 2 of 10 runs on 12/30 lost 25 spots to the
// per-minute 429. Each request now waits until the last 60 seconds hold room for it under PER_MIN.
const PER_MIN = Number(process.env.WX_PER_MIN || 450);
const sent = [];   // [time ms, weight]
async function pace(w) {
  for (;;) {
    const t = Date.now();
    while (sent.length && t - sent[0][0] > 60000) sent.shift();
    const used = sent.reduce((a, [, x]) => a + x, 0);
    if (!sent.length || used + w <= PER_MIN) { sent.push([t, w]); return; }
    const wait = sent[0][0] + 60000 - t + 50;
    console.log(`pacing: ${used.toFixed(0)} weighted calls in the last minute; waiting ${(wait / 1000).toFixed(0)} s`);
    await new Promise((res) => setTimeout(res, wait * Number(process.env.WX_BACKOFF_SCALE ?? 1)));
    if (Number(process.env.WX_BACKOFF_SCALE ?? 1) < 1) sent.shift();   // tests: a scaled wait stands for the full minute
  }
}
let weight = 0, wrote = 0, failed = 0, backfilled = 0;
const retry = [];   // chunks that failed on a per-minute 429 or a network error, tried once more at the end
// Two requests per chunk: the 4-model snow forecast, and current conditions plus hourly visibility, cloud and wind.
// Chunks never mix places and areas, because only places carry the pressure levels.
const chunks = [];
for (const g of ["place", "area"]) { const l = stale.filter((s) => s.group === g); for (let i = 0; i < l.length; i += CHUNK) chunks.push(l.slice(i, i + CHUNK)); }
for (let ci = 0, i = 0; ci < chunks.length; i += chunks[ci].length, ci++) {
  const part = chunks[ci];
  const urls = [["fc", forecastUrl(part)], ["aux", auxUrl(part, part[0].group === "place" ? PRESSURE_VARS : [])]];
  const w = urls.reduce((a, [, u]) => a + omWeight(u), 0);
  if (weight + w > MAX_WEIGHT) { console.log(`weight cap ${MAX_WEIGHT} reached; ${stale.length - i} spots keep their older file`); break; }
  try {
    const got = {};
    for (const [k, u] of urls) { await pace(omWeight(u)); const d = await get(u, `chunk ${ci + 1} ${k}`); got[k] = Array.isArray(d) ? d : [d]; weight += omWeight(u); }
    part.forEach((s, j) => {
      writeFileSync(join(OUT, `${wxKey(s)}.json`), JSON.stringify({ at: new Date().toISOString(), id: s.id, fc: got.fc[j], aux: got.aux[j] }));
      wrote++;
    });
  } catch (e) {
    if (/daily/i.test(e.message)) { failed += part.length; errors.push(`chunk ${ci + 1} (${part.length} spots): ${why(e)}`); console.log(`chunk ${ci + 1} failed (${why(e)}); older files kept`); break; }
    retry.push({ ci, part, urls, w, e });
    console.log(`chunk ${ci + 1} failed (${why(e)}); tried again at the end`);
  }
}
// Backfill: each failed chunk once more after the per-minute window has passed. A chunk that fails again keeps its
// older files and is reported as before.
if (retry.length) {
  console.log(`backfill: ${retry.length} chunk(s) after a ${(65000 * Number(process.env.WX_BACKOFF_SCALE ?? 1) / 1000).toFixed(1)} s wait`);
  await new Promise((res) => setTimeout(res, 65000 * Number(process.env.WX_BACKOFF_SCALE ?? 1)));
  sent.length = 0;
}
for (const { ci, part, urls, w } of retry) {
  if (weight + w > MAX_WEIGHT) { failed += part.length; errors.push(`chunk ${ci + 1} (${part.length} spots): weight cap before backfill`); continue; }
  try {
    const got = {};
    for (const [k, u] of urls) { await pace(omWeight(u)); const d = await get(u, `backfill chunk ${ci + 1} ${k}`); got[k] = Array.isArray(d) ? d : [d]; weight += omWeight(u); }
    part.forEach((s, j) => { writeFileSync(join(OUT, `${wxKey(s)}.json`), JSON.stringify({ at: new Date().toISOString(), id: s.id, fc: got.fc[j], aux: got.aux[j] })); wrote++; backfilled++; });
    console.log(`backfill chunk ${ci + 1}: ${part.length} spots written`);
  } catch (e) {
    failed += part.length; errors.push(`chunk ${ci + 1} (${part.length} spots): ${why(e)}`);
    console.log(`chunk ${ci + 1} failed again (${why(e)}); older files kept`);
    if (/daily/i.test(e.message)) break;
  }
}
// Band files, wx/b_<place id>.json: { at, id, bands: [{ key, name, lo, hi, ft, hpa, source, reach }], fc: [one per band] }.
const bandFile = (s) => join(OUT, `b_${s.id}.json`);
const bandStale = tracked.filter((s) => s.bands).filter((s) => { try { return now - Date.parse(JSON.parse(readFileSync(bandFile(s), "utf8")).at) > TTL.band; } catch { return true; } });
let bandsWrote = 0;
for (let i = 0; i < bandStale.length; i += BAND_CHUNK) {
  const part = bandStale.slice(i, i + BAND_CHUNK);
  // One request for the chunk: every place's 3 band points, in order.
  const u = bandUrl(part[0], part[0].bands).replace(/latitude=[^&]*&longitude=[^&]*&elevation=[^&]*/, () => {
    const pts = part.flatMap((s) => s.bands.map((b) => [s.lat.toFixed(4), s.lon.toFixed(4), Math.round(b.ft / 3.28084)]));
    return `latitude=${pts.map((x) => x[0]).join(",")}&longitude=${pts.map((x) => x[1]).join(",")}&elevation=${pts.map((x) => x[2]).join(",")}`;
  });
  const w = omWeight(u);
  if (weight + w > MAX_WEIGHT) { console.log(`weight cap ${MAX_WEIGHT} reached; ${bandStale.length - i} band files kept`); break; }
  try {
    await pace(w); const d = await get(u, `bands ${i / BAND_CHUNK + 1}`); const all = Array.isArray(d) ? d : [d]; weight += w;
    part.forEach((s, j) => {
      const fc = all.slice(j * 3, j * 3 + 3);
      writeFileSync(bandFile(s), JSON.stringify({ at: new Date().toISOString(), id: s.id, bands: s.bands.map((b) => ({ ...b, reach: reach(s.place, b) })), fc }));
      bandsWrote++;
    });
  } catch (e) { errors.push(`bands ${i / BAND_CHUNK + 1} (${part.length} places): ${why(e)}`); console.log(`bands ${i / BAND_CHUNK + 1} failed (${why(e)}); older files kept`); if (/daily/i.test(e.message)) break; }
}
// Missing: no file, or a file older than twice its refresh time. The page fetches those spots live, one at a time.
const missing = spots.filter((s) => { const o = old(s); return !o || Date.now() - Date.parse(o.at) > 2 * TTL[s.group]; });
writeFileSync(join(OUT, "index.json"), JSON.stringify({ at: new Date().toISOString(), spots: spots.length, refreshed: wrote, backfilled, failed, bands: bandsWrote, weight: Math.round(weight * 10) / 10, missing: missing.map((s) => s.id) }));
console.log(`wx: ${spots.length} spots, ${stale.length} stale, ${wrote} written (${backfilled} on backfill), ${failed} failed, ${missing.length} missing, ${bandsWrote} band files, weighted calls ${weight.toFixed(1)}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
  "## Forecast files", "", `${spots.length} spots · ${stale.length} stale · ${wrote} written · ${failed} failed · ${missing.length} missing · ${bandsWrote} elevation-band files · ${weight.toFixed(1)} weighted Open-Meteo calls`, "",
  ...(errors.length ? ["### Failed batches", ...errors.map((e) => `- ${e}`), ""] : []),
  ...(missing.length ? ["### Missing spots (the page fetches these live, one spot at a time)", ...missing.map((s) => `- ${s.name} (${s.id})`), ""] : []),
].join("\n") + "\n");
