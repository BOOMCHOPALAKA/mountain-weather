// page/extras.js
// Per-card extras for the Ski snow totals (Scott, 2026-12-17): current conditions, NWS today/tonight text, avalanche
// danger by elevation band, cam links, and the plain-language summary. Pure helpers are exported for scripts/ and tests.
const OM = "https://api.open-meteo.com/v1/forecast";
const AVY = "https://api.avalanche.org/v2/public";
const NWS = "https://api.weather.gov";
export const DANGER = { 1: "Low", 2: "Moderate", 3: "Considerable", 4: "High", 5: "Extreme" };
const fin = (x) => typeof x === "number" && Number.isFinite(x);

// Cams per default resort. still = a public JPEG (WSDOT, fetch-checked 2026-12-17);
// page = the resort's own cam page (links only, most are script-driven players).
export const CAMS = {
  res_baker: { page: "https://www.mtbaker.us/snow-report/", stills: [] },
  res_stevens: { page: "https://www.stevenspass.com/the-mountain/mountain-conditions/mountain-cams.aspx",
    stills: [{ name: "US 2 at Stevens Pass summit (WSDOT)", url: "https://images.wsdot.wa.gov/nc/002vc06458.jpg" }] },
  res_summit_snoq: { page: "https://www.summitatsnoqualmie.com/webcams",
    stills: [{ name: "I-90 at Snoqualmie Pass summit (WSDOT)", url: "https://images.wsdot.wa.gov/sc/090VC05200.jpg" }] },
  res_crystal: { page: "https://crystalmountainresort.com/the-mountain/mountain-report-and-webcams/webcams", stills: [] },
  res_white_pass: { page: "https://skiwhitepass.com/mountain-cams",
    stills: [{ name: "US 12 at White Pass summit (WSDOT)", url: "https://images.wsdot.wa.gov/sc/012vc15095.jpg" }] },
  // Mission Ridge streams its cams on YouTube; the live thumbnail refreshes with the stream (checked 2026-12-17).
  res_mission: { page: "https://www.missionridge.com/mountain-report#webcam", stills: [
    { name: "Midway cam (YouTube live)", url: "https://i.ytimg.com/vi/AlJPPPl1yIw/maxresdefault_live.jpg" },
    { name: "Sunspot cam (YouTube live)", url: "https://i.ytimg.com/vi/28Vhz4mcM64/maxresdefault_live.jpg" },
    { name: "Mimi cam (YouTube live)", url: "https://i.ytimg.com/vi/TERghSgEi_o/maxresdefault_live.jpg" }] },
};

/* ---------- current conditions (Open-Meteo best match, one request for all spots) ---------- */
const CUR = ["temperature_2m", "weather_code", "cloud_cover", "wind_speed_10m", "wind_gusts_10m", "wind_direction_10m", "visibility", "snowfall", "precipitation"];
export function currentUrl(spots) {
  return `${OM}?latitude=${spots.map((s) => s.lat.toFixed(4)).join(",")}&longitude=${spots.map((s) => s.lon.toFixed(4)).join(",")}`
    + `&elevation=${spots.map((s) => Math.round(s.elev_ft / 3.28084)).join(",")}&current=${CUR.join(",")}`
    + "&timezone=auto&temperature_unit=fahrenheit&precipitation_unit=inch&wind_speed_unit=mph&forecast_days=1";
}
// Everything besides the snow models in one request (Scott, 2026-12-19): current conditions, plus the hourly daytime
// visibility, cloud and wind for the Best ranking and the spot page's wind chart. 13 variables over 4 days: 1.3 weighted
// calls per location instead of 3 separate requests.
// extra: more hourly variables, such as the pressure-level temperature and wind that the 30 places' elevation bands
// use (bands.js PRESSURE_VARS: 6 more variables, 1.9 weighted calls per location instead of 1.3).
export function auxUrl(spots, extra = []) {
  const fin = (x) => typeof x === "number" && Number.isFinite(x);
  return `${OM}?latitude=${spots.map((s) => s.lat.toFixed(4)).join(",")}&longitude=${spots.map((s) => s.lon.toFixed(4)).join(",")}`
    + `&elevation=${spots.map((s) => (fin(s.elev_ft) ? Math.round(s.elev_ft / 3.28084) : "nan")).join(",")}&current=${CUR.join(",")}`
    + `&hourly=${["visibility", "cloud_cover", "wind_speed_10m", "wind_gusts_10m", ...extra].join(",")}`
    + "&timezone=auto&temperature_unit=fahrenheit&precipitation_unit=inch&wind_speed_unit=mph&forecast_days=4&past_days=3";   // past_days (Scott, 2026-12-29): past wind and cloud for surfaceNow(); 7 days, so +0 weighted calls
}
// WMO weather code + cloud cover -> one word for "right now".
export function skyWord(c) {
  if (!c) return null;
  const w = c.weather_code;
  if ([71, 73, 75, 77, 85, 86].includes(w) || (fin(c.snowfall) && c.snowfall > 0)) return w === 75 || w === 86 ? "Snowing hard" : "Snowing";
  if ([95, 96, 99].includes(w)) return "Thunderstorms";
  if ([66, 67, 56, 57].includes(w)) return "Freezing rain";
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(w)) return fin(c.temperature_2m) && c.temperature_2m <= 34 ? "Rain and snow mix" : "Raining";
  if ([45, 48].includes(w)) return "Fog";
  if (w === 3 || (fin(c.cloud_cover) && c.cloud_cover >= 85)) return "Overcast";
  if (w === 2 || (fin(c.cloud_cover) && c.cloud_cover >= 40)) return "Partly cloudy";
  return "Sunny";
}
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export const compass = (deg) => (fin(deg) ? COMPASS[Math.round(deg / 45) % 8] : "");
export function nowFacts(c) {
  if (!c) return null;
  return {
    sky: skyWord(c), temp: fin(c.temperature_2m) ? Math.round(c.temperature_2m) : null,
    wind: fin(c.wind_speed_10m) ? Math.round(c.wind_speed_10m) : null, gust: fin(c.wind_gusts_10m) ? Math.round(c.wind_gusts_10m) : null,
    dir: compass(c.wind_direction_10m), visMi: fin(c.visibility) ? Math.min(10, Math.round((c.visibility / 1609.34) * 10) / 10) : null,
    cloud: fin(c.cloud_cover) ? Math.round(c.cloud_cover) : null, time: c.time || null,
  };
}

/* ---------- NWS today and tonight ---------- */
export async function nwsText(spot, getJson) {
  const pt = await getJson(`${NWS}/points/${spot.lat.toFixed(4)},${spot.lon.toFixed(4)}`);
  const url = pt?.properties?.forecast;
  if (!url) return null;
  const f = await getJson(url);
  return (f?.properties?.periods || []).slice(0, 2).map((p) => ({ name: p.name, text: shortNws(p), detail: p.detailedForecast || "", ...nwsParts(p) }));
}
// NWS period -> "Snow. Low 29. WSW 8-15 mph, gusts 30. New snow 3-7 in." (sky, temp, wind, snow amount only).
const DIRS = { north: "N", south: "S", east: "E", west: "W", northeast: "NE", northwest: "NW", southeast: "SE", southwest: "SW" };
const abbrDir = (s) => s.toLowerCase().split(/\s+/).map((w) => DIRS[w] || w[0].toUpperCase()).join("");
// NWS period -> { sky, hl: "H"|"L", temp, dir, wind: [lo, hi], gust, snow: [lo, hi] | "under" | null } for the pill row.
export function nwsParts(p) {
  const d = p.detailedForecast || "";
  const t = /(Low|High) (?:around|near) (-?\d+)/.exec(d);
  const w = /((?:(?:north|south)?(?:east|west)|north|south)(?:\s+(?:(?:north|south)?(?:east|west)|north|south))*) wind (?:around |)(\d+)(?: to (\d+))? mph(?:, with gusts as high as (\d+) mph)?/i.exec(d);
  const s = /New snow accumulation of (?:(\d+) to )?(\d+|less than (?:one|half an) inch)/i.exec(d);
  const ws = /(\d+)(?: to (\d+))? mph/.exec(p.windSpeed || "");
  return {
    sky: String(p.shortForecast || "").replace(/\.$/, ""), hl: (t ? t[1] === "High" : p.isDaytime) ? "H" : "L",
    temp: t ? +t[2] : fin(p.temperature) ? p.temperature : null,
    dir: w ? abbrDir(w[1]) : p.windDirection || "", wind: w ? [+w[2], w[3] ? +w[3] : null] : ws ? [+ws[1], ws[2] ? +ws[2] : null] : null,
    gust: w?.[4] ? +w[4] : null,
    snow: !s ? null : /less/i.test(s[2]) ? "under" : [s[1] ? +s[1] : null, +s[2]],
  };
}
export function shortNws(p) {
  const d = p.detailedForecast || "";
  const out = [String(p.shortForecast || "").replace(/\.$/, "")];
  const t = /(Low|High) (?:around|near) (-?\d+)/.exec(d);
  if (t) out.push(`${t[1]} ${t[2]}°F`);
  else if (fin(p.temperature)) out.push(`${p.isDaytime ? "High" : "Low"} ${p.temperature}°F`);
  const w = /((?:(?:north|south)?(?:east|west)|north|south)(?:\s+(?:(?:north|south)?(?:east|west)|north|south))*) wind (?:around |)(\d+)(?: to (\d+))? mph(?:, with gusts as high as (\d+) mph)?/i.exec(d);
  if (w) out.push(`${abbrDir(w[1])} ${w[2]}${w[3] ? `-${w[3]}` : ""} mph${w[4] ? `, gusts ${w[4]}` : ""}`);
  const s = /New snow accumulation of (?:(\d+) to )?(\d+|less than (?:one|half an) inch)/i.exec(d);
  if (s) out.push(`New snow ${s[1] ? `${s[1]}-${s[2]} in` : /less/i.test(s[2]) ? "under 1 in" : `${s[2]} in`}`);
  return out.filter(Boolean).join(". ") + ".";
}

/* ---------- avalanche ---------- */
function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export function zoneAt(layer, lat, lon) {
  for (const f of layer?.features || []) {
    const g = f.geometry; if (!g) continue;
    const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    if (polys.some((poly) => inRing([lon, lat], poly[0]) && !poly.slice(1).some((h) => inRing([lon, lat], h)))) return f;
  }
  return null;
}
const strip = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
// spot.avy = { center, zone } for the default resorts; else look the point up in the national map layer.
export async function avalanche(spot, getJson) {
  const layer = await getJson(`${AVY}/products/map-layer`);
  const f = spot.avy ? (layer.features || []).find((x) => String(x.id) === String(spot.avy.zone)) : zoneAt(layer, spot.lat, spot.lon);
  if (!f) return { none: true };
  const p = f.properties || {};
  const out = { zone: p.name, center: p.center, link: p.link || p.center_link, level: p.danger_level, offSeason: !!p.off_season, bands: null, problems: [], bottom: "",
    tz: p.timezone || "America/Los_Angeles" };
  // The map layer's dates carry no zone suffix; they are UTC (start 02:00 = 6 PM Pacific, NWAC's posting time).
  if (p.start_date && p.end_date) Object.assign(out, forecastDates({ published_time: p.start_date + "Z", expires_time: p.end_date + "Z" }, out.tz));
  try {
    const d = await getJson(`${AVY}/product?type=forecast&center_id=${encodeURIComponent(p.center_id)}&zone_id=${f.id}`);
    const cur = (d?.danger || []).find((x) => x.valid_day === "current");
    if (cur) out.bands = { above: cur.upper, near: cur.middle, below: cur.lower };
    Object.assign(out, forecastDates(d, out.tz));
    out.problems = (d?.forecast_avalanche_problems || []).map((x) => ({ name: x.name, likelihood: x.likelihood }));
    out.bottom = strip(d?.bottom_line).slice(0, 400);
  } catch { /* the map rating still shows */ }
  return out;
}

// Each forecast's own date (Scott, 2026-12-18). NWAC issues at 6 PM for the next day and the product expires at 6 PM on
// that day, so the day it is for is the local date of expires_time minus 12 hours. updated_at is shown when it is
// more than 15 minutes after the issue time (NWAC edits some zones up to a few hours later).
export function forecastDates(d, tz = "America/Los_Angeles") {
  const t = (x) => (x ? Date.parse(x) : NaN);
  const pub = t(d?.published_time), exp = t(d?.expires_time), upd = t(d?.updated_at);
  if (!Number.isFinite(exp)) return {};
  const day = (ms) => new Date(ms).toLocaleDateString("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).replace(",", "");
  const wk = (ms) => new Date(ms).toLocaleDateString("en-US", { timeZone: tz, weekday: "short" });
  const hm = (ms) => new Date(ms).toLocaleTimeString("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" });
  const validFor = day(exp - 12 * 3600e3);
  const validIso = new Date(exp - 12 * 3600e3).toLocaleDateString("en-CA", { timeZone: tz });
  let label = `Forecast for ${validFor}`;
  if (Number.isFinite(pub)) label += `, issued ${wk(pub)} ${hm(pub)}`;
  if (Number.isFinite(upd) && Number.isFinite(pub) && upd - pub > 15 * 60e3) label += `, updated ${wk(upd) === wk(pub) ? "" : wk(upd) + " "}${hm(upd)}`;
  return { validFor, validIso, issuedLabel: label };
}

/* ---------- forecast-only summary (searched spots, and a fallback when summaries.json has no fresh entry) ---------- */
// The takeaway only: no live numbers (those live in Current conditions). Best day, trend vs the past 3 days, and the
// avalanche implication. Used for searched spots and when summaries.json has no fresh entry.
export function plainSummary({ sum, avy }) {
  const bits = [];
  const next5 = (sum?.next || []).slice(0, 5).filter((d) => d.range);
  const bestDay = next5.reduce((a, d) => (!a || d.range.mid > a.range.mid ? d : a), null);
  const past = (sum?.days || []).reduce((a, d) => a + (d.snow || 0), 0);
  const d5 = sum?.d5?.range?.mid ?? 0;
  if (bestDay && bestDay.range.mid >= 2) {
    const day = new Date(`${bestDay.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" });
    bits.push(`Best snow day looks like ${day}${d5 > past + 2 ? ", with more coming than the last 3 days brought" : ""}.`);
  } else bits.push(past >= 2 ? "Mostly dry ahead, so ski the recent snow before it settles." : "Little new snow ahead or behind, so expect firm or old snow.");
  if (avy?.bands?.above >= 3 || avy?.level >= 3) bits.push("Avalanche danger is elevated, so keep backcountry terrain simple.");
  return bits.join(" ");
}
const fmtR = (r) => { const a = Math.round(r.lo * 10) / 10, b = Math.round(r.hi * 10) / 10; return a === b ? `${a}"` : `${a}-${b}"`; };
