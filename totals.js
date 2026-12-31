// page/totals.js
// Ski snow totals (design: "Mountain Weather Page - Ski Snow Totals - Design", approved 2026-12-17).
// One card per spot: 24 h, 5-day and 10-day snow with a low-to-high bar across four models, the snow level,
// SNOTEL depth, and a last-3-days strip. Search covers US ski areas (ski-areas.json, from OpenSkiMap) and US
// towns (Open-Meteo geocoding). A picked spot opens under "Viewing"; the star saves it as a favorite (Lisa, 2026-12-18).
// Snow level is an estimate: Open-Meteo has no snow level variable, so it is the freezing level minus 1,000 ft.
const MODELS = [["ecmwf_ifs", "ECMWF"], ["gfs_seamless", "GFS"], ["icon_seamless", "ICON"], ["gem_seamless", "GEM"]];
import { ROAD_FACTOR, MAX_DRIVE_MI } from "./rank.js";
import { defaultHalf, CHIPS, SPRITE, icon, targetDay, dayLabel, wxDays, rankBy, rowParts, weatherScore, weatherTag, conditions, snowKind, surfaceNow } from "./best.js";
import { placeBands, reach, bandUrl, PRESSURE_VARS } from "./bands.js";
import { wxKey } from "./wxstatic.js";
import { CAMS, DANGER, auxUrl, nowFacts, nwsText, avalanche, plainSummary } from "./extras.js";
import { DANGER_PENALTY } from "./rank.js";
import { initTips } from "./tips.js";
import { tempPill, windPill, snowPill, visChip, cloudChip, skyChip } from "./pills.js";
import { reratio } from "./ratio.js";
const OM = "https://api.open-meteo.com/v1/forecast";
const GEO = "https://geocoding-api.open-meteo.com/v1/search";
const AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1";
const FAV_KEY = "mw3:snow-favs";
const SHUT_KEY = "mw3:snow-shut";
const TTL = 30 * 60000;
const SNOW_LEVEL_DROP_FT = 1000;
const LAST_KEY = "mw3:snow-last";   // the last spot picked from search (a ski area or town, never the viewer's position)
const NEAR_N = 6;
const HOME_KEY = "mw3:snow-home";   // a zip code or town the viewer typed (Scott, 2026-12-18); kept in this browser
// Home list (Scott, 2026-12-18): favorites when there are any; else the ski areas nearest the viewer's location;
// else a prompt to share a location or search. No hardcoded Washington list.

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const r1 = (x) => (fin(x) ? (x < 10 ? Math.round(x * 10) / 10 : Math.round(x)) : null);
// Daily amounts to the nearest half inch (Scott, 2026-12-18): whole numbers without ".0", "<0.5" for a trace, "" for none.
export const half = (x) => (!fin(x) || x < 0.05 ? "" : x < 0.25 ? "<0.5" : String(Math.round(x * 2) / 2));
// The 4-model range next to a mean (Scott, 2026-12-31: "so big days aren't hidden"), shown when the lowest and highest
// models differ by 1 inch or more after rounding to the half inch: " 1–4″". r is a spread() result.
export function modelRange(r) {
  if (!r || !fin(r.lo) || !fin(r.hi) || Math.round(r.hi * 2) / 2 - Math.round(r.lo * 2) / 2 < 1) return "";
  return ` <small class="st-rng" data-tip="mrange" aria-label="${half(r.lo) || "0"} to ${half(r.hi)} inches across models">${half(r.lo) || "0"}–${half(r.hi)}″</small>`;
}
const whole = (x) => (fin(x) ? Math.round(x) : null);
// Bar color by amount, same on past and forecast bars: blue below 6 in, muted gold from 6, bright gold from 12.
export const tier = (x) => (!fin(x) ? 0 : Math.round(x * 2) / 2 >= 12 ? 2 : Math.round(x * 2) / 2 >= 6 ? 1 : 0);
const ft = (x) => (fin(x) ? `${Math.round(x / 100) * 100}`.replace(/\B(?=(\d{3})+$)/g, ",") : "–");
const LS = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } },
};

const cache = new Map();
// fresh (a user's Refresh, Scott 2026-12-31): skip this page's memory cache and the browser's HTTP cache.
async function json(url, { fresh = false } = {}) {
  const hit = cache.get(url);
  if (!fresh && hit && Date.now() - hit.at < TTL) return hit.p;
  const once = () => fetch(url, fresh ? { cache: "no-store" } : undefined).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
  const p = once().catch((e) => (url.startsWith(AWDB) ? new Promise((res) => setTimeout(res, 2000)).then(once) : Promise.reject(e)));
  cache.set(url, { at: Date.now(), p });
  p.catch(() => cache.delete(url));
  return p;
}

/* ---------- pure math (exported for tests) ---------- */
// Sum one model's hourly snowfall from index i0 for n hours. null when more than 10% of the hours are missing.
export function windowSum(series, i0, n) {
  const part = series.slice(i0, i0 + n);
  if (part.length < n) return null;
  const miss = part.filter((v) => !fin(v)).length;
  if (miss > n * 0.1) return null;
  return part.reduce((a, v) => a + (fin(v) ? v : 0), 0);
}
// { lo, hi, mid, n } across models; mid is the mean.
export function spread(vals) {
  const v = vals.filter(fin);
  if (!v.length) return null;
  return { lo: Math.min(...v), hi: Math.max(...v), mid: v.reduce((a, b) => a + b, 0) / v.length, n: v.length };
}
const meanAt = (lists, i) => spread(lists.map((l) => l[i]))?.mid ?? null;

// Raw Open-Meteo hourly response -> card numbers. nowMs picks the current hour in the response's own time zone.
// NOW / LATER on the card (Scott, 2026-12-31): before this local hour LATER is this afternoon and evening; from it on,
// LATER is tomorrow. The one place the cutoff lives.
export const LATER_CUTOFF_HOUR = 12;
export function summarize(d, nowMs = Date.now(), aux = null) {
  d = reratio(d);   // temperature-based snow ratio (ratio.js); a no-op on an already re-ratioed response
  const h = d.hourly, off = (d.utc_offset_seconds || 0) * 1000;
  const t = h.time.map((s) => Date.parse(`${s}:00Z`) - off);
  let i0 = t.findIndex((x) => x > nowMs - 3600000);
  if (i0 < 0) i0 = t.length;
  const snow = MODELS.map(([m]) => h[`snowfall_${m}`] || []);
  const frz = MODELS.map(([m]) => h[`freezing_level_height_${m}`] || []);
  const temp = MODELS.map(([m]) => h[`temperature_2m_${m}`] || []);
  const win = (n) => {
    const per = snow.map((s) => windowSum(s, i0, n));
    return { range: spread(per), per: MODELS.map(([, name], k) => [name, per[k]]) };
  };
  // Snow hours (Scott, 2026-12-29): the snowfall-weighted model-mean temperature at the spot's elevation and
  // snow level (freezing level minus 1,000 ft) over the hours that snow at least 0.02 in. null when none snow.
  const snowHours = (idx) => {
    let w = 0, tw = 0, sw = 0, tn = 0, sn = 0;
    for (const i of idx) {
      const s = meanAt(snow, i);
      if (!fin(s) || s < 0.02) continue;
      w += s;
      const tp = meanAt(temp, i), fz = meanAt(frz, i);
      if (fin(tp)) { tw += tp * s; tn += s; }
      if (fin(fz)) { sw += Math.max(0, fz - SNOW_LEVEL_DROP_FT) * s; sn += s; }
    }
    return { snowT: w && tn ? tw / tn : null, snowSL: w && sn ? sw / sn : null };
  };
  const range = (a, n) => { const r = []; for (let i = a; i < Math.min(a + n, t.length); i++) r.push(i); return r; };
  // Next 24 h snow level: the lowest model-mean freezing level in the next 24 h, minus 1,000 ft.
  const frz24 = [];
  for (let i = i0; i < Math.min(i0 + 24, t.length); i++) { const m = meanAt(frz, i); if (fin(m)) frz24.push(m); }
  // Last 3 local days before today.
  const days = [];
  const dayOf = (i) => h.time[i].slice(0, 10);
  const today = i0 < t.length ? dayOf(i0) : null;
  const byDay = new Map();
  for (let i = 0; i < i0; i++) {
    const k = dayOf(i);
    if (k === today) continue;
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(i);
  }
  for (const [k, idx] of [...byDay].slice(-3)) {
    const sn = idx.reduce((a, i) => a + (meanAt(snow, i) || 0), 0);
    const fz = idx.map((i) => meanAt(frz, i)).filter(fin);
    const tp = idx.map((i) => meanAt(temp, i)).filter(fin);
    days.push({
      day: k, snow: sn,
      frzLo: fz.length ? Math.min(...fz) : null, frzHi: fz.length ? Math.max(...fz) : null,
      hi: tp.length ? Math.max(...tp) : null, lo: tp.length ? Math.min(...tp) : null,
    });
  }
  // Next 10 local days from today: per-model daily sums, then the spread across models.
  const fwd = new Map();
  for (let i = 0; i < t.length; i++) { const k = dayOf(i); if (today && k >= today) { if (!fwd.has(k)) fwd.set(k, []); fwd.get(k).push(i); } }
  const next = [...fwd].slice(0, 10).map(([k, idx]) => {
    const per = snow.map((s) => windowSum(idx.map((i) => s[i]), 0, idx.length));
    const tp = idx.map((i) => meanAt(temp, i)).filter(fin);   // model-mean temperature, the whole local day
    return { day: k, range: spread(per), per, hi: tp.length ? Math.max(...tp) : null, lo: tp.length ? Math.min(...tp) : null, ...snowHours(idx) };
  });
  // The last 72 hours before the current hour as model means, for surfaceNow() in best.js (Scott, 2026-12-29). Wind,
  // cloud and precipitation come from aux by local time, where aux has that hour (live files: from today's midnight).
  const ah = aux?.hourly, at = new Map((ah?.time || []).map((x, j) => [x, j]));
  const av = (k, x) => { const j = at.get(x); return j === undefined ? null : fin(ah[k]?.[j]) ? ah[k][j] : null; };
  const past = range(Math.max(0, i0 - 72), Math.min(72, i0)).map((i) => ({ t: h.time[i], snow: meanAt(snow, i), temp: meanAt(temp, i), frz: meanAt(frz, i),
    wind: av("wind_speed_10m", h.time[i]), cloud: av("cloud_cover", h.time[i]), precip: av("precipitation", h.time[i]) }));
  // The last 24 hours before the current hour (the file carries 3 past days), model by model.
  const back = Math.min(24, i0);
  const p24 = { range: back ? spread(snow.map((s) => windowSum(s, i0 - back, back))) : null };
  // This afternoon and evening (the card's LATER before LATER_CUTOFF_HOUR, Scott 2026-12-31): today's hours from the
  // cutoff to midnight that are still ahead, per model, with the model-mean high and low. Spot-local time from the file.
  const aftIdx = [];
  for (let i = i0; i < t.length && dayOf(i) === today; i++) if (+h.time[i].slice(11, 13) >= LATER_CUTOFF_HOUR) aftIdx.push(i);
  const aftT = aftIdx.map((i) => meanAt(temp, i)).filter(fin);
  const aft = aftIdx.length ? { range: spread(snow.map((s) => windowSum(aftIdx.map((i) => s[i]), 0, aftIdx.length))),
    hi: aftT.length ? Math.max(...aftT) : null, lo: aftT.length ? Math.min(...aftT) : null } : null;
  return {
    next, p24, aft, off: d.utc_offset_seconds || 0,
    h24: { ...win(24), ...snowHours(range(i0, 24)) }, d3: win(72), d5: win(120), w7: win(168), d10: win(240),
    snowLevel: frz24.length ? Math.max(0, Math.min(...frz24) - SNOW_LEVEL_DROP_FT) : null,
    frzNow: meanAt(frz, i0), days, past, cur: aux?.current ?? null,
  };
}

const R = 3958.8;
export function miles(a, b) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/* ---------- data ---------- */
let skiAreas = null, sntl = null;
export const getJson = (url) => json(url);
const loadAreas = () => (skiAreas ??= json("ski-areas.json").then((d) => d.areas.map(([name, st, lat, lon, base, top]) => ({ name, st, lat, lon, base, top }))));
const loadSntl = () => (sntl ??= json(`${AWDB}/stations?stationTriplets=*:*:SNTL&returnForecastPointMetadata=false`)
  .then((l) => l.map((s) => ({ triplet: s.stationTriplet, name: s.name, lat: s.latitude, lon: s.longitude, elev_ft: s.elevation }))));

async function nearestStation(spot) {
  if (spot.snotel) return spot.snotel;
  const list = await loadSntl();
  let best = null;
  for (const s of list) { const mi = miles(spot, s); if (!best || mi < best.mi) best = { ...s, mi }; }
  return best && best.mi <= 25 ? best : null;
}
export async function depth(spot) {
  let st;
  try { st = await nearestStation(spot); } catch { return { in: null, failed: true }; }
  if (!st) return null;
  const day = (ms) => new Date(ms - 8 * 3600000).toISOString().slice(0, 10);
  const url = `${AWDB}/data?stationTriplets=${st.triplet}&elements=SNWD&duration=DAILY&beginDate=${day(Date.now() - 5 * 86400000)}&endDate=${day(Date.now())}&periodRef=END`;
  const raw = await json(url);
  const vals = (raw?.[0]?.data?.[0]?.values || []).filter((v) => fin(v.value));
  const last = vals[vals.length - 1];
  return last ? { in: last.value, date: last.date, name: st.name, mi: st.mi ?? null } : { in: null, name: st.name };
}
// One request for many spots (Open-Meteo takes comma-separated points and returns one result per point), so the
// cards never burst past the per-minute limit. One retry after a 429.
// Per-spot saved copies for offline use (Scott, 2026-12-18). The forecast and current-conditions requests batch every
// shown spot into one URL, and that URL changes when a favorite is added, so the service worker's copy of an older
// batch can't answer a new one. Each spot's last good answer is kept in localStorage and used when a batch fails.
const SAVE_PREFIX = "mw3:spot:";
const spotKey = (kind, s) => `${SAVE_PREFIX}${kind}:${s.lat.toFixed(4)},${s.lon.toFixed(4)},${Math.round(s.elev_ft)}`;
export async function batchWithSaved(kind, spots, fetchAll) {
  try {
    const list = await fetchAll();
    spots.forEach((s, i) => { try { if (list[i]) localStorage.setItem(spotKey(kind, s), JSON.stringify(list[i])); } catch { /* quota or blocked */ } });
    return list;
  } catch (e) {
    const saved = spots.map((s) => { try { return JSON.parse(localStorage.getItem(spotKey(kind, s))); } catch { return null; } });
    if (saved.some(Boolean)) return saved;
    throw e;
  }
}
export async function forecast(spots) {
  return batchWithSaved("fc", spots, () => forecastLive(spots));
}
export const forecastUrl = (spots) => `${OM}?latitude=${spots.map((s) => s.lat.toFixed(4)).join(",")}&longitude=${spots.map((s) => s.lon.toFixed(4)).join(",")}`
    + `&elevation=${spots.map((s) => (fin(s.elev_ft) ? Math.round(s.elev_ft / 3.28084) : "nan")).join(",")}`   // nan: the API's own terrain height
    + `&hourly=snowfall,freezing_level_height,temperature_2m&models=${MODELS.map((m) => m[0]).join(",")}`
    + "&forecast_days=11&past_days=3&timezone=auto&temperature_unit=fahrenheit&precipitation_unit=inch";
async function forecastLive(spots) {
  const url = forecastUrl(spots);
  const d = await json(url).catch(async (e) => { await new Promise((r) => setTimeout(r, 5000)); cache.delete(url); return json(url); });
  return Array.isArray(d) ? d : [d];
}

// Where a spot's forecast comes from (Scott, 2026-12-19). Tracked spots read wx/<key>.json, written every hour by the
// Pages job (scripts/wx/build.mjs), so a page load makes no Open-Meteo calls. A spot without a file (a searched town or
// place point) calls Open-Meteo for that one location, and the answer is kept in localStorage for an hour. The spot
// page's Refresh (force) always calls Open-Meteo for that one spot. Returns { at, fc, aux, src }.
const LIVE_PREFIX = "mw3:live:";
const LIVE_TTL = 60 * 60000;
async function spotData(s, { force = false } = {}) {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(LIVE_PREFIX + wxKey(s))); } catch { return null; } })();
  if (!force) {
    const file = await json(`wx/${wxKey(s)}.json?t=${Math.floor(Date.now() / 600000)}`).catch(() => null);
    const newest = [file && { ...file, src: "static" }, saved && { ...saved, src: "live" }].filter((x) => x?.fc && x.at).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    if (file?.fc) return newest;
    if (newest && Date.now() - Date.parse(newest.at) < LIVE_TTL) return newest;
  }
  const fu = forecastUrl([s]), au = auxUrl([s], BANDS.has(s.id) ? PRESSURE_VARS : []);
  const [fc, aux] = await Promise.all([json(fu, { fresh: force }), json(au, { fresh: force }).catch(() => null)]);
  const rec = { at: new Date().toISOString(), fc: Array.isArray(fc) ? fc[0] : fc, aux: Array.isArray(aux) ? aux[0] : aux };
  try { localStorage.setItem(LIVE_PREFIX + wxKey(s), JSON.stringify(rec)); } catch { /* quota or blocked */ }
  return { ...rec, src: "live" };
}
// "Updated 2 h ago" on every card and the spot page (Scott, 2026-12-25); a file older than 3 hours says so (the
// hourly job missed it: see the Pages run's summary). The exact time is in the title. A timer keeps it current.
export function ago(at, now = Date.now()) {
  const m = Math.max(0, Math.round((now - Date.parse(at)) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
// Overdue (Scott, 2026-12-31: show the stale banner honestly): a main place's file should be under an hour old and the
// catch-up job re-runs the build past 2 hours (.github/workflows/wx-catchup.yml); other ski areas refresh every 6 hours.
export const LATE_MS = { place: 2 * 3600000, area: 7 * 3600000 };
const lateFor = (id) => (/^osm:/.test(id || "") ? LATE_MS.area : LATE_MS.place);
const updatedText = (st) => (st?.at ? `Updated ${ago(st.at)}${st.src === "live" ? " · fetched in this browser" : Date.now() - Date.parse(st.at) > (+st.late || LATE_MS.place) ? " · refresh overdue" : ""}` : "");
const updSpan = (st, cls = "st-upd", id = "") => (st?.at ? `<span class="${cls}" data-tip="updated" data-at="${esc(st.at)}" data-src="${esc(st.src || "")}" data-late="${lateFor(id)}" title="${esc(new Date(st.at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }))}">${esc(updatedText({ ...st, late: lateFor(id) }))}</span>` : "");
// The refresh control on every card's Updated line and on the spot page (Scott, 2026-12-31: "any user must be able to
// pull fresh current conditions on demand"). One Open-Meteo forecast and one current-conditions request for this spot,
// from the viewer's own browser, so it counts against their network's quota, not the shared build budget.
export const REFRESH_COOLDOWN_MS = 60000;
function refreshBtn(spot, refresh, cls = "st-rf") {
  const busy = !!refresh?.busy;
  return `<button type="button" class="st-link-btn ${cls}" data-spot-refresh="${esc(spot.id)}"${busy ? ' disabled aria-busy="true"' : ""} aria-label="${busy ? "Updating" : "Refresh"} ${esc(spot.name || "")} now">${busy ? '<span class="st-spin" aria-hidden="true"></span>Updating…' : "↻ Refresh"}</button>`;
}
const refreshMsg = (refresh, cls = "sp-msg") => (refresh?.msg ? `<p class="${cls}" role="status">${esc(refresh.msg)}</p>` : "");

// Elevation bands for the 30 places (bands.js), by place id. Filled by mountTotals() from places.json.
const BANDS = new Map();
const BAND_PREFIX = "mw3:bands:";
// Band forecasts: wx/b_<id>.json from the Pages job, or this browser's last Refresh, whichever is newer. With neither,
// nothing is fetched on load (the job covers the 30 places); the spot page's Refresh makes one Open-Meteo request for
// this place's 3 bands.
async function bandData(s, { force = false } = {}) {
  const cfg = BANDS.get(s.id);
  if (!cfg) return null;
  if (!force) {
    const file = await json(`wx/b_${encodeURIComponent(s.id)}.json?t=${Math.floor(Date.now() / 600000)}`).catch(() => null);
    let saved = null; try { saved = JSON.parse(localStorage.getItem(BAND_PREFIX + s.id)); } catch { /* none */ }
    const got = [file?.fc?.length === cfg.length && { ...file, src: "static" }, saved?.fc && saved].filter(Boolean).sort((x, y) => Date.parse(y.at) - Date.parse(x.at))[0];
    return got || { none: true };
  }
  const u = bandUrl(s, cfg);
  if (force) cache.delete(u);
  const d = await json(u);
  const rec = { at: new Date().toISOString(), id: s.id, bands: cfg, fc: Array.isArray(d) ? d : [d], src: "live" };
  try { localStorage.setItem(BAND_PREFIX + s.id, JSON.stringify(rec)); } catch { /* quota or blocked */ }
  return rec;
}
// Per band: next 24 h and 3 day snow (model mean), temperature now and the 24 h low to high, and free-air temperature
// and wind at the band's pressure level from the aux request.
export function bandRows(file, aux, nowMs = Date.now()) {
  if (!file?.fc?.length) return null;
  return file.bands.map((b, k) => {
    const d = reratio(file.fc[k]), h = d?.hourly;
    if (!h?.time) return { ...b, ok: false };
    const off = (d.utc_offset_seconds || 0) * 1000;
    let i0 = h.time.findIndex((t) => Date.parse(`${t}:00Z`) - off > nowMs - 3600000);
    if (i0 < 0) i0 = 0;
    const snow = MODELS.map(([m]) => h[`snowfall_${m}`] || []), temp = MODELS.map(([m]) => h[`temperature_2m_${m}`] || []);
    const sum = (n) => spread(snow.map((l) => windowSum(l, i0, Math.min(n, l.length - i0))))?.mid ?? null;
    const t24 = []; for (let i = i0; i < Math.min(i0 + 24, h.time.length); i++) { const m = meanAt(temp, i); if (fin(m)) t24.push(m); }
    const ah = aux?.hourly, j = ah?.time ? Math.max(0, ah.time.indexOf(h.time[i0])) : -1;
    const fa = (v) => (j >= 0 && fin(ah[v]?.[j]) ? ah[v][j] : null);
    const w24 = j >= 0 ? (ah[`wind_speed_${b.hpa}hPa`] || []).slice(j, j + 24).filter(fin) : [];
    return { ...b, ok: true, s24: sum(24), s72: sum(72), tNow: meanAt(temp, i0), tLo: t24.length ? Math.min(...t24) : null, tHi: t24.length ? Math.max(...t24) : null,
      faT: fa(`temperature_${b.hpa}hPa`), faW: fa(`wind_speed_${b.hpa}hPa`), faWmax: w24.length ? Math.max(...w24) : null };
  });
}
// The best AM or PM weather window in the next 3 days, by best.js weatherScore(): "Sat AM · Good weather".
export function bestWindow(days) {
  let top = null;
  for (const d of (days || []).slice(0, 3)) for (const hf of ["am", "pm"]) {
    const sc = weatherScore(d[hf]);
    if (fin(sc) && (!top || sc > top.sc)) top = { sc, day: d.day, hf, w: d[hf] };
  }
  if (!top) return null;
  const today = new Date().toLocaleDateString("en-CA"), tmrw = new Date(Date.now() + 86400000).toLocaleDateString("en-CA");
  const dn = top.day === today ? "Today" : top.day === tmrw ? "Tomorrow" : new Date(`${top.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
  return { when: `${dn} ${top.hf.toUpperCase()}`, what: weatherTag(top.w)?.[1] || "" };
}

// Weekly snow total (plan item (e), Scott 2026-12-27; our own, since OpenSnow's API is for commercial partners only):
// the 4-model mean of the next 168 hours from now, the lowest to highest model, and the model-mean snow per local day
// for today and the next 6 days (today is the whole calendar day). No added Open-Meteo calls: summarize() data.
export function weekSnow(s) {
  const r = s?.w7?.range;
  if (!r) return null;
  const days = (s.next || []).slice(0, 7).map((x, i) => ({ day: x.day, i, snow: x.range?.mid ?? null }));
  return { total: whole(r.mid), lo: whole(r.lo), hi: whole(r.hi), days };
}
// 7-day outlook (plan item (d)): per local day, model-mean snow, high and low, and the clearer half (AM or PM) with
// its weather tag where the aux forecast covers that day (4 days today; later days show "–").
export function outlook(s, wxd) {
  return (s?.next || []).slice(0, 7).map((x, i) => {
    const w = (wxd || []).find((d) => d.day === x.day);
    let half = null;
    if (w) { const a = weatherScore(w.am), p = weatherScore(w.pm); if (fin(a) || fin(p)) half = !fin(p) || (fin(a) && a >= p) ? "am" : "pm"; }
    const tag = half ? weatherTag(w[half]) : null;
    return { day: x.day, i, snow: x.range?.mid ?? null, range: x.range ?? null, hi: whole(x.hi), lo: whole(x.lo), half, sky: tag ? tag[0] : null, skyText: tag ? tag[1] : null };
  });
}
const dayAbbr = (ymd, i) => (i === 0 ? "Today" : new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }));
function weekRow(s) {
  const w = weekSnow(s);
  if (!w) return "";
  const max = Math.max(1, ...w.days.map((d) => d.snow).filter(fin));
  const label = `Next 7 days ${w.total ?? 0} inches, ${w.lo} to ${w.hi} across models. By day: ${w.days.map((d) => `${dayAbbr(d.day, d.i)} ${half(d.snow) || "0"}`).join(", ")}`;
  return `<div class="st-week"><div class="st-wk-t"><span class="st-wk-k" data-tip="week">This week</span><b class="st-wk-v">${w.total ?? 0}″</b>${w.lo !== w.hi ? `<span class="st-wk-r">${w.lo}–${w.hi}″</span>` : ""}</div>
    <div class="st-wk-bars" role="img" aria-label="${esc(label)}">${w.days.map((d) => `<span class="st-wk-c"><span class="st-wk-b" style="height:${fin(d.snow) && d.snow >= 0.05 ? Math.max(3, Math.round((d.snow / max) * 30)) : 1}px"></span><span class="st-wk-d">${d.i === 0 ? "Tod" : dayAbbr(d.day, d.i).slice(0, 2)}</span></span>`).join("")}</div></div>`;
}
function outlookBlock(s, wxd) {
  const o = outlook(s, wxd);
  if (!o.length) return "";
  return `<div class="st-7d"><p class="st-sec" data-tip="outlook">Next 7 days</p><div class="st-7d-g">${o.map((d) => `<div class="st-7d-c">
    <b class="st-7d-d">${esc(dayAbbr(d.day, d.i))}</b>${d.sky ? `<span title="${esc(d.skyText)}">${icon(d.sky)}<span class="sr">${esc(d.skyText)}</span></span>` : '<span class="st-7d-na" title="Sky forecast covers 4 days">–</span>'}
    <b class="st-7d-s">${half(d.snow) || "0"}″</b><span class="st-7d-t">${d.hi ?? "–"}°</span><span class="st-7d-t lo">${d.lo ?? "–"}°</span><span class="st-7d-h">${d.half ? d.half.toUpperCase() : "–"}</span></div>`).join("")}</div>
    <p class="st-7d-n">Snow is the 4-model mean for each whole day; highs and lows at mid mountain; AM or PM is the clearer half.</p></div>`;
}

// Ratings out of 5 (Scott, 2026-12-27: one Overall on the closed card, all three on the open card). The same scores as
// the Best tab (best.js rankBy()) for the ranked day: snow in inches, weatherScore() and conditions() on 0 to 100.
// Backcountry spots lose points for avalanche danger, as on Best.
const BC = new Set();   // backcountry place ids, filled by mountTotals()
const to5 = (x) => (fin(x) ? Math.max(1, Math.min(5, Math.ceil(x / 20))) : null);
export function ratings(st, elev, day = 0, opts = {}) {
  const s = st?.sum;
  if (!s) return null;
  const amt = (day === 0 ? s.h24?.range?.mid : s.next[day]?.range?.mid) ?? null;
  const w = (st.wxd || []).find((x) => x.day === s.next[day]?.day)?.[opts.half || defaultHalf(day)] || null;
  const ws = weatherScore(w), cond = conditions(s, elev, day), lvl = st.avy?.level;
  const pen = opts.backcountry ? (fin(lvl) && lvl > 0 ? DANGER_PENALTY[lvl] ?? 99 : 4) : 0;
  const snowIn = fin(amt) ? amt + 0.25 * (s.d5.range?.mid || 0) - pen : null;
  const snow = fin(snowIn) ? (snowIn < 0.5 ? 1 : snowIn < 3 ? 2 : snowIn < 6 ? 3 : snowIn < 10 ? 4 : 5) : null;
  const overall = fin(amt) && fin(ws) ? to5((Math.min(amt, 12) / 12) * 100 / 3 + ws / 3 + cond.score / 3 - pen * 4) : null;
  const why = reasons({ amt, d5: s.d5.range?.mid, w, cond, pen, lvl });
  return { day, snow, weather: to5(fin(ws) ? ws - pen * 4 : null), cond: to5(cond.score - pen * 4), condLabel: cond.label, overall, why };
}
// A 2 to 4 word reason for each rating (Scott, 2026-12-27: "can't tell what Overall 2/5 means"), from the same inputs the
// rating uses: the day's snow (amt) and 5-day total, the half-day sky (w, as weatherScore() reads it), conditions() and
// the backcountry avalanche penalty.
const SNOW_WORD = (x) => (!fin(x) ? null : x < 0.5 ? "no snow" : x < 3 ? "light snow" : x < 6 ? "moderate snow" : x < 10 ? "good snow" : "deep snow");
const COND_WORD = { pow: "fresh powder", fresh: "new snow", packed: "packed snow", wet: "wet snow", dense: "dense snow", recent: "settling snow", facet: "sugary snow", cold: "cold snow", wind: "wind-affected", suncrust: "sun crust", soft: "soft snow", wetsurf: "wet snow", crust: "crusty", icy: "icy", rain: "rain" };
export function halfSky(w) {
  if (!w || !fin(w.vis)) return null;
  if (w.vis < 1) return "low visibility";
  const sky = fin(w.cloud) ? (w.cloud >= 70 ? "cloudy" : w.cloud < 30 ? "sunny" : "some sun") : "sky unknown";
  if (fin(w.wind) && w.wind >= 25) return `windy, ${sky}`;
  // Every sky gets a wind word, so the reason keeps 2 to 4 words (2026-12-31: 10 to 24 mph used to leave "cloudy" alone).
  // No wind reading keeps the sky word alone.
  const wind = !fin(w.wind) ? "" : w.wind < 10 ? ", calm" : ", light wind";
  return `${sky}${wind}`;
}
export function reasons({ amt, d5, w, cond, pen, lvl }) {
  // The avalanche level is its own pill on the card (Scott, 2026-12-30: each fact once); reasons name it only when unrated.
  const avy = pen > 0 && !(fin(lvl) && lvl > 0) ? "avy unrated" : null;
  const sn = SNOW_WORD(amt), more = fin(d5) && fin(amt) && d5 - amt >= 6 ? "more coming" : null;
  const sky = halfSky(w) || "sky unknown";
  const join = (...xs) => xs.filter(Boolean).slice(0, 2).join(", ");
  return {
    snow: join(sn || "snow unknown", more || avy),
    weather: join(sky, avy),
    cond: join(COND_WORD[cond?.key] || "conditions unknown", avy),
    overall: join(avy, sn || "snow unknown", sky.split(",")[0]),
  };
}
// Alerts on the closed card (Scott, 2026-12-27), from data already loaded: the forecast and current conditions in the
// spot's file, and the avalanche rating the card already fetches. At most 3, most important first.
// A badge never wraps (Scott, 2026-12-27): an alert longer than this shows its short copy, with the full text as its label.
export const ALERT_MAX = 24;
export function alerts(st) {
  const s = st?.sum, out = [];
  if (!s) return out;
  const p = s.p24?.range?.mid, n = s.h24?.range?.mid, d3 = s.d3?.range?.mid, a = st.avy;
  // Backcountry cards show their avalanche level at every rating; elsewhere only Considerable or higher alerts.
  if (fin(a?.level) && a.level >= (st.bc ? 1 : 3) && !a.offSeason) out.push(["avy", `Avalanche danger ${DANGER[a.level]} (${a.level})`, `Avy ${a.level} · ${DANGER[a.level]}`]);
  // Snow that has already blown around is not called powder (Scott, 2026-12-29: surface model).
  const blown = fin(p) && p >= 6 && s.past && surfaceNow(s.past, st.elev, s.cur)?.[0] === "wind";
  // The pill shows no amount, since the snow line above it already does (Scott, 2026-12-30: each fact once). The full
  // text with the amount stays as its label. "Wind-affected" is left out when the quality pill already says it, and
  // "Powder coming" is left out when the quality pill already says Powder day.
  if (blown) { if (quality(s, st.elev)?.[0] !== "wind") out.push(["windfx", `New snow: ${whole(p)}″ in the last 24 hrs, wind-affected`, "Wind-affected"]); }
  else if (fin(p) && p >= 6) out.push(["pow", `Powder alert: ${whole(p)}″ in the last 24 hrs`, "Fresh powder"]);
  else if (fin(n) && n >= 6 && quality(s, st.elev)?.[0] !== "pow") out.push(["pow", `Powder alert: ${whole(n)}″ in the next 24 hrs`, "Powder coming"]);
  if (fin(d3) && d3 >= 18) out.push(["storm", `Big storm: ${whole(d3)}″ in 3 days`, `Storm: ${whole(d3)}″`]);
  if (fin(n) && n >= 0.5 && quality(s, st.elev)?.[0] === "rain") out.push(["rain", "Rain at mid mountain in the next 24 hrs", "Rain mid-mountain"]);
  if (fin(st.now?.gust) && st.now.gust >= 45) out.push(["wind", `High wind: gusts ${st.now.gust} mph now`, `Gusts ${st.now.gust} mph`]);
  return out.slice(0, 3);
}
// "as of 9:15 AM" from Open-Meteo's current time, which is local to the spot; the weekday is added when it is not today.
export function asOf(time, today) {
  if (!time) return "";
  const [d, hm] = time.split("T"), [h, m] = hm.split(":").map(Number);
  const t = `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  return d === today || !today ? `as of ${t}` : `as of ${new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" })} ${t}`;
}
// The card in two sections (Scott, 2026-12-31). NOW: current weather, the last 24 hrs of snow and the surface and alert
// pills. LATER: before LATER_CUTOFF_HOUR (spot-local) this afternoon and evening, from it on tomorrow, labeled with
// what it covers. Each fact once: opts.day is the day Best's big amount shows, so LATER drops a snow figure it repeats.
// The spot-local hour now, read at render time so a card drawn before noon switches at noon without a refetch.
const localHour = (s, nowMs = Date.now()) => (s && fin(s.off) ? new Date(nowMs + s.off * 1000).getUTCHours() : new Date(nowMs).getHours());
export function laterOf(s, wxd, nowHour = localHour(s)) {
  if (!s) return null;
  if (nowHour < LATER_CUTOFF_HOUR && s.aft) {
    const w = (wxd || []).find((d) => d.day === s.next[0]?.day)?.pm, tag = weatherTag(w);
    return { which: "aft", label: "This afternoon", snow: s.aft.range?.mid ?? null, range: s.aft.range, hi: whole(s.aft.hi), lo: whole(s.aft.lo),
      sky: tag ? tag[0] : null, skyText: tag ? tag[1] : null, half: null };
  }
  const o = outlook(s, wxd)[1];
  return o ? { which: "tmrw", label: "Tomorrow", snow: o.snow, range: o.range, hi: o.hi, lo: o.lo, sky: o.sky, skyText: o.skyText, half: o.half } : null;
}
function cardStack(spot, st, opts = {}) {
  const s = st.sum, n = st.now, today = s.next[0]?.day;
  // Pills, not words (Scott, 2026-12-30): sky icon, temperature and wind pills colored by band (pills.js).
  const now = n ? `<p class="st-cnow">${skyChip(n.sky)}${tempPill(n.temp)}${windPill(n.dir, n.wind, n.gust)}<small class="st-asof" data-tip="asof">${esc(asOf(n.time, today))}</small></p>`
    : n === null ? '<p class="st-cnow muted">Current conditions unavailable</p>' : "";
  const q = quality(s, spot.elev_ft);
  const past = `<p class="st-past"><span><b data-tip="past24">Last 24 hrs</b> ${half(s.p24?.range?.mid) || "0"}″</span></p>`;
  const al = alerts({ ...st, elev: spot.elev_ft, bc: BC.has(spot.id) });
  // One row of its own for the snow quality pill and the alert pills, so they wrap together (Scott, 2026-12-30).
  const qPill = q ? `<span class="st-q q-${q[0]}" data-tip="quality" data-q="${q[1] === "Light dry snow" ? "light" : q[0]}">${q[1]}</span>` : "";
  const alertRow = al.length || qPill ? `<div class="st-alerts">${qPill}${al.map(([k, t, sh]) => `<span class="st-alert al-${k}" data-tip="${k}"${k === "avy" ? ` data-tip-level="${st.avy.level}"` : ""}${t.length > ALERT_MAX ? ` aria-label="${esc(t)}"` : ""}>${esc(t.length > ALERT_MAX ? sh : t)}</span>`).join("")}</div>` : "";
  const L = laterOf(s, st.wxd);
  // Best's big amount already shows tomorrow's snow when its day is 1, so LATER's Tomorrow row leaves it out.
  const dropSnow = L?.which === "tmrw" && opts.day === 1;
  const lat = L ? `<section class="st-sect st-sect-l" aria-label="Later, ${esc(L.label.toLowerCase())}"><p class="st-sh"><b data-tip="later">Later</b><span class="st-sw">${L.label}</span></p>
    <p class="st-ltr">${dropSnow ? "" : `<span class="st-lsn">${half(L.snow) || "0"}″${modelRange(L.range)}</span>`}${tempPill(L.hi, { t2: L.lo }) || `<span>${L.hi ?? "–"}°/${L.lo ?? "–"}°</span>`}${L.sky ? `<span class="pl pl-c pl-sky">${icon(L.sky)}${esc(L.half ? `${L.half.toUpperCase()} ${L.skyText.toLowerCase()}` : L.skyText)}</span>` : ""}</p></section>` : "";
  const nw = `<section class="st-sect st-sect-n" aria-label="Now"><p class="st-sh"><b data-tip="now">Now</b></p>${now}${past}${alertRow}</section>`;
  return `<div class="st-brief st-stack">${nw}${lat}${weekRow(s)}</div>`;
}
const ratingText = (r, k) => (fin(r?.[k]) ? `${r[k]}/5` : "–");
const forDay = (day) => (day === 0 ? "" : ` for ${day === 1 ? "tomorrow" : dayLabel(day)}`);

// Spots: { id, name, sub, lat, lon, elev_ft, snotel? }
function fromPlace(p) {
  const pt = p.points.find((x) => x.role === "Mid") || p.points[0];
  return { id: p.id, name: p.title, sub: `Mid ${ft(pt.elev_ft)} ft`, lat: pt.lat, lon: pt.lon, elev_ft: pt.elev_ft, snotel: p.snotel?.[0] || null,
    avy: p.avalanche?.zone ? { center: p.avalanche.center, zone: p.avalanche.zone } : null };
}
const fromArea = (a) => {
  const mid = Math.round((a.base + a.top) / 2);
  return { id: `osm:${a.name}|${a.st}`, name: a.name, sub: `${a.st} · Mid ${ft(mid)} ft`, lat: a.lat, lon: a.lon, elev_ft: mid };
};
// A town with no elevation from the geocoder gets null (the forecast then uses the API's terrain height), never 0 ft.
const fromTown = (g) => ({ id: `geo:${g.id}`, name: g.name, sub: `${g.admin1 || ""}${fin(g.elevation) ? ` · ${ft(g.elevation * 3.28084)} ft` : ""}`, lat: g.latitude, lon: g.longitude, elev_ft: fin(g.elevation) ? Math.round(g.elevation * 3.28084) : null });

/* ---------- rendering ---------- */
// Why a forecast is missing, in words: the free API's limits are per network, so a 429 says so instead of "unavailable".
const errText = (why) => (/429/.test(why || "") ? "Forecast limit reached for this network today (Open-Meteo's free plan). Try again later." : "Forecast unavailable right now. Try again later.");
const spotHash = (id) => `#ski/spot/${encodeURIComponent(id)}`;
// A spot page link read before app.js rewrites the hash on load.
const START_SPOT = (() => { const m = /^#ski\/spot\/(.+)$/.exec(globalThis.location?.hash || ""); return m ? decodeURIComponent(m[1]) : null; })();
// Low and high model totals under the pill ends; one centered "low–high" label when the ends sit too close.
function ends(r, max, pct) {
  const lo = half(r.lo) || "0", hi = half(r.hi) || "0";
  if ((r.hi - r.lo) / max >= 0.18) return `<span class="st-end" style="left:${pct(r.lo)}">${lo}</span><span class="st-end" style="left:${pct(r.hi)}">${hi}</span>`;
  return `<span class="st-end" style="left:${pct((r.lo + r.hi) / 2)}">${lo === hi ? lo : `${lo}–${hi}`}</span>`;
}
function bar(w, max) {
  const r = w.range;
  if (!r) return `<div class="st-row"><span class="st-k"></span><span class="st-v muted">–</span><span class="st-bar"></span></div>`;
  const pct = (x) => `${Math.min(100, (x / max) * 100).toFixed(1)}%`;
  const title = w.per.map(([n, v]) => `${n} ${fin(v) ? r1(v) + '"' : "–"}`).join(", ");
  return `<span class="st-v">${whole(r.lo) === whole(r.hi) ? whole(r.lo) : `${whole(r.lo)}–${whole(r.hi)}`}″</span>
    <span class="st-bar" role="img" aria-label="Models: ${esc(title)}" title="${esc(title)}"><span class="st-fill" style="left:${pct(r.lo)};width:max(3px, calc(${pct(r.hi)} - ${pct(r.lo)}))"></span><span class="st-mid" style="left:${pct(r.mid)}"><b>${half(r.mid) || "0"}</b></span>
    ${ends(r, max, pct)}</span>`;
}
// OpenSnow-style daily bars: past 3 days muted on the left, then the next 10 days. The solid part is the model
// mean; the lighter extension above it reaches the highest model.
function dailyBars(s) {
  const wd = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2);
  const cols = [...s.days.map((x) => ({ day: x.day, mid: x.snow, hi: x.snow, past: true })),
    ...s.next.map((x) => ({ day: x.day, mid: x.range?.mid ?? null, hi: x.range?.hi ?? null, past: false }))];
  const max = Math.max(1, ...cols.map((c) => c.hi).filter(fin));
  const pct = (x) => `${Math.min(100, (x / max) * 100).toFixed(1)}%`;
  const np = s.days.length, nf = cols.length - np;
  const cap = `<p class="st-bars-cap">New snow per day (in) · Today is the whole calendar day, including hours already past</p><div class="st-bars-lab" style="grid-template-columns:${np}fr ${nf}fr"><span>Past</span><span class="fc">Forecast</span></div>`;
  return `${cap}<div class="st-bars" role="img" aria-label="New snow per day in inches, last ${np} days then next ${nf} days">${cols.map((c, i) => `
    <div class="st-col${c.past ? " past" : ""}${i === s.days.length ? " today" : ""} t${tier(c.mid)}">
      <span class="st-num">${half(c.mid)}</span>
      <span class="st-track">${fin(c.hi) ? `<span class="st-hi" style="height:${pct(c.hi)}"></span>` : ""}${fin(c.mid) ? `<span class="st-mean" style="height:${pct(c.mid)}"></span>` : ""}</span>
      <span class="st-dn">${i === s.days.length ? "Tod" : wd(c.day)}</span>
    </div>`).join("")}</div>`;
}
// Snow quality tag (Lisa, 2026-12-18; temperature added for Scott, 2026-12-29). The next 24 h mean snow typed by
// snowKind() from the temperature at this spot's elevation and the snow level over the hours that snow.
const Q_LABEL = { rain: "Rain at mid mountain", wet: "Heavy wet snow", dense: "Dense new snow", pow: "Powder day", fresh: "Fresh snow" };
export function quality(s, elev) {
  const h = s.h24, past = s.days.reduce((a, d) => a + (d.snow || 0), 0);
  const k = snowKind(h.range?.mid, elev, h.snowT, h.snowSL, s.snowLevel);
  if (k) return [k, k === "fresh" && fin(h.snowT) && h.snowT <= 20 ? "Light dry snow" : Q_LABEL[k]];
  // No new snow due: the surface now from the last 72 h (surfaceNow()); an old cached summary without them keeps the old read.
  return (s.past && surfaceNow(s.past, elev, s.cur)) || (past >= 6 ? ["recent", "Settling recent snow"] : ["old", "No new snow"]);
}
const SAVED = new Map();
// fav: true = saved (filled star removes), false = not saved (outline star saves), null = a default resort (no star).
// The one spot card every list uses: Nearby, Best, Favorites and search (Scott, 2026-12-19). The summary row is the
// same everywhere; extra (Best only) adds the rank, the time-labeled tags and the big amount to that row.
// tests/ski-home.mjs checks that each list renders only these cards.
function card(spot, st, fav, open, extra = null, refresh = null) {
  const star = fav === null ? "" : `<button type="button" class="st-x${fav ? " on" : ""}" data-${fav ? "unfav" : "fav"}="${esc(spot.id)}" aria-pressed="${fav}" aria-label="${fav ? "Remove" : "Save"} ${esc(spot.name)} ${fav ? "from" : "to"} favorites">${fav ? "★" : "☆"}</button>`;
  const ok = st?.state === "ok";
  const q = ok ? quality(st.sum, spot.elev_ft) : null;
  // Closed card, top to bottom (Scott, 2026-12-27): current conditions, the last 24 h of snow, alerts, tomorrow, the week.
  // The stack spans the card's full width under the name and star (Scott, 2026-12-30), so a pill row has room to sit in line.
  const brief = ok ? cardStack(spot, st, extra ? { day: extra.day } : {}) : "";
  const rt = ok ? ratings(st, spot.elev_ft, targetDay(), { backcountry: BC.has(spot.id) }) : null;
  // The Overall gets its own line under the sub line, and its reason sits right under it as one unbroken line with no
  // "·", so it fits Best's narrow name column too (Scott, 2026-12-27: no line may start with "·").
  const ovr = fin(rt?.overall) ? `<span class="st-ovl"><span class="st-ovr" data-tip="overall">Overall${forDay(rt.day)} ${rt.overall}/5</span></span>` : "";
  const rank = extra ? `<span class="brk">${extra.rank}</span>` : "";
  const age = st?.at || refresh?.busy || refresh?.msg ? `<p class="st-age">${updSpan(st, "st-upd", spot.id)}${refreshBtn(spot, refresh)}</p>${refreshMsg(refresh, "sp-msg st-rfmsg")}` : "";
  // Best rows (Scott, 2026-12-25): rank, name, snow, star and chevron on the top row; the tags and the Updated line get
  // their own full-width row under it, so neither the name nor a tag is squeezed into a narrow column at 390 px.
  const head = extra
    ? `<summary class="st-head st-head-r">${rank}<div class="st-hmain"><h3 class="st-name">${esc(extra.name || spot.name)}</h3><p class="st-sub">${esc(extra.sub || spot.sub)}${ovr}</p></div>${extra.big}<span class="st-tools">${star}<span class="st-chev" aria-hidden="true"></span></span><div class="st-hrow2">${extra.tags}${brief}${age}</div></summary>`
    : `<summary class="st-head"><div class="st-hmain"><h3 class="st-name">${esc(spot.name)}</h3><p class="st-sub">${esc(spot.sub)}${ovr}</p></div><span class="st-tools">${star}<span class="st-chev" aria-hidden="true"></span></span>${brief || age ? `<div class="st-hfull">${brief}${age}</div>` : ""}</summary>`;
  const more = `<div class="st-open"><a class="st-more-btn" href="${spotHash(spot.id)}" data-spot-page="${esc(spot.id)}">More detail</a></div>`;
  const wrap = (body, foot = more) => `<details class="card st-card" data-id="${esc(spot.id)}"${open ? " open" : ""}>${head}${body}${foot}</details>`;
  if (!st || st.state === "loading") return wrap('<p class="muted">Loading…</p>', "");
  if (st.state === "error") return wrap(`<p class="muted">${esc(errText(st.why))}</p>`);
  return wrap(cardFacts(spot, st));
}
// The simpler card (Scott, 2026-12-25): five facts only. Everything else is on the spot page ("More detail").
function cardFacts(spot, st) {
  const s = st.sum, n = st.now, bw = bestWindow(st.wxd);
  const cell = (k, v, sub = "", tip = "") => `<div class="st-fact"><span class="st-fk"${tip ? ` data-tip="${tip}"` : ""}>${k}</span><b class="st-fv">${v}</b>${sub ? `<span class="st-fs">${sub}</span>` : ""}</div>`;
  const rng = (w) => (w.range && whole(w.range.lo) !== whole(w.range.hi) ? `${whole(w.range.lo)}–${whole(w.range.hi)}″ across models` : "");
  const r = ratings(st, spot.elev_ft, targetDay(), { backcountry: BC.has(spot.id) });
  const rate = r ? `<p class="st-rates"><span class="st-rk">${dayLabel(r.day)}, how it rates (out of 5)</span>${[["Snow", "snow"], ["Weather", "weather"], ["Conditions", "cond"]].map(([t, k]) => `<span class="st-rate" data-tip="${k}"><b>${t}</b> ${ratingText(r, k)}<small class="st-why">${esc(r.why[k])}</small></span>`).join("")}</p>` : "";
  return `${rate}<div class="st-facts">
    ${cell("24h model range", s.h24.range ? `${whole(s.h24.range.lo)}–${whole(s.h24.range.hi)}″` : "–", "across 4 models", "new24")}
    ${cell("Snow next 3 days", `${whole(s.d3.range?.mid) ?? "–"}″`, rng(s.d3), "snow3")}
    ${cell("Best window", bw ? esc(bw.when) : "–", bw ? esc(bw.what) : "next 3 days", "window")}
  </div>${outlookBlock(s, st.wxd)}`;
}
// The deep blocks that used to sit on the card, now on the spot page: daily bars, model totals, snow level and depth,
// and the last 3 days with snow and freezing levels.
function deepBlocks(spot, st) {
  const s = st.sum, max = Math.max(12, s.d10.range?.hi || 0, s.d5.range?.hi || 0);
  const row = (k, w) => `<div class="st-row"><span class="st-k">${k}</span>${bar(w, max)}</div>`;
  const d = st.depth;
  const dep = d === undefined ? "…" : d && fin(d.in) ? `${Math.round(d.in)}″` : "–";
  const depSrc = d === undefined ? "" : d?.failed ? "SNOTEL unavailable right now" : d?.name ? `SNOTEL ${esc(d.name)}${fin(d.mi) ? `, ${d.mi.toFixed(0)} mi` : ""}` : "No SNOTEL within 25 mi";
  const wd = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
  const past = s.days.map((x) => `<div class="st-day"><b>${wd(x.day)}</b><span class="st-sn">${half(x.snow) || "0"}″</span>
    <span>SL ${fin(x.frzLo) ? ft(x.frzLo - SNOW_LEVEL_DROP_FT) : "–"}</span><span>FL ${ft(x.frzLo)}–${ft(x.frzHi)}</span>
    <span>${fin(x.hi) ? Math.round(x.hi) : "–"}° / ${fin(x.lo) ? Math.round(x.lo) : "–"}°</span></div>`).join("");
  return {
    snow: `<div class="sp-snow">${dailyBars(s)}
    <p class="st-bars-cap">Snow totals (in) · range across 4 models, tick = average</p>
    <div class="st-rows">${row("Next 24h", s.h24)}${row("3 day", s.d3)}${row("5 day", s.d5)}${row("10 day", s.d10)}</div>
    <p class="st-meta"><span>Snow level ~${ft(s.snowLevel)} ft</span><span>Freezing level now ~${ft(s.frzNow)} ft</span><span>Depth ${dep} <small>${depSrc}</small></span></p></div>`,
    past: `<div class="st-past" aria-label="Last 3 days"><p class="st-past-h" data-tip="last3">Last 3 days</p><div class="st-days">${past}</div></div>`,
  };
}
// Elevation bands (Scott, 2026-12-25): NWAC's Lower, Middle and Upper bands for the zone (or Base, Mid and Top outside
// NWAC), each with its forecast and, in NWAC zones, that band's danger rating.
function bandsBlock(spot, st) {
  const cfg = BANDS.get(spot.id);
  if (!cfg) return "";
  const rows = st.bands === undefined ? undefined : st.bands?.none ? null : bandRows(st.bands, st.aux);
  const nwac = cfg[0].source === "nwac";
  const head = `<p class="st-sec"><span data-tip="bands">By elevation</span> <small>${nwac ? `NWAC's bands for ${esc(st.avy?.zone || "this zone")}` : "this area's base, mid and top"}</small></p>`;
  if (rows === undefined) return `<div class="sp-bands">${head}<p class="muted">Loading…</p></div>`;
  if (st.bands?.none) return `<div class="sp-bands">${head}<p class="muted">Elevation bands arrive with the next hourly update. Tap Refresh to fetch them now.</p></div>`;
  if (!rows) return `<div class="sp-bands">${head}<p class="muted">Elevation bands unavailable right now.</p></div>`;
  const dg = st.avy?.bands ? { upper: st.avy.bands.above, middle: st.avy.bands.near, lower: st.avy.bands.below } : {};
  const deg = (x) => (fin(x) ? `${Math.round(x)}°` : "–");
  const cards = [...rows].reverse().map((b) => {
    const lvl = dg[b.key];
    const range = b.lo != null ? `${ft(b.lo)}–${ft(b.hi)} ft` : `${ft(b.ft)} ft`;
    const note = b.reach === "above" ? "Above this area's top" : b.reach === "below" ? "Below this area's base" : "";
    const danger = nwac ? `<span class="sp-bd d${fin(lvl) && lvl > 0 ? lvl : 0}" data-tip="avy" data-tip-level="${fin(lvl) && lvl > 0 ? lvl : 0}">${fin(lvl) && lvl > 0 ? `${lvl} ${DANGER[lvl]}` : "No rating"}</span>` : "";
    const body = b.ok ? `<div class="sp-bvals">
        <span><small>Snow 24h</small><b>${half(b.s24) || "0"}″</b></span><span><small>3 day</small><b>${whole(b.s72) ?? "–"}″</b></span>
        <span><small>Temp now</small><b>${deg(b.tNow)}</b><small>${deg(b.tLo)} to ${deg(b.tHi)}</small></span>
        <span><small data-tip="freeair">Free-air wind</small><b>${fin(b.faW) ? Math.round(b.faW) : "–"} mph</b><small>max ${fin(b.faWmax) ? Math.round(b.faWmax) : "–"} next 24h</small></span></div>`
      : '<p class="muted">No forecast for this band right now.</p>';
    return `<div class="sp-band-c${b.reach !== "in" ? " out" : ""}" data-band="${b.key}"><div class="sp-bh"><b>${b.name}</b><span>${range}</span>${danger}</div>${note ? `<p class="sp-bnote">${note}</p>` : ""}${body}</div>`;
  }).join("");
  return `<div class="sp-bands">${head}${cards}
    <p class="st-src">Each band's forecast is taken at its middle elevation${nwac ? "" : " (the area's base, mid and top)"}: ECMWF, GFS, ICON and GEM through Open-Meteo. Snowfall barely changes between bands, because Open-Meteo doesn't adjust it for elevation; temperature does. Snow level ~${ft(st.sum.snowLevel)} ft applies to every band. Free-air wind is the model wind at the nearest pressure level (${[...new Set(rows.map((b) => `${b.hpa} hPa`))].join(", ")}), away from the terrain.${nwac ? " Danger ratings from NWAC." : ""} ${updSpan({ at: st.bands.at, src: st.bands.src }, "st-upd")}</p></div>`;
}

/* ---------- controller ---------- */
const SUMMARY_MAX_AGE_MS = 6 * 3600000;
const tclock = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
function summaryBlock(spot, st, saved) {
  const fresh = saved && Date.now() - Date.parse(saved.at) < SUMMARY_MAX_AGE_MS;
  const text = fresh ? saved.text : plainSummary({ sum: st.sum, avy: st.avy });
  if (!text) return "";
  const note = fresh ? `Updated ${tclock(saved.at)}${saved.cam ? " · includes a cam read" : " · forecast data only, no cam read"}` : "Forecast-only takeaway, built on this page";
  return `<div class="st-sum"><p>${esc(text)}</p><p class="st-sum-n">${esc(note)}</p></div>`;
}
// One NWS period as icons and pills, with the NWS text one tap away (Scott, 2026-12-30).
function nwsRow(p) {
  if (!("sky" in p)) return `<p class="st-nws"><b>${esc(p.name)}:</b> ${esc(p.text)}</p>`;
  const snow = p.snow === "under" ? snowPill(null, null, true) : p.snow ? snowPill(p.snow[0], p.snow[1]) : "";
  return `<div class="st-nwsp"><div class="st-nwsr"><b class="st-nwsn">${esc(p.name)}</b>${skyChip(p.sky)}${tempPill(p.temp, { pre: p.hl })}${p.wind ? windPill(p.dir, p.wind, p.gust) : ""}${snow}</div>`
    + `<details class="st-nwsd"><summary>NWS forecast text</summary><p class="st-nws">${esc(p.detail || p.text)}</p></details></div>`;
}
function nowBlock(st) {
  const n = st.now;
  if (n === undefined) return '<div class="st-now"><p class="muted">Current conditions loading…</p></div>';
  const line = n ? `<div class="st-now-l">${skyChip(n.sky || "")}${tempPill(n.temp, { tip: "temp" })}${windPill(n.dir, n.wind, n.gust, { tip: "windc" })}${visChip(n.visMi)}${cloudChip(n.cloud)}</div>` : '<p class="muted">Current conditions unavailable.</p>';
  const nws = st.nws === undefined ? '<p class="muted">NWS forecast loading…</p>'
    : st.nws?.length ? st.nws.map(nwsRow).join("") : '<p class="muted">No NWS forecast text here.</p>';
  return `<div class="st-now"><p class="st-sec">Current conditions</p>${line}${nws}<p class="st-src">Now: Open-Meteo at mid elevation. Today/tonight: National Weather Service.</p></div>`;
}
function avyBlock(st) {
  const a = st.avy;
  if (a === undefined) return '<div class="st-avy"><p class="muted">Avalanche forecast loading…</p></div>';
  if (!a || a.none) return '<div class="st-avy"><p class="st-sec">Avalanche</p><p class="muted">No avalanche center forecast covers this spot.</p></div>';
  const band = (k, lvl) => `<div class="st-band d${fin(lvl) && lvl > 0 ? lvl : 0}"><span>${k}</span><b data-tip="avy" data-tip-level="${fin(lvl) && lvl > 0 ? lvl : 0}">${fin(lvl) && lvl > 0 ? `${lvl} ${DANGER[lvl]}` : "No rating"}</b></div>`;
  const bands = a.bands ? `${band("Above treeline", a.bands.above)}${band("Near treeline", a.bands.near)}${band("Below treeline", a.bands.below)}`
    : fin(a.level) && a.level > 0 ? band("Overall (center's map rating)", a.level)
    : `<p class="muted">${a.offSeason ? "Off season" : "No danger rating published"}.</p>`;
  const probs = a.problems.length ? `<p class="st-probs">Problems: ${a.problems.map((p) => `${esc(p.name)}${p.likelihood ? ` (${esc(p.likelihood)})` : ""}`).join(", ")}</p>` : "";
  return `<div class="st-avy"><p class="st-sec">Avalanche · ${esc(a.zone)}</p>${a.issuedLabel ? `<p class="st-src st-avy-date">${esc(a.issuedLabel)}</p>` : ""}${bands}${probs}${a.link ? `<a class="st-link" href="${esc(a.link)}" target="_blank" rel="noopener">Full forecast at ${esc(a.center)}</a>` : ""}</div>`;
}
function camBlock(spot) {
  const c = CAMS[spot.id];
  if (!c) return "";
  const links = [...c.stills.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>`), `<a href="${esc(c.page)}" target="_blank" rel="noopener">Resort cams</a>`];
  // Thumbnails load with the page, so the service worker keeps the last still for offline use (sw.js).
  const thumbs = c.stills.length ? `<div class="st-thumbs">${c.stills.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener"><img src="${esc(s.url)}" alt="${esc(s.name)}" loading="eager" decoding="async"></a>`).join("")}</div>` : "";
  return `<p class="st-cams"><span class="st-sec">Cams</span>${links.join("")}</p>${thumbs}`;
}

/* ---------- spot page (Scott, 2026-12-19) ----------
   Layout, top to bottom: name, place and star; the takeaway; current conditions; next 72 hours as four stacked
   charts on one time axis (snow per hour with the model range, temperature, freezing level against the spot's
   elevation, wind and gusts); 10-day snow per model; the last 3 days; avalanche; cams. */
export function windUrl(s) {
  return `${OM}?latitude=${s.lat.toFixed(4)}&longitude=${s.lon.toFixed(4)}${fin(s.elev_ft) ? `&elevation=${Math.round(s.elev_ft / 3.28084)}` : ""}`
    + "&hourly=wind_speed_10m,wind_gusts_10m&wind_speed_unit=mph&timezone=auto&forecast_days=4";
}
const HOURS = 72;
// One small SVG chart. rows: values per hour (null for gaps). kind "bar" or "line"; band: [lo[], hi[]] drawn light.
// ax (Scott, 2026-12-29): { hours: [{i, label}] at 6a/12p/6p, days: [{i, label}] at each midnight, now: the hour
// fraction past the first column }. Day dividers are solid with the weekday on top, hour labels sit along the bottom
// and a dashed accent line marks now.
export function chart({ title, unit, ax, vals, band, kind = "line", ref, refLabel, min = null, color = "var(--accent)" }) {
  const W = 340, H = 112, padL = 34, padR = 6, padT = 18, padB = 18, n = vals.length;
  const all = [...vals, ...(band ? [...band[0], ...band[1]] : []), ...(fin(ref) ? [ref] : [])].filter(fin);
  if (!all.length) return `<div class="sp-chart"><p class="sp-ct">${title}</p><p class="muted">No data.</p></div>`;
  let lo = min ?? Math.min(...all), hi = Math.max(...all);
  if (hi - lo < 1e-6) hi = lo + 1;
  const x = (i) => padL + (i + 0.5) * (W - padL - padR) / n, y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const path = (arr) => arr.map((v, i) => (fin(v) ? `${i && fin(arr[i - 1]) ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}` : "")).join("");
  const bw = Math.max(1, (W - padL - padR) / n - 1);
  const body = kind === "bar"
    ? `${band ? band[1].map((v, i) => (fin(v) && v > 0 ? `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(lo) - y(v)).toFixed(1)}" class="sp-band"/>` : "")).join("") : ""}
       ${vals.map((v, i) => (fin(v) && v > 0 ? `<rect x="${(x(i) - bw / 2).toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(lo) - y(v)).toFixed(1)}" fill="${color}"/>` : "")).join("")}`
    : `${band ? `<path d="${band[1].map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(fin(v) ? v : lo).toFixed(1)}`).join("")}${band[0].map((v, i) => [i, v]).reverse().map(([i, v]) => `L${x(i).toFixed(1)},${y(fin(v) ? v : lo).toFixed(1)}`).join("")}Z" class="sp-band"/>` : ""}
       <path d="${path(vals)}" fill="none" stroke="${color}" stroke-width="2"/>`;
  const refLine = fin(ref) && ref >= lo && ref <= hi ? `<line x1="${padL}" x2="${W - padR}" y1="${y(ref).toFixed(1)}" y2="${y(ref).toFixed(1)}" class="sp-ref"/><text x="${W - padR}" y="${(y(ref) - 3).toFixed(1)}" text-anchor="end" class="sp-tx">${refLabel}</text>` : "";
  const yT = padT - 5, yB = H - padB, nowX = x(ax?.now ?? 0), NOW_W = 26;
  const hours = (ax?.hours || []).filter((d) => x(d.i) + 9 <= W).map((d) => `<line x1="${x(d.i).toFixed(1)}" x2="${x(d.i).toFixed(1)}" y1="${padT}" y2="${yB + 3}" class="sp-hr"/><text x="${x(d.i).toFixed(1)}" y="${H - 3}" text-anchor="middle" class="sp-tx sp-hl">${d.label}</text>`).join("");
  const dayl = (ax?.days || []).map((d) => `<line x1="${x(d.i).toFixed(1)}" x2="${x(d.i).toFixed(1)}" y1="${padT - 14}" y2="${yB}" class="sp-day"/><text x="${Math.max(x(d.i) + 3, nowX + NOW_W).toFixed(1)}" y="${yT}" class="sp-tx sp-dl">${d.label}</text>`).join("");
  const nowl = ax ? `<line x1="${nowX.toFixed(1)}" x2="${nowX.toFixed(1)}" y1="${padT - 14}" y2="${yB}" class="sp-now"/><text x="${(nowX + 3).toFixed(1)}" y="${yT}" class="sp-tx sp-nl">Now</text>` : "";
  const ticks = hours + dayl;
  const fmt = (v) => (Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : Math.abs(v) < 10 && v % 1 ? v.toFixed(1) : Math.round(v));
  return `<div class="sp-chart"><p class="sp-ct">${title} <small>${unit}</small></p><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}">
    <text x="2" y="${padT + 8}" class="sp-tx">${fmt(hi)}</text><text x="2" y="${H - padB}" class="sp-tx">${fmt(lo)}</text>${ticks}${body}${refLine}${nowl}</svg></div>`;
}
function spotPage(spot, st, fav, refresh) {
  const star = `<button type="button" class="st-x${fav ? " on" : ""}" data-${fav ? "unfav" : "fav"}="${esc(spot.id)}" aria-pressed="${fav}" aria-label="${fav ? "Remove" : "Save"} ${esc(spot.name)} ${fav ? "from" : "to"} favorites">${fav ? "★" : "☆"}</button>`;
  const upd = `<p class="sp-upd">${updSpan(st, "sp-age", spot.id)}${refreshBtn(spot, refresh, "sp-rf")}</p>${refreshMsg(refresh)}`;
  // Back to the list (Scott, 2026-12-25): history.back() when the page was opened in the app, else the ski list.
  const back = '<button type="button" class="sp-back" data-spot-back="1" aria-label="Back to the list"><span aria-hidden="true">‹</span> Back</button>';
  const head = `${back}<div class="sp-head"><div><h2 class="st-h">${esc(spot.name)}</h2><p class="st-sub">${esc(spot.sub || "")}</p></div>${star}</div>${upd}`;
  const wind = st?.aux;
  if (!st || st.state === "loading") return `${head}<p class="muted">Loading…</p>`;
  if (st.state === "error") return `${head}<p class="muted">${esc(errText(st.why))}</p>`;
  const d = st.raw, h = d.hourly, off = (d.utc_offset_seconds || 0) * 1000, now = Date.now();
  let i0 = h.time.findIndex((t) => Date.parse(`${t}:00Z`) - off > now - 3600000);
  if (i0 < 0) i0 = 0;
  const idx = [...Array(Math.min(HOURS, h.time.length - i0)).keys()].map((k) => i0 + k);
  const per = (v) => MODELS.map(([m]) => h[`${v}_${m}`] || []);
  const stat = (lists) => idx.map((i) => spread(lists.map((l) => l[i])));
  const snow = stat(per("snowfall")), temp = stat(per("temperature_2m")), frz = stat(per("freezing_level_height"));
  // Time axis (Scott, 2026-12-29): local hour labels at 6a, 12p and 6p, a divider at each midnight, a now marker.
  const ax = { hours: [], days: [], now: Math.min(1, Math.max(0, (now - (Date.parse(`${h.time[i0]}:00Z`) - off)) / 3600000)) };
  idx.forEach((i, k) => {
    const t = h.time[i], hr = +t.slice(11, 13);
    if (hr === 0 && k > 0) ax.days.push({ i: k, label: new Date(`${t.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }) });
    else if (hr && hr % 6 === 0) ax.hours.push({ i: k, label: hr === 12 ? "12p" : hr < 12 ? `${hr}a` : `${hr - 12}p` });
  });
  const mid = (a) => a.map((r) => r?.mid ?? null), lo = (a) => a.map((r) => r?.lo ?? null), hi = (a) => a.map((r) => r?.hi ?? null);
  let windBlock = '<div class="sp-chart"><p class="sp-ct">Wind</p><p class="muted">Loading…</p></div>';
  if (!wind?.hourly) windBlock = '<div class="sp-chart"><p class="sp-ct">Wind</p><p class="muted">Wind forecast unavailable right now.</p></div>';
  else {
    const wh = wind.hourly, j0 = Math.max(0, wh.time.indexOf(h.time[i0]));
    const take = (a) => idx.map((_, k) => a?.[j0 + k] ?? null);
    windBlock = chart({ title: "Wind", unit: "mph · line is speed, light area reaches the gusts", ax, vals: take(wh.wind_speed_10m), band: [take(wh.wind_speed_10m), take(wh.wind_gusts_10m)], min: 0 });
  }
  const s = st.sum;
  const models = `<div class="sp-models"><p class="st-sec">Snow by model, next 10 days <small>in</small></p><table><thead><tr><th></th>${MODELS.map(([, n]) => `<th>${n}</th>`).join("")}</tr></thead><tbody>
    ${s.next.map((x) => `<tr><th>${new Date(`${x.day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" })}</th>${(x.per || []).map((v) => `<td>${fin(v) ? half(v) || "0" : "–"}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const deep = deepBlocks(spot, st);
  return `${head}
    ${summaryBlock(spot, st, SAVED.get(spot.id))}
    ${nowBlock(st)}
    ${bandsBlock(spot, st)}
    ${deep.snow}
    <div class="sp-charts"><p class="st-sec">Next 72 hours <small>model average; light shading is the lowest to highest model</small></p>
      ${chart({ title: "Snow per hour", unit: "in", ax, vals: mid(snow), band: [lo(snow), hi(snow)], kind: "bar", min: 0 })}
      ${chart({ title: "Temperature", unit: "°F", ax, vals: mid(temp), band: [lo(temp), hi(temp)], ref: 32, refLabel: "32°" })}
      ${chart({ title: "Freezing level", unit: "ft · dashed line is this spot", ax, vals: mid(frz), band: [lo(frz), hi(frz)], ref: spot.elev_ft, refLabel: fin(spot.elev_ft) ? `${ft(spot.elev_ft)} ft` : "" })}
      ${windBlock}</div>
    ${models}
    ${deep.past}
    ${avyBlock(st)}
    ${camBlock(spot)}
    <p class="st-src">Snow, temperature and freezing level: ECMWF, GFS, ICON and GEM through Open-Meteo at ${fin(spot.elev_ft) ? `${ft(spot.elev_ft)} ft` : "the terrain height"}. Wind: Open-Meteo's best model.</p>`;
}

const CHIP_KEY = "mw3:snow-chip";
const DAY_KEY = "mw3:snow-day";
const RANGE_KEY = "mw3:snow-range";   // Shared Nearby/Best distance filter in driving miles: 50, 100, 150 (default), 200 or "any"
const RANGES = ["50", "100", "150", "200", "any"];
const rangeMi = (r) => (r === "any" ? Infinity : +r);
const inRange = (pos, s, r) => !!pos && miles(pos, s) * ROAD_FACTOR <= rangeMi(r);
// One distance filter shared by Nearby and Best: changing it on either changes both.
const rangeSeg = (range) => `<div class="bwhen brange" role="group" aria-label="Distance"><div class="seg bseg" role="tablist">${RANGES.map((r) => `<button type="button" role="tab" aria-selected="${r === range}" class="${r === range ? "on" : ""}" data-range="${r}">${r === "any" ? "Anywhere" : `${r} mi`}</button>`).join("")}</div></div>`;
// The dropped All tab: an old #all or #ski/all link opens Best instead (read before app.js rewrites the hash).
const FROM_ALL = /^#(ski\/)?all(\/|$)/.test(globalThis.location?.hash || "");
// Helper text under the chips. Keep in step with rankBy(), weatherScore() and conditions() in best.js.
const CHIP_WHY = {
  snow: "Most new snow, averaged across 4 models, plus a small boost for the 5-day total.",
  weather: "Best visibility, clear sky and light wind in the AM or PM window, weighted 50/30/20.",
  cond: "Best estimated snow quality, guessed from new snow, snow level and recent thaws.",
  overall: "Snow, weather and conditions scores blended, a third each.",
};
// Best places (Scott, 2026-12-18): only once a place is set (no Seattle default); chips re-rank the same candidates.
function bestBlock(b, chip, day, half, range, renderCard) {
  if (!b.pos) return "";
  const when = dayLabel(day).toLowerCase();
  const chips = `<div class="bchips" role="tablist" aria-label="Rank by">${CHIPS.map(([k, label, ic]) => `<button type="button" role="tab" class="bchip${k === chip ? " on" : ""}" aria-selected="${k === chip}" data-chip="${k}">${icon(ic)}${label}</button>`).join("")}</div>`;
  const seg = (attr, opts, cur) => `<div class="seg bseg" role="tablist">${opts.map(([k, l]) => `<button type="button" role="tab" aria-selected="${k === cur}" class="${k === cur ? "on" : ""}" ${attr}="${k}">${l}</button>`).join("")}</div>`;
  const when2 = `<div class="bwhen">${seg("data-day", [[0, "Today"], [1, "Tomorrow"]], day)}${chip === "weather" || chip === "overall" ? seg("data-half", [["am", "AM"], ["pm", "PM"]], half) : ""}</div>${rangeSeg(range)}`;
  const head = `<div class="bpage-h"><h2 class="st-h">Best places ${when}</h2></div>${when2}${chips}<p class="bwhy">${CHIP_WHY[chip]}</p><p class="st-sub">${range === "any" ? `Every ski area and backcountry zone we track, any distance from ${esc(b.where || "your location")}.` : `Within about ${range} driving miles of ${esc(b.where || "your location")}.`} Backcountry spots lose points for avalanche danger.</p>`;
  if (!b.list) return `${head}<p class="muted">Ranking loading…</p>`;
  if (!b.list.length) return `${head}<p class="muted">${range === "any" ? "Nothing has forecast data yet." : `Nothing tracked within ${range} driving miles. Try a wider distance.`}</p>`;
  return `${head}<ol class="bl">${b.list.map((c, i) => `<li>${renderCard(c, rowParts(c, day, i, half))}</li>`).join("")}</ol>
    <p class="blegend">Dashed tags are forecasts for the time shown; "est." marks a model estimate of snow quality. No observed reports are wired in yet.</p>`;
}

export function mountTotals(root, places) {
  initTips(root);   // tap-to-explain tips on badges and ratings (tips.js)
  const bcSpots = places.filter((p) => p.mode === "backcountry").map(fromPlace);
  for (const p of places) if (p.mode === "backcountry") BC.add(p.id);
  for (const p of places) if (p.mode === "resort" || p.mode === "backcountry") { const b = placeBands(p); if (b) BANDS.set(p.id, b.map((x) => ({ ...x, reach: reach(p, x) }))); }
  const best = { pos: null, msg: "", bc: null, layer: null, list: null };
  json(`summaries.json?t=${Math.floor(Date.now() / 600000)}`).then((d) => { for (const [k, v] of Object.entries(d?.spots || {})) SAVED.set(k, { ...v, at: d.at }); draw(); }).catch(() => {});
  const state = new Map();   // id -> { state, sum, depth }
  const known = places.filter((p) => p.mode === "resort").map(fromPlace);
  const placePoints = [];
  for (const p of places) for (const pt of p.points || []) {
    if (!fin(pt.lat) || !fin(pt.lon) || placePoints.some((x) => x.name === pt.name && x.place === p.title)) continue;
    placePoints.push({ id: `pt:${p.id}:${pt.name}`, name: pt.name, place: p.title, sub: `${p.title} · ${ft(pt.elev_ft)} ft`, lat: pt.lat, lon: pt.lon, elev_ft: pt.elev_ft,
      snotel: p.snotel?.[0] || null, avy: p.avalanche?.zone ? { center: p.avalanche.center, zone: p.avalanche.zone } : null,
      hay: `${pt.name} ${p.title} ${p.subtitle || ""}`.toLowerCase() });
  }   // resorts with SNOTEL, avalanche zone and cams
  let near = [], pool = [], nearAll = false, nearOpen = new Set(), geoState = "idle";   // near: shown "Nearby"; pool: ranking candidates around the ranking origin
  let last = LS.get(LAST_KEY);
  let home = LS.get(HOME_KEY), homeMsg = "", homeChoices = [], editHome = false;
  const placeName = (g) => `${g.name}${g.admin1 ? `, ${g.admin1}` : ""}`;
  function setHome(g) {
    home = { name: placeName(g), lat: g.latitude ?? g.lat, lon: g.longitude ?? g.lon };
    LS.set(HOME_KEY, home); homeMsg = ""; homeChoices = []; editHome = false;
    useHome();
  }
  function useHome() {
    if (!home || geoState === "ok") return;
    best.pos = { lat: home.lat, lon: home.lon }; best.where = home.name; placeAround();
  }
  // Zip code or town, US only, through the same Open-Meteo geocoding as search. Several matches: the viewer picks one.
  async function findHome(text) {
    const t = text.trim();
    if (t.length < 2) { homeMsg = "Enter a zip code or a town."; draw(); return; }
    homeMsg = "Looking up…"; homeChoices = []; draw();
    const g = await json(`${GEO}?name=${encodeURIComponent(t)}&count=5&countryCode=US&language=en`).catch(() => null);
    const r = g?.results || [];
    if (!g) { homeMsg = "Couldn't look that up right now. Try again."; draw(); return; }
    if (!r.length) { homeMsg = `No US zip code or town matches "${t}".`; draw(); return; }
    if (r.length === 1 || /^\d{5}$/.test(t)) { setHome(r[0]); return; }
    homeMsg = "Which one?"; homeChoices = r; draw();
  }
  // Nearest ski areas to a point; an OpenSkiMap area within 3 mi of a known resort uses that resort's richer record.
  async function nearest(from, n) {
    // Skip tiny hills and areas marked private or closed (OpenSkiMap keeps them).
    const ok = (a) => a.top - a.base >= 500 && !/private|closed|former/i.test(a.name);
    const areas = (await loadAreas()).filter(ok).map((a) => ({ a, d: miles(from, a) })).sort((x, y) => x.d - y.d);
    const out = [];
    for (const { a } of areas) {
      const k = known.map((r) => ({ r, d: miles(r, a) })).filter((x) => x.d < 3).sort((x, y) => x.d - y.d)[0]?.r;
      const spot = k || fromArea(a);
      if (!out.some((o) => o.id === spot.id)) out.push(spot);
      if (out.length >= n) break;
    }
    return out;
  }
  async function placeAround() {
    if (!best.pos) { pool = []; near = []; draw(); return; }   // never rank around a default city
    pool = await nearest(best.pos, 10);
    near = pool; nearAll = false;
    if (!userSec && !favs.length) sec = "near";
    loadWx();
    draw();
  }
  // Daytime visibility, cloud and wind for the ranking candidates (one batched call per place change).
  const wx = new Map();
  function loadWx() {
    // The ranking's daytime weather comes with each spot's file (wx is filled in seed()); this only makes sure the
    // candidates in range are loading.
    if (!best.pos) return;
    load([...pool, ...bcSpots, ...known.filter((k) => inRange(best.pos, k, range))].filter((sp) => miles(best.pos, sp) * ROAD_FACTOR <= rangeMi(range)));
  }
  function locate(auto) {
    const geo = globalThis.navigator?.geolocation;
    if (!geo) { geoState = "denied"; best.msg = auto ? "" : "This browser can't share a location."; draw(); return; }
    geoState = "asking"; best.msg = auto ? "" : "Getting your location…"; draw();
    geo.getCurrentPosition((p) => { best.pos = { lat: p.coords.latitude, lon: p.coords.longitude }; best.where = "your location"; geoState = "ok"; best.msg = ""; placeAround(); },
      () => { geoState = "denied"; best.msg = auto ? "" : "Couldn't get your location."; draw(); }, { timeout: 10000, maximumAge: 600000 });
  }
  let favs = LS.get(FAV_KEY) || [];
  const isFav = (s) => favs.some((f) => f.id === s.id);   // the one favorite check every card and list uses
  let chip = LS.get(CHIP_KEY) || "snow";
  // Day and AM/PM: the saved pick holds for the rest of the date it was made, then the time rule takes over again.
  const today = () => new Date().toLocaleDateString("en-CA");
  const savedDay = LS.get(DAY_KEY);
  let day = savedDay?.on === today() ? savedDay.day : targetDay();
  let half = savedDay?.on === today() && savedDay.half ? savedDay.half : defaultHalf(day);
  let page = null;   // the open spot page: a spot object, or null
  // A saved 180 (the old default, before steps of 50) becomes 150; anything unknown falls back to the default.
  let range = LS.get(RANGE_KEY) === "180" ? "150" : RANGES.includes(LS.get(RANGE_KEY)) ? LS.get(RANGE_KEY) : String(MAX_DRIVE_MI);
  if (LS.get(RANGE_KEY) === "180") LS.set(RANGE_KEY, range);
  // Section nav (Scott, 2026-12-18): one section at a time instead of a long scroll. The All tab and the older Ski
  // landing (TLDR, Where to go, All places list) were dropped on 2026-12-19; Best's "Anywhere" covers far resorts.
  let sec = FROM_ALL ? "best" : favs.length ? "favs" : null, userSec = FROM_ALL;
  let viewing = [];   // spots opened from search or the ranking this visit; not saved
  const shut = new Set(LS.get(SHUT_KEY) || []);   // collapsed card ids, kept in this browser
  let q = "", results = [], seq = 0;

  // One bar pinned under the header on every tab and the spot page (Scott, 2026-12-25): Find, then the section nav.
  // It renders first in #totals, so nothing a tab hides above it can move it (Best used to jump up 129 px).
  root.innerHTML = `<div class="st-pin" id="st-pin"><div class="st-search"><label for="st-q" class="st-find">Find</label><input type="search" id="st-q" placeholder="Find a ski area or town" autocomplete="off">
    <ul id="st-res" class="st-res" role="listbox" hidden></ul></div><nav class="st-nav" id="st-nav" aria-label="Ski sections"></nav></div>
${SPRITE}<div id="st-cta"></div>
    <div id="st-view"></div>
    <section class="card st-bestcard" id="st-bestw" aria-label="Best places to ski"></section>
    <div id="st-favs"></div><div id="st-cards"></div>
    <section id="st-spot" class="st-spot" aria-label="Spot details" hidden></section>
    <p class="st-foot">Snow from ECMWF, GFS, ICON and GEM (Open-Meteo) at each spot's mid elevation. Daily bars: muted is the last 3 days; solid is the model mean and the light part reaches the highest model. Total bars show the low to high model; the tick is the mean. Snow level is estimated as the freezing level minus 1,000 ft (SL). FL is the freezing level range. Ski areas from OpenSkiMap. Avalanche danger from avalanche.org (NWAC in Washington). Each spot page's summary is written from the forecast numbers every hour, with no AI and no cam read.</p>`;
  const $ = (s) => root.querySelector(s);

  // Forecasts: the tracked places share one batched call; a searched spot (a town, an OpenSkiMap area, a place point)
  // gets its own call, so one bad or failed request never blanks the other cards. The raw response is kept for the
  // spot page's hourly charts.
  const tracked = (s) => !/^(geo|osm|pt):/.test(s.id);
  function load(spots) {
    for (const s of spots) if (!state.has(s.id)) loadOne(s);
  }
  function seed(s, d) {
    const later = (key, p) => p.catch(() => null).then((v) => { const cur = state.get(s.id); if (cur?.state === "ok") { cur[key] = v; draw(); } });
    let sum;
    const fc = reratio(d.fc);   // the cards and the spot page's charts share one re-ratioed copy
    try { sum = summarize(fc, Date.now(), d.aux); } catch (e) { state.set(s.id, { state: "error", why: String(e) }); return; }
    const prev = state.get(s.id);
    state.set(s.id, { state: "ok", sum, raw: fc, aux: d.aux, at: d.at, src: d.src, now: d.aux?.current ? nowFacts(d.aux.current) : null,
      wxd: wxDays(d.aux)?.filter((x) => !sum.next[0] || x.day >= sum.next[0].day) ?? null, depth: prev?.depth, nws: prev?.nws, avy: prev?.avy, bands: prev?.bands });
    wx.set(s.id, state.get(s.id).wxd);
    if (prev?.state !== "ok") { later("depth", depth(s)); later("nws", nwsText(s, json)); later("avy", avalanche(s, json)); }
  }
  // Band forecasts load only when the spot page opens (they show nowhere else).
  function loadBands(s, force = false) {
    const cur = state.get(s.id);
    if (!BANDS.has(s.id) || cur?.state !== "ok" || (!force && cur.bands !== undefined) || cur.bandsLoading) return Promise.resolve();
    cur.bandsLoading = true;
    const keep = cur.bands;   // a failed Refresh keeps the bands already shown
    return bandData(s, { force }).catch(() => (force && keep && !keep.none ? keep : null)).then((b) => { const c = state.get(s.id); if (c) { c.bands = b; c.bandsLoading = false; } draw(); });
  }
  function loadOne(s) {
    state.set(s.id, { state: "loading" });
    return spotData(s).then((d) => seed(s, d)).catch((e) => state.set(s.id, { state: "error", why: String(e?.message || e) })).finally(draw);
  }
  // Refresh (card or spot page): Open-Meteo for this one spot, skipping every cache, then kept in localStorage. A failure
  // keeps what is shown and says why. A second tap within REFRESH_COOLDOWN_MS of a good refresh makes no call.
  const refreshing = new Map();   // id -> { busy, msg, okAt }
  function refreshSpot(s) {
    const prev = refreshing.get(s.id);
    if (prev?.busy) return;
    if (prev?.okAt && Date.now() - prev.okAt < REFRESH_COOLDOWN_MS) {
      const left = Math.ceil((REFRESH_COOLDOWN_MS - (Date.now() - prev.okAt)) / 1000);
      refreshing.set(s.id, { ...prev, msg: `Just updated. You can refresh again in ${left} s.` }); draw(); return;
    }
    refreshing.set(s.id, { busy: true, okAt: prev?.okAt }); draw();
    const withBands = page?.id === s.id && BANDS.has(s.id);
    spotData(s, { force: true }).then((d) => { seed(s, d); refreshing.set(s.id, { busy: false, msg: "", okAt: Date.now() }); if (withBands) return loadBands(s, true); })
      .catch((e) => refreshing.set(s.id, { busy: false, okAt: prev?.okAt, msg: /429/.test(String(e?.message))
        ? "Open-Meteo is limiting requests from this network right now (HTTP 429, daily or per minute). Showing the last update; try again later."
        : "Couldn't refresh right now: no connection, or Open-Meteo didn't answer. Showing the last update." }))
      .finally(draw);
  }
  function rankNow() {
    if (!best.pos) { best.list = null; return; }
    const from = best.pos;
    const cands = [];
    const add = (s, kind, sum, level) => sum && cands.push({ id: s.id, name: s.name, kind, sum, elev: s.elev_ft, wx: wx.get(s.id), level,
      driveMi: miles(from, s) * ROAD_FACTOR });
    for (const s of [...pool, ...near, ...favs, ...viewing, ...known.filter((k) => inRange(best.pos, k, range))]) { const st = state.get(s.id); if (st?.state === "ok" && !cands.some((c) => c.id === s.id)) add(s, "resort", st.sum); }
    best.bc = bcSpots.map((s) => (state.get(s.id)?.state === "ok" ? state.get(s.id).sum : null));
    if (best.layer) bcSpots.forEach((s, i) => {
      const f = (best.layer.features || []).find((x) => String(x.id) === String(s.avy?.zone));
      add(s, "backcountry", best.bc[i], f?.properties?.danger_level);
    });
    best.list = bcSpots.every((s) => ["ok", "error"].includes(state.get(s.id)?.state)) ? rankBy(chip, cands, day, half, rangeMi(range)) : null;
  }
  function draw() {
    load([...viewing, ...favs, ...near, ...pool, ...(sec === "best" ? known.filter((k) => inRange(best.pos, k, range)) : [])]);
    rankNow();
    const placeSet = !!best.pos;
    if (!sec && placeSet) sec = "near";
    const tabs = [["near", "Nearby", placeSet], ["best", "Best", placeSet], ["favs", `Favorites${favs.length ? ` (${favs.length})` : ""}`, true]].filter((t) => t[2]);
    $("#st-nav").innerHTML = placeSet || favs.length ? `<div class="seg st-seg" role="tablist">${tabs.map(([k, label]) => `<button type="button" role="tab" aria-selected="${k === sec}" class="${k === sec ? "on" : ""}" data-sec="${k}">${label}</button>`).join("")}</div>` : "";
    root.classList.toggle("sec-none", !sec);
    root.classList.toggle("page-best", sec === "best" && placeSet && !page);   // Best places is its own view
    root.classList.toggle("page-spot", !!page);   // the spot page: nav stays, everything else steps aside
    $("#st-bestw").hidden = sec !== "best" || !placeSet;
    $("#st-favs").hidden = sec !== "favs";
    $("#st-cards").hidden = sec !== "near";
    const spotOf = (c) => (c.kind === "backcountry" ? bcSpots : [...pool, ...near, ...known, ...favs, ...viewing]).find((x) => x.id === c.id);
    const bestCard = (c, extra) => {
      const sp = spotOf(c);
      if (sp) load([sp]);
      return card(sp || c, sp ? state.get(sp.id) : null, isFav(c), nearOpen.has(c.id), extra, refreshing.get(c.id));
    };
    $("#st-bestw").innerHTML = bestBlock(best, chip, day, half, range, bestCard);
    drawPage();
    // Viewing shows picked spots unless the open section already shows that card.
    const view = viewing.filter((s) => !(sec === "favs" && isFav(s)) && !(sec === "near" && near.some((d) => d.id === s.id)));
    // Every card's star reads isFav() (2026-12-27): Viewing, Last viewed and Nearby used to pass false, so a saved spot
    // showed an empty star there.
    const c = (s) => card(s, state.get(s.id), isFav(s), !shut.has(s.id), null, refreshing.get(s.id));
    $("#st-view").innerHTML = view.length ? `<p class="st-group">Viewing</p>${view.map((s) => c(s)).join("")}` : "";
    $("#st-favs").innerHTML = favs.length ? `${favs.map((s) => c(s)).join("")}` : '<p class="muted">No favorites yet. Tap the star on a spot to keep it here.</p>';
    const hq = root.querySelector("#st-home-q"), hv = hq?.value || "", hf = hq && document.activeElement === hq;
    // Nearby follows the shared distance filter; Anywhere adds every tracked resort, nearest first.
    const dist = (s) => (best.pos ? miles(best.pos, s) * ROAD_FACTOR : 0);
    const nearAny = range === "any" ? [...near, ...known.filter((k) => !near.some((n) => n.id === k.id))].sort((a, b) => dist(a) - dist(b)) : near.filter((s) => dist(s) <= rangeMi(range));
    // Nearby keeps favorites (friend's report, 2026-12-27: a starred spot vanished from Nearby). Tabs show one list at a
    // time since 2026-12-18, so the old rule against showing a spot in both lists no longer applies.
    const nearOnly = editHome ? [] : nearAny;
    const nearHead = `<div class="st-near-h"><p class="st-place">Nearby, from <b>${esc(best.where || "you")}</b></p>${geoState === "ok" ? "" : '<button type="button" class="st-link-btn" data-home-edit="1">Change</button>'}</div>`;
    // With favorites, those are the default; "Nearby" adds itself only after the viewer shares a location.
    // Nearby: the closest NEAR_N, collapsed to their headers until tapped, with "Show more" for the rest.
    const nearShown = nearAll ? nearOnly : nearOnly.slice(0, NEAR_N), nearRest = nearOnly.length - nearShown.length;
    if (sec === "near") load(nearShown);
    $("#st-cards").innerHTML = (placeSet ? rangeSeg(range) : "") + (placeSet && !nearOnly.length ? `<p class="muted">Nothing tracked within ${range} driving miles. Try a wider distance.</p>` : "") + nearShown.map((s) => card(s, state.get(s.id), isFav(s), nearOpen.has(s.id), null, refreshing.get(s.id))).join("")
      + (nearRest > 0 ? `<button type="button" class="st-link-btn st-more" data-near-more="1">Show ${nearRest} more</button>` : "");
    // The place card sits at the top: a primary call to action until a place is set, then a one-line "Near X · Change".
    $("#st-cta").innerHTML = placeSet && !editHome ? nearHead
      : `<div class="card st-start"><h2 class="st-h">Where are you skiing from?</h2>
        <p class="st-sub">${geoState === "denied" ? "Location is off or unavailable. Search for a ski area or town above, then star it to keep it here." : geoState === "asking" ? "Getting your location…" : "Share your location to see the closest ski areas, or search above. Star a spot to keep it here."}</p>
        ${geoState === "asking" ? "" : `<button type="button" class="st-geo" data-geo="1">Use my location</button>`}
        ${homeForm()}</div>
        ${last && !placeSet ? `<p class="st-group">Last viewed</p>${c(last)}` : ""}`;
    if (!placeSet && last) load([last]);
    const hq2 = root.querySelector("#st-home-q");   // keep what the viewer is typing across re-renders
    if (hq2 && hv) { hq2.value = hv; if (hf) hq2.focus(); }
  }
  function homeForm() {
    return `<form class="st-home" data-home-form="1"><label for="st-home-q" class="st-sub">Or enter a zip code or town</label>
      <div class="st-home-row"><input id="st-home-q" type="text" inputmode="search" autocomplete="postal-code" placeholder="98101 or Leavenworth" value="${esc(home && editHome ? "" : "")}"><button type="submit" class="st-geo">Set</button></div>
      ${homeMsg ? `<p class="st-sub" role="status">${esc(homeMsg)}</p>` : ""}
      ${homeChoices.length ? `<div class="st-home-pick">${homeChoices.map((g, i) => `<button type="button" class="st-chip" data-home-pick="${i}">${esc(placeName(g))}</button>`).join("")}</div>` : ""}</form>`;
  }
  root.addEventListener("submit", (e) => {
    if (!e.target.matches("[data-home-form]")) return;
    e.preventDefault(); findHome(e.target.querySelector("input").value);
  });
  function drawResults() {
    const ul = $("#st-res");
    ul.hidden = !q;
    ul.innerHTML = !results.length ? `<li class="st-none">${q.length < 2 ? "Type 2 or more letters" : "Searching…"}</li>`
      : results.map((r, i) => `<li><button type="button" data-pick="${i}"><b>${esc(r.name)}</b> <span>${esc(r.sub)}</span><em>${r.kind}</em></button></li>`).join("");
  }
  async function search(text) {
    q = text.trim(); const my = ++seq;
    results = []; drawResults();
    if (q.length < 2) return;
    const lq = q.toLowerCase();
    const areas = (await loadAreas()).filter((a) => a.name.toLowerCase().includes(lq))
      .sort((a, b) => a.name.toLowerCase().indexOf(lq) - b.name.toLowerCase().indexOf(lq) || (b.top - b.base) - (a.top - a.base)).slice(0, 8)
      .map((a) => ({ ...fromArea(a), kind: "Ski area" }));
    if (my !== seq) return;
    results = areas; drawResults();
    // Named points from our own places (trailheads, passes, peaks) come next: they carry a checked elevation.
    const pts = placePoints.filter((x) => x.hay.includes(lq))
      .sort((a, b) => (a.name.toLowerCase().startsWith(lq) ? 0 : a.name.toLowerCase().includes(lq) ? 1 : 2) - (b.name.toLowerCase().startsWith(lq) ? 0 : b.name.toLowerCase().includes(lq) ? 1 : 2)).slice(0, 6).map(({ hay, ...x }) => ({ ...x, kind: "Place" }));
    results = [...areas, ...pts]; drawResults();
    const g = await json(`${GEO}?name=${encodeURIComponent(q.replace(/,.*$/, ""))}&count=10&countryCode=US&language=en`).catch(() => ({}));
    if (my !== seq) return;
    results = [...areas, ...pts, ...(g.results || []).filter((x) => fin(x.latitude) && fin(x.longitude)).map((x) => ({ ...fromTown(x), kind: "Town" }))];
    if (!results.length) { $("#st-res").innerHTML = '<li class="st-none">No US ski area or town found</li>'; return; }
    drawResults();
  }
  let timer;
  $("#st-q").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => search(e.target.value), 250); });
  root.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-pick]");
    if (pick) {
      const { kind, ...spot } = results[+pick.dataset.pick];
      last = spot; LS.set(LAST_KEY, spot);
      q = ""; results = []; $("#st-q").value = ""; drawResults();
      // Find is on every tab now: a pick from Best or a spot page shows its card under Viewing on Nearby.
      if (page) closePage(false);
      if (sec === "best") { sec = "near"; userSec = true; }
      openSpot(spot);
      return;
    }
    const go = e.target.closest("[data-go]");
    if (go) {
      const id = go.dataset.go;
      const spot = [...viewing, ...favs, ...near, ...pool].find((s) => s.id === id) || bcSpots.find((s) => s.id === id);
      if (spot) openSpot(spot);
      return;
    }
    const fv = e.target.closest("[data-fav]");
    if (fv) {
      e.preventDefault();
      const spot = findSpot(fv.dataset.fav);   // every list, so a star on any card finds its spot
      if (spot && !isFav(spot)) { favs = [spot, ...favs]; LS.set(FAV_KEY, favs); }
      draw();
      return;
    }
    if (e.target.closest("[data-geo]")) { locate(false); return; }
    if (e.target.closest("[data-near-more]")) { nearAll = true; draw(); return; }
    const ch = e.target.closest("[data-chip]");
    if (ch) { chip = ch.dataset.chip; LS.set(CHIP_KEY, chip); draw(); return; }
    const dy = e.target.closest("[data-day]");
    if (dy) { day = +dy.dataset.day; half = defaultHalf(day); LS.set(DAY_KEY, { day, half, on: today() }); draw(); return; }
    const rg = e.target.closest("[data-range]");
    if (rg) { range = rg.dataset.range; LS.set(RANGE_KEY, range); loadWx(); draw(); return; }
    const hf = e.target.closest("[data-half]");
    if (hf) { half = hf.dataset.half; LS.set(DAY_KEY, { day, half, on: today() }); draw(); return; }
    const sc = e.target.closest("[data-sec]");
    if (sc) {
      if (page) closePage(true);
      sec = sc.dataset.sec; userSec = true; scrollTo(0, 0); draw(); return;
    }
    const rf = e.target.closest("[data-spot-refresh]");
    if (rf) {
      e.preventDefault();
      const spot = page?.id === rf.dataset.spotRefresh ? page : findSpot(rf.dataset.spotRefresh);
      if (spot) refreshSpot(spot);
      return;
    }
    if (e.target.closest("[data-spot-back]")) { goBack(); return; }
    const sp = e.target.closest("[data-spot-page]");
    if (sp) { e.preventDefault(); openPage(sp.dataset.spotPage); return; }
    const hp = e.target.closest("[data-home-pick]");
    if (hp) { setHome(homeChoices[+hp.dataset.homePick]); return; }
    if (e.target.closest("[data-home-edit]")) { editHome = true; homeMsg = ""; draw(); root.querySelector("#st-home-q")?.focus(); return; }
    const un = e.target.closest("[data-unfav]");
    if (un) {
      e.preventDefault();
      // Un-starring just removes the favorite (2026-12-27). It used to move the card into Viewing, which shows above
      // every tab, so on Favorites the card seemed to stay put with an empty star.
      favs = favs.filter((f) => f.id !== un.dataset.unfav); LS.set(FAV_KEY, favs);
      draw();
    }
  });
  // Opens a spot's card: adds it under Viewing when it has no card yet, expands it and scrolls to it.
  function openSpot(spot) {
    viewing = [spot, ...viewing.filter((s) => s.id !== spot.id)];
    if (shut.delete(spot.id)) LS.set(SHUT_KEY, [...shut]);
    draw();
    root.querySelector(`[data-id="${CSS.escape(spot.id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  root.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.matches?.("details.st-card")) return;
    if (d.closest("#st-cards, #st-bestw")) { if (d.open) nearOpen.add(d.dataset.id); else nearOpen.delete(d.dataset.id); return; }
    const id = d.dataset.id, was = shut.has(id);
    if (d.open) shut.delete(id); else shut.add(id);
    if (was !== shut.has(id)) LS.set(SHUT_KEY, [...shut]);
  }, true);
  /* ---------- spot page (#ski/spot/<id>) ---------- */
  const PAGE_KEY = "mw3:snow-page";   // the last opened spot, so its URL still works after a reload
  const findSpot = (id) => [...viewing, ...favs, ...near, ...pool, ...known, ...bcSpots, ...(last ? [last] : [])].find((s) => s.id === id)
    || (LS.get(PAGE_KEY)?.id === id ? LS.get(PAGE_KEY) : null);
  // The list's scroll position when a spot page opens, so Back returns to the same place (the open cards stay open).
  let listY = 0, anchor = null;
  function openPage(id, { push = true } = {}) {
    const spot = findSpot(id);
    if (!spot) return;
    if (!page) {
      listY = scrollY;
      const el = [...root.querySelectorAll(`details.st-card[data-id="${CSS.escape(id)}"]`)].find((x) => x.offsetParent);
      anchor = el ? { id, top: el.getBoundingClientRect().top } : null;
    }
    page = spot; LS.set(PAGE_KEY, spot);
    if (push && location.hash !== spotHash(id)) history.pushState({ mwSpot: id }, "", spotHash(id));
    load([spot]);
    scrollTo(0, 0); draw();
  }
  function closePage(replace) {
    page = null;
    if (/^#ski\/spot\//.test(location.hash)) history[replace ? "replaceState" : "pushState"](null, "", "#ski");
  }
  // The header changes height with scroll (compact), so the card the viewer opened is put back where it was on screen.
  const backToList = () => {
    page = null; draw(); scrollTo(0, listY);
    const fix = () => { const el = anchor && [...root.querySelectorAll(`details.st-card[data-id="${CSS.escape(anchor.id)}"]`)].find((x) => x.offsetParent); if (el) scrollBy(0, el.getBoundingClientRect().top - anchor.top); };
    requestAnimationFrame(() => { fix(); setTimeout(fix, 250); });
  };
  addEventListener("popstate", () => {
    const m = /^#ski\/spot\/(.+)$/.exec(location.hash);
    if (m) openPage(decodeURIComponent(m[1]), { push: false }); else if (page) backToList();
  });
  // Back button: the browser's own Back when this page was opened in the app (so iOS swipe-back and the button agree);
  // on a cold load of #ski/spot/<id> there is nothing behind it, so go to the ski list.
  function goBack() {
    if (history.state?.mwSpot) { history.back(); return; }
    history.replaceState(null, "", "#ski"); listY = 0; anchor = null; backToList();
  }
  function drawPage() {
    const el = $("#st-spot");
    el.hidden = !page;
    if (!page) { el.innerHTML = ""; return; }
    el.innerHTML = spotPage(page, state.get(page.id), isFav(page), refreshing.get(page.id));
    loadBands(page);
  }
  // Keep every "Updated X ago" current without a redraw.
  setInterval(() => { for (const el of root.querySelectorAll("[data-at]")) el.textContent = updatedText({ at: el.dataset.at, src: el.dataset.src, late: el.dataset.late }); }, 60000);
  // The bar sticks right under the site header, whose height changes (compact on scroll, the offline banner).
  const top = document.querySelector("header.top");
  if (top && globalThis.ResizeObserver) new ResizeObserver(() => document.documentElement.style.setProperty("--top-h", `${top.offsetHeight}px`)).observe(top);
  if (home) useHome();
  // Ask for the location on load only when there are no favorites and the browser already allows it (no surprise prompt);
  // otherwise the "Use my location" button asks. The position stays in memory only.
  if (!home) globalThis.navigator?.permissions?.query({ name: "geolocation" }).then((r) => { if (r.state === "granted") locate(true); else if (r.state === "denied") { geoState = "denied"; draw(); } }).catch(() => {});
  load(bcSpots);
  json("https://api.avalanche.org/v2/public/products/map-layer").then((l) => { best.layer = l; draw(); }).catch(() => { best.layer = { features: [] }; draw(); });
  if (START_SPOT) openPage(START_SPOT, { push: false });
  draw();
  if (START_SPOT && page) history.replaceState(null, "", spotHash(START_SPOT));
  return { refresh() { state.clear(); cache.clear(); draw(); } };
}
