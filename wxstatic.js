// page/wxstatic.js
// Shared by the browser and scripts/wx/build.mjs (Scott, 2026-12-19). A GitHub Actions job fetches the Open-Meteo
// forecasts for every tracked spot and writes one small JSON file per spot to wx/ on Pages, so a ski page load reads
// static files and makes no Open-Meteo calls. Only ad-hoc searched places call Open-Meteo from the browser.
const fin = (x) => typeof x === "number" && Number.isFinite(x);
// One file per spot, keyed on where the forecast is taken: latitude, longitude and elevation in feet.
export const wxKey = (s) => `${s.lat.toFixed(4)}_${s.lon.toFixed(4)}_${fin(s.elev_ft) ? Math.round(s.elev_ft) : "na"}`;
// The spots the job covers: places.json resorts and backcountry zones (their Mid point), and every OpenSkiMap area that
// the Nearby list can show (the same filter as totals.js nearest()), minus areas within 3 mi of a places.json resort.
export const areaOk = (a) => a.top - a.base >= 500 && !/private|closed|former/i.test(a.name);
export function fromPlace(p) {
  const pt = p.points.find((x) => x.role === "Mid") || p.points[0];
  return { id: p.id, name: p.title, lat: pt.lat, lon: pt.lon, elev_ft: pt.elev_ft };
}
export const fromArea = (a) => ({ id: `osm:${a.name}|${a.st}`, name: a.name, lat: a.lat, lon: a.lon, elev_ft: Math.round((a.base + a.top) / 2) });
// Weighted Open-Meteo calls for one request, by the repo's formula (engine/models.js weight(); Open-Meteo counts more
// than 10 variables or more than 14 days as extra calls). Each location counts; a request never counts below 1 per location.
export function omWeight(url) {
  const q = new URL(url).searchParams;
  const locs = (q.get("latitude") || "").split(",").length, models = (q.get("models") || "x").split(",").length;
  const vars = ["hourly", "current", "daily"].map((k) => q.get(k)).filter(Boolean).join(",").split(",").length * models;
  const days = (+q.get("forecast_days") || 7) + (+q.get("past_days") || 0);
  return locs * Math.max(1, vars / 10) * Math.max(1, days / 14);
}
