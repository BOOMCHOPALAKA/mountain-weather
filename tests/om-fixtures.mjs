// Open-Meteo fixtures for browser tests. Test runs hit the free API's hourly quota (HTTP 429 on 2026-12-19), which
// also broke the live site on the same machine, so tests never call Open-Meteo unless asked.
//   default        serve tests/fixtures/open-meteo/<hash>.json; with no recording, build a synthetic response
//   OM=record      call the live API once and save each response as a fixture
//   OM=live        pass through to the live API (no saving)
// Usage: await useOpenMeteo(context)   (a Playwright BrowserContext)
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "open-meteo");
// Key on the request minus volatile bits, so a recording survives small coordinate rounding changes.
const keyOf = (u) => { const url = new URL(u); url.searchParams.sort(); return createHash("sha1").update(url.host + url.pathname + "?" + url.searchParams).digest("hex").slice(0, 16); };

export async function useOpenMeteo(context, mode = process.env.OM || "fixtures") {
  const stats = { fixture: 0, synthetic: 0, live: 0, recorded: 0 };
  if (mode === "live") return stats;
  mkdirSync(DIR, { recursive: true });
  await context.route(/open-meteo\.com\//, async (route) => {
    const u = route.request().url(), file = join(DIR, keyOf(u) + ".json");
    if (mode === "record") {
      const r = await route.fetch(); const body = await r.text();
      if (r.ok()) { writeFileSync(file, JSON.stringify({ url: u, body: JSON.parse(body) })); stats.recorded++; }
      return route.fulfill({ response: r, body });
    }
    let body;
    if (existsSync(file)) { body = JSON.parse(readFileSync(file, "utf8")).body; stats.fixture++; }
    else { body = synth(new URL(u)); stats.synthetic++; }
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
  });
  return stats;
}

// Deterministic stand-in shaped like Open-Meteo's answer: one object per location (an array when several), hourly /
// daily / current blocks with each requested variable, suffixed per model when models= is set.
const TZ = "America/Los_Angeles";
function rnd(seed) { let x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); }
function localDay(offsetDays) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}
const VAL = {
  snowfall: (s, h) => (rnd(s + h) < 0.45 ? +(rnd(s * 3 + h) * 0.6).toFixed(2) : 0),
  freezing_level_height: (s, h) => Math.round(3500 + rnd(s + h * 7) * 2500),
  temperature_2m: (s, h) => +(20 + rnd(s + h * 5) * 15).toFixed(1),
  visibility: (s, h) => Math.round(800 + rnd(s * 11 + h) * 23000),
  cloud_cover: (s, h) => Math.round(30 + rnd(s * 5 + h) * 70),
  wind_speed_10m: (s, h) => +(3 + rnd(s * 7 + h) * 25).toFixed(1),
  wind_gusts_10m: (s, h) => +(8 + rnd(s * 13 + h) * 35).toFixed(1),
  precipitation: (s, h) => (rnd(s + h * 3) < 0.4 ? +(rnd(s + h) * 0.08).toFixed(2) : 0),
  weather_code: (s, h) => [0, 2, 3, 45, 71, 73][Math.floor(rnd(s + h) * 6)],
  is_day: (s, h) => (h % 24 >= 7 && h % 24 <= 16 ? 1 : 0),
};
// Pressure levels (elevation bands, 2026-12-25): colder and windier with height (lower hPa).
for (const hpa of [900, 850, 800, 700]) {
  const up = (900 - hpa) / 100;
  VAL[`temperature_${hpa}hPa`] = (s, h) => +(30 - up * 9 + rnd(s + h * 5 + hpa) * 6).toFixed(1);
  VAL[`wind_speed_${hpa}hPa`] = (s, h) => +(8 + up * 12 + rnd(s * 7 + h + hpa) * 15).toFixed(1);
}
const val = (name, s, h) => (VAL[name] || ((a, b) => +(rnd(a + b + name.length) * 10).toFixed(1)))(s, h);

function synth(url) {
  const p = url.searchParams;
  if (url.host.startsWith("geocoding")) {
    const q = (p.get("name") || "").toLowerCase();
    const known = { denver: [39.7392, -104.9847, "Colorado"], seattle: [47.6062, -122.3321, "Washington"], leavenworth: [47.5962, -120.6615, "Washington"], 98101: [47.6101, -122.3344, "Washington"] };
    const k = Object.keys(known).find((n) => q.includes(n));
    return { results: k ? [{ id: 1, name: k === "98101" ? "Seattle" : k[0].toUpperCase() + k.slice(1), latitude: known[k][0], longitude: known[k][1], admin1: known[k][2], country_code: "US", feature_code: "PPLA2", postcodes: k === "98101" ? ["98101"] : undefined }] : undefined };
  }
  const lats = (p.get("latitude") || "0").split(",").map(Number), lons = (p.get("longitude") || "0").split(",").map(Number);
  const models = p.get("models") ? p.get("models").split(",") : null;
  const days = +(p.get("forecast_days") || 7), past = +(p.get("past_days") || 0);
  const hours = [];
  for (let d = -past; d < days; d++) for (let h = 0; h < 24; h++) hours.push(`${localDay(d)}T${String(h).padStart(2, "0")}:00`);
  const dayList = []; for (let d = -past; d < days; d++) dayList.push(localDay(d));
  const block = (vars, times, seed) => {
    const o = { time: times };
    for (const v of vars) for (const m of models || [null]) o[m ? `${v}_${m}` : v] = times.map((_, i) => val(v, seed + (m ? m.length : 0), i));
    return o;
  };
  const one = (lat, i) => {
    const seed = Math.round(lat * 1000) + i, out = { latitude: lat, longitude: lons[i], elevation: 1200, timezone: TZ, utc_offset_seconds: -28800 };
    if (p.get("hourly")) out.hourly = block(p.get("hourly").split(","), hours, seed);
    if (p.get("daily")) out.daily = block(p.get("daily").split(","), dayList, seed);
    if (p.get("minutely_15")) out.minutely_15 = block(p.get("minutely_15").split(","), hours, seed);
    if (p.get("current")) { const c = { time: `${localDay(0)}T${new Date().toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}`, interval: 900 }; for (const v of p.get("current").split(",")) c[v] = val(v, seed, 1); out.current = c; }
    return out;
  };
  const list = lats.map(one);
  return list.length === 1 ? list[0] : list;
}
// For scripts/wx/build.mjs with OM_SYNTH=1: the same synthetic answer for a URL string.
export const synthFor = (u) => synth(new URL(u));
