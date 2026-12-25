// page/bands.js
// Elevation bands for the 30 places.json resorts and backcountry zones (Scott approved, 2026-12-25; plan: "Weather
// Window Feedback Plan 2026-12-25", section "Elevation bands (NWAC)"). Shared by the browser and scripts/wx/build.mjs.
// A place in an NWAC zone uses that zone's Lower, Middle and Upper bands, so each band lines up with NWAC's danger
// rating for it. A place outside NWAC (Bachelor, Schweitzer, the 3 Canadian resorts) uses its Base, Mid and Top points.
// The forecast for a band is taken at the band's middle elevation, at the place's own latitude and longitude.
//
// NWAC band heights in feet, [low, high] for Lower, Middle, Upper. Source: elevation_band_names in avalanche.org's zone
// config (https://api.avalanche.org/v2/public/avalanche-center/NWAC), read 2026-12-25. Only active zones are listed.
export const NWAC_BANDS = {
  3020: [[3000, 4500], [4500, 5500], [5500, 6500]],   // Olympics
  3021: [[2500, 4500], [4500, 5500], [5500, 7500]],   // West Slopes North
  3022: [[2500, 4500], [4500, 5500], [5500, 7500]],   // West Slopes Central
  3023: [[3500, 5500], [5500, 6500], [6500, 8000]],   // West Slopes South
  3024: [[3000, 5000], [5000, 6000], [6000, 7000]],   // Stevens Pass
  3028: [[2500, 4000], [4000, 5500], [5500, 6500]],   // Snoqualmie Pass
  3029: [[3000, 5000], [5000, 6500], [6500, 8000]],   // East Slopes North
  3030: [[2500, 5000], [5000, 6000], [6000, 7500]],   // East Slopes Central
  3031: [[3000, 5000], [5000, 6000], [6000, 7500]],   // East Slopes South
  3032: [[3500, 5500], [5500, 6500], [6500, 8500]],   // Mt Hood
};
// Pressure levels for free-air temperature and wind by height, with their ICAO standard-atmosphere heights in feet.
// Real heights run 100 to 500 ft lower in cold air. Each band reads the level nearest its request elevation.
export const LEVELS = [[900, 3240], [850, 4780], [800, 6390]];
export const levelFor = (ft) => LEVELS.reduce((a, l) => (Math.abs(l[1] - ft) < Math.abs(a[1] - ft) ? l : a))[0];
export const PRESSURE_VARS = LEVELS.flatMap(([hpa]) => [`temperature_${hpa}hPa`, `wind_speed_${hpa}hPa`]);

// The 3 bands for one places.json entry, or null. Each: { key, name, lo, hi, ft (request elevation), hpa, source }.
export function placeBands(p) {
  const zone = p?.avalanche?.center === "NWAC" ? NWAC_BANDS[p.avalanche.zone] : null;
  if (zone) {
    return zone.map(([lo, hi], i) => ({ key: ["lower", "middle", "upper"][i], name: ["Lower", "Middle", "Upper"][i], lo, hi,
      ft: Math.round((lo + hi) / 2), source: "nwac" })).map((b) => ({ ...b, hpa: levelFor(b.ft) }));
  }
  const pt = (role) => p?.points?.find((x) => x.role === role)?.elev_ft;
  const base = pt("Base"), top = pt("Top");
  if (!Number.isFinite(base) || !Number.isFinite(top)) return null;
  const mid = Number.isFinite(pt("Mid")) ? pt("Mid") : Math.round((base + top) / 2);
  return [["base", "Base", base], ["mid", "Mid", mid], ["top", "Top", top]]
    .map(([key, name, ft]) => ({ key, name, lo: null, hi: null, ft, source: "points", hpa: levelFor(ft) }));
}
// The place's terrain against a band: "in", "above" (the band is above the top) or "below" (below the base).
export function reach(p, b) {
  const pt = (role) => p?.points?.find((x) => x.role === role)?.elev_ft;
  const base = pt("Base"), top = pt("Top");
  if (b.lo == null || !Number.isFinite(base) || !Number.isFinite(top)) return "in";
  return b.lo >= top ? "above" : b.hi <= base ? "below" : "in";
}
// One request for a place's 3 bands: snowfall and temperature from the 4 snow models at each band's elevation.
// Freezing level is left out: it does not change with the requested elevation, so the main forecast's is used.
// Weight: 2 variables x 4 models = 8, under 10, so 1 call per location, 3 per place (wxstatic.js omWeight).
const OM = "https://api.open-meteo.com/v1/forecast";
const BAND_MODELS = "ecmwf_ifs,gfs_seamless,icon_seamless,gem_seamless";
export function bandUrl(s, bands) {
  const rep = (v) => bands.map(() => v).join(",");
  return `${OM}?latitude=${rep(s.lat.toFixed(4))}&longitude=${rep(s.lon.toFixed(4))}&elevation=${bands.map((b) => Math.round(b.ft / 3.28084)).join(",")}`
    + `&hourly=snowfall,temperature_2m&models=${BAND_MODELS}&forecast_days=3&timezone=auto&temperature_unit=fahrenheit&precipitation_unit=inch`;
}
