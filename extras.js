// page/extras.js
// Per-card extras for the Ski snow totals (Scott, 2026-12-17): current conditions, NWS today/tonight text, avalanche
// danger by elevation band, cam links, and the plain-language summary. Pure helpers are exported so the summaries job
// (scripts/summaries/gather.mjs) builds its facts with the same code the page uses.
const OM = "https://api.open-meteo.com/v1/forecast";
const AVY = "https://api.avalanche.org/v2/public";
const NWS = "https://api.weather.gov";
export const DANGER = { 1: "Low", 2: "Moderate", 3: "Considerable", 4: "High", 5: "Extreme" };
const fin = (x) => typeof x === "number" && Number.isFinite(x);

// Cams per default resort. still = a public JPEG the summaries job reads (WSDOT, fetch-checked 2026-12-17);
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
  return (f?.properties?.periods || []).slice(0, 2).map((p) => ({ name: p.name, text: p.detailedForecast || p.shortForecast }));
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
  const out = { zone: p.name, center: p.center, link: p.link || p.center_link, level: p.danger_level, offSeason: !!p.off_season, bands: null, problems: [], bottom: "" };
  try {
    const d = await getJson(`${AVY}/product?type=forecast&center_id=${encodeURIComponent(p.center_id)}&zone_id=${f.id}`);
    const cur = (d?.danger || []).find((x) => x.valid_day === "current");
    if (cur) out.bands = { above: cur.upper, near: cur.middle, below: cur.lower };
    out.problems = (d?.forecast_avalanche_problems || []).map((x) => ({ name: x.name, likelihood: x.likelihood }));
    out.bottom = strip(d?.bottom_line).slice(0, 400);
  } catch { /* the map rating still shows */ }
  return out;
}

/* ---------- forecast-only summary (searched spots, and a fallback when summaries.json has no fresh entry) ---------- */
export function plainSummary({ name, now, sum, avy, depth }) {
  const bits = [];
  if (now?.sky) bits.push(`${now.sky} right now${fin(now.temp) ? `, ${now.temp}°F` : ""}${fin(now.wind) ? `, wind ${now.dir} ${now.wind} mph` : ""}.`);
  const h24 = sum?.h24?.range, d5 = sum?.d5?.range;
  if (h24) bits.push(h24.hi < 0.5 ? "Little or no new snow in the next 24 hours." : `${fmtR(h24)} of snow in the next 24 hours.`);
  if (d5) bits.push(`${fmtR(d5)} over 5 days.`);
  if (fin(sum?.snowLevel)) bits.push(`Snow level near ${(Math.round(sum.snowLevel / 100) * 100).toLocaleString("en-US")} ft.`);
  const past = (sum?.days || []).reduce((a, d) => a + (d.snow || 0), 0);
  if (sum?.days?.length) bits.push(past >= 0.5 ? `About ${Math.round(past * 10) / 10}" fell in the last 3 days.` : "Dry the last 3 days.");
  if (fin(depth?.in)) bits.push(`${Math.round(depth.in)}" on the ground at SNOTEL ${depth.name}.`);
  if (avy?.bands && avy.bands.above > 0) bits.push(`Avalanche danger ${DANGER[avy.bands.above]} above treeline.`);
  else if (avy?.level > 0) bits.push(`Avalanche danger ${DANGER[avy.level]} overall.`);
  return bits.join(" ");
}
const fmtR = (r) => { const a = Math.round(r.lo * 10) / 10, b = Math.round(r.hi * 10) / 10; return a === b ? `${a}"` : `${a}-${b}"`; };
