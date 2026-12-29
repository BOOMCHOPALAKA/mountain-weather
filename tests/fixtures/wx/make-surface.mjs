// Writes the saved forecast files for tests/ski-surface.mjs (Scott, 2026-12-29). Run once; the JSON files are committed
// and the test reads them as they are, so its result is the same on any day.
//   node tests/fixtures/wx/make-surface.mjs
// Each file is shaped like a real wx/<key>.json for Summit Ski Area Mid (4,152 ft, Pacific time): fc holds 3 past days
// and 11 ahead for 4 models, aux holds wind and cloud. "Now" is 2026-12-29 12:00 PST (20:00 UTC). aux.hourly starts at
// today 00:00 like the live files, except where a case says pastAux: then it starts 12-26, the shape aux would have with
// past_days=3 (docs/snow-quality.md).
import { writeFileSync } from "node:fs";
const MODELS = ["ecmwf_ifs", "gfs_seamless", "icon_seamless", "gem_seamless"];
const START = Date.parse("2026-12-26T00:00:00Z");   // local midnight, written as a local time string
const time = [...Array(14 * 24).keys()].map((k) => new Date(START + k * 3600000).toISOString().slice(0, 16));
const NOW_K = time.indexOf("2026-12-29T12:00");
const hr = (t) => +t.slice(11, 13);
const day = (t) => t.slice(0, 10);
const between = (t, a, b) => t >= a && t < b;

// w(t, k) -> { snow, temp, frz, wind, gust, cloud } for local time t (k = hour index). Models get the same values,
// except snow, which spreads by model so the 4-model range is not flat.
function file(id, w, { pastAux = false, current = {} } = {}) {
  const v = time.map((t, k) => ({ snow: 0, temp: 25, frz: 3000, wind: 5, gust: 10, cloud: 50, ...w(t, k) }));
  const hourly = { time };
  MODELS.forEach((m, j) => {
    hourly[`snowfall_${m}`] = v.map((x) => +(x.snow * [0.9, 1, 1.1, 1][j]).toFixed(3));
    hourly[`temperature_2m_${m}`] = v.map((x) => x.temp);
    hourly[`freezing_level_height_${m}`] = v.map((x) => x.frz);
  });
  const a0 = pastAux ? 0 : time.indexOf("2026-12-29T00:00"), a1 = time.indexOf("2027-01-02T00:00");
  const at = time.slice(a0, a1), av = v.slice(a0, a1);
  const now = v[NOW_K];
  const aux = {
    utc_offset_seconds: -28800, timezone: "America/Los_Angeles",
    current: { time: "2026-12-29T12:00", interval: 900, temperature_2m: now.temp, weather_code: now.cloud > 80 ? 3 : 0, cloud_cover: now.cloud, wind_speed_10m: now.wind, wind_gusts_10m: now.gust, wind_direction_10m: 270, visibility: 50000, snowfall: 0, precipitation: 0, ...current },
    hourly: { time: at, visibility: av.map(() => 50000), cloud_cover: av.map((x) => x.cloud), wind_speed_10m: av.map((x) => x.wind), wind_gusts_10m: av.map((x) => x.gust) },
  };
  return { at: "2026-12-29T19:40:00.000Z", id: "res_summit_govy", fc: { utc_offset_seconds: -28800, timezone: "America/Los_Angeles", hourly }, aux };
}
// A day curve: lo at 06:00, hi at 14:00.
const curve = (t, lo, hi) => lo + (hi - lo) * Math.max(0, Math.cos(((hr(t) - 14) / 12) * Math.PI) * 0.5 + 0.5);

const cases = {
  // Cold and dry: no snow since 12-25, three clear nights at 6 to 20°F. Surface: sugary, faceted snow (with past cloud),
  // cold settled snow (without it).
  "cold-dry": [(t) => ({ temp: curve(t, 6, 20), frz: 1500, cloud: 5, wind: 4 }), { pastAux: true }],
  // Warm and wet now: 4 in at 30°F on 12-26, then a warm, cloudy, rainy 12-28 into today at 36 to 38°F.
  "warm-wet": [(t) => (day(t) === "2026-12-26" ? { snow: 0.17, temp: 30, frz: 3800, cloud: 100 }
    : t >= "2026-12-28T06:00" && t < "2026-12-30T12:00" ? { temp: 36 + (hr(t) >= 10 && hr(t) < 17 ? 2 : 0), frz: 7500, cloud: 100, wind: 10 }
    : { temp: 26, frz: 2500, cloud: 60 }), { current: { weather_code: 63, precipitation: 0.06 } }],
  // Rain on snow, then a hard freeze: 6 in at 28°F on 12-26, the storm turns warm overnight (snowfall stops, 36°F, the
  // freezing level at 7,500 ft) until 12-27 10:00, then 14 to 24°F and clear.
  "rain-crust": [(t) => (day(t) === "2026-12-26" ? { snow: 0.25, temp: 28, frz: 3600, cloud: 100 }
    : between(t, "2026-12-27T00:00", "2026-12-27T10:00") ? { temp: 36, frz: 7500, cloud: 100, wind: 12 }
    : { temp: curve(t, 14, 24), frz: 2000, cloud: 20 }), {}],
  // Sun crust: no new snow, clear days that reach 30 to 31°F in the afternoon sun and 15°F nights.
  "sun-crust": [(t) => ({ temp: curve(t, 15, 31), frz: 3900, cloud: 5, wind: 4 }), { pastAux: true }],
  // Wind-affected: 6 in of dry 22°F snow from 12-28 18:00 to 12-29 06:00, then 22 mph wind gusting 35 this morning.
  "wind": [(t) => (between(t, "2026-12-28T18:00", "2026-12-29T06:00") ? { snow: 0.5, temp: 22, frz: 1800, cloud: 100, wind: 12 }
    : between(t, "2026-12-29T06:00", "2026-12-29T18:00") ? { temp: 20, frz: 1800, cloud: 40, wind: 22, gust: 35 }
    : { temp: curve(t, 12, 24), frz: 2000, cloud: 40, wind: 6 }), {}],
};
for (const [name, [w, o]] of Object.entries(cases)) {
  const out = new URL(`./surface-${name}.json`, import.meta.url);
  writeFileSync(out, JSON.stringify(file("res_summit_govy", w, o)));
  console.log("wrote", out.pathname);
}
