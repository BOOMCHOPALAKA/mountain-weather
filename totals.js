// page/totals.js
// Ski snow totals (design: "Mountain Weather Page - Ski Snow Totals - Design", approved 2026-12-17).
// One card per spot: 24 h, 5-day and 10-day snow with a low-to-high bar across four models, the snow level,
// SNOTEL depth, and a last-3-days strip. Search covers US ski areas (ski-areas.json, from OpenSkiMap) and US
// towns (Open-Meteo geocoding). A picked spot opens under "Viewing"; the star saves it as a favorite (Lisa, 2026-12-18).
// Snow level is an estimate: Open-Meteo has no snow level variable, so it is the freezing level minus 1,000 ft.
const MODELS = [["ecmwf_ifs", "ECMWF"], ["gfs_seamless", "GFS"], ["icon_seamless", "ICON"], ["gem_seamless", "GEM"]];
import { ROAD_FACTOR, MAX_DRIVE_MI } from "./rank.js";
import { defaultHalf, CHIPS, SPRITE, icon, targetDay, dayLabel, wxUrl, wxDays, rankBy, rowHtml } from "./best.js";
import { CAMS, DANGER, currentUrl, nowFacts, nwsText, avalanche, plainSummary } from "./extras.js";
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
const whole = (x) => (fin(x) ? Math.round(x) : null);
// Bar color by amount, same on past and forecast bars: blue below 6 in, muted gold from 6, bright gold from 12.
export const tier = (x) => (!fin(x) ? 0 : Math.round(x * 2) / 2 >= 12 ? 2 : Math.round(x * 2) / 2 >= 6 ? 1 : 0);
const ft = (x) => (fin(x) ? `${Math.round(x / 100) * 100}`.replace(/\B(?=(\d{3})+$)/g, ",") : "–");
const LS = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } },
};

const cache = new Map();
async function json(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const once = () => fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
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
export function summarize(d, nowMs = Date.now()) {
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
    return { day: k, range: spread(per) };
  });
  return {
    next,
    h24: win(24), d5: win(120), d10: win(240),
    snowLevel: frz24.length ? Math.max(0, Math.min(...frz24) - SNOW_LEVEL_DROP_FT) : null,
    frzNow: meanAt(frz, i0), days,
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
async function forecastLive(spots) {
  const url = `${OM}?latitude=${spots.map((s) => s.lat.toFixed(4)).join(",")}&longitude=${spots.map((s) => s.lon.toFixed(4)).join(",")}`
    + `&elevation=${spots.map((s) => Math.round(s.elev_ft / 3.28084)).join(",")}`
    + `&hourly=snowfall,freezing_level_height,temperature_2m&models=${MODELS.map((m) => m[0]).join(",")}`
    + "&forecast_days=11&past_days=3&timezone=auto&temperature_unit=fahrenheit&precipitation_unit=inch";
  const d = await json(url).catch(async (e) => { await new Promise((r) => setTimeout(r, 5000)); cache.delete(url); return json(url); });
  return Array.isArray(d) ? d : [d];
}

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
const fromTown = (g) => ({ id: `geo:${g.id}`, name: g.name, sub: `${g.admin1 || ""} · ${ft(g.elevation * 3.28084)} ft`, lat: g.latitude, lon: g.longitude, elev_ft: Math.round((g.elevation || 0) * 3.28084) });

/* ---------- rendering ---------- */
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
// Snow quality tag (Lisa, 2026-12-18). An estimate from the next 24 h mean snow and the lowest snow level
// against the spot's mid elevation: rain if the snow level sits above mid, heavy wet snow within 1,500 ft.
export function quality(s, elev) {
  const n = s.h24.range?.mid, sl = s.snowLevel, past = s.days.reduce((a, d) => a + (d.snow || 0), 0);
  const near = fin(sl) && fin(elev);
  if (fin(n) && n >= 1) {
    if (near && sl >= elev) return ["rain", "Rain at mid mountain"];
    if (near && sl >= elev - 1500) return ["wet", "Heavy wet snow"];
    return n >= 6 ? ["pow", "Powder day"] : ["fresh", "Fresh snow"];
  }
  return past >= 6 ? ["recent", "Settling recent snow"] : ["old", "No new snow"];
}
const SAVED = new Map();
// fav: true = saved (filled star removes), false = not saved (outline star saves), null = a default resort (no star).
function card(spot, st, fav, open) {
  const star = fav === null ? "" : `<button type="button" class="st-x${fav ? " on" : ""}" data-${fav ? "unfav" : "fav"}="${esc(spot.id)}" aria-pressed="${fav}" aria-label="${fav ? "Remove" : "Save"} ${esc(spot.name)} ${fav ? "from" : "to"} favorites">${fav ? "★" : "☆"}</button>`;
  const ok = st?.state === "ok";
  const q = ok ? quality(st.sum, spot.elev_ft) : null;
  const brief = ok ? `<span class="st-brief">${q ? `<span class="st-q q-${q[0]}" title="Estimate from the next 24 h snow and snow level">${q[1]}</span>` : ""}<span>24h ${half(st.sum.h24.range?.mid) || "0"}″ · 5 day ${whole(st.sum.d5.range?.mid) ?? "–"}″</span></span>` : "";
  const head = `<summary class="st-head"><div><h3 class="st-name">${esc(spot.name)}</h3><p class="st-sub">${esc(spot.sub)}</p>${brief}</div><span class="st-tools">${star}<span class="st-chev" aria-hidden="true"></span></span></summary>`;
  const wrap = (body) => `<details class="card st-card" id="spot-${esc(spot.id)}" data-id="${esc(spot.id)}"${open ? " open" : ""}>${head}${body}</details>`;
  if (!st || st.state === "loading") return wrap('<p class="muted">Loading…</p>');
  if (st.state === "error") return wrap('<p class="muted">Forecast unavailable.</p>');
  const s = st.sum, max = Math.max(12, s.d10.range?.hi || 0, s.d5.range?.hi || 0);
  const row = (k, w) => `<div class="st-row"><span class="st-k">${k}</span>${bar(w, max)}</div>`;
  const d = st.depth;
  const dep = d === undefined ? "…" : d && fin(d.in) ? `${Math.round(d.in)}″` : "–";
  const depSrc = d === undefined ? "" : d?.failed ? "SNOTEL unavailable right now" : d?.name ? `SNOTEL ${esc(d.name)}${fin(d.mi) ? `, ${d.mi.toFixed(0)} mi` : ""}` : "No SNOTEL within 25 mi";
  const wd = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
  const past = s.days.map((x) => `<div class="st-day"><b>${wd(x.day)}</b><span class="st-sn">${half(x.snow) || "0"}″</span>
    <span>SL ${fin(x.frzLo) ? ft(x.frzLo - SNOW_LEVEL_DROP_FT) : "–"}</span><span>FL ${ft(x.frzLo)}–${ft(x.frzHi)}</span>
    <span>${fin(x.hi) ? Math.round(x.hi) : "–"}° / ${fin(x.lo) ? Math.round(x.lo) : "–"}°</span></div>`).join("");
  return wrap(`
    ${summaryBlock(spot, st, SAVED.get(spot.id))}
    ${nowBlock(st)}
    ${dailyBars(s)}
    <p class="st-bars-cap">Snow totals (in) · range across 4 models, tick = average</p>
    <div class="st-rows">${row("Next 24h", s.h24)}${row("5 day", s.d5)}${row("10 day", s.d10)}</div>
    <p class="st-meta"><span>Snow level ~${ft(s.snowLevel)} ft</span><span>Depth ${dep} <small>${depSrc}</small></span></p>
    ${avyBlock(st)}
    <div class="st-past" aria-label="Last 3 days"><p class="st-past-h">Last 3 days</p><div class="st-days">${past}</div></div>
    ${camBlock(spot)}`);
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
function nowBlock(st) {
  const n = st.now;
  if (n === undefined) return '<div class="st-now"><p class="muted">Current conditions loading…</p></div>';
  const line = n ? `<p class="st-now-l"><b>${esc(n.sky || "–")}</b><span>${n.temp ?? "–"}°F</span><span>Wind ${esc(n.dir)} ${n.wind ?? "–"}${fin(n.gust) ? ` G${n.gust}` : ""} mph</span><span>Vis ${n.visMi == null ? "–" : n.visMi >= 10 ? "10+" : n.visMi} mi</span><span>Cloud ${n.cloud ?? "–"}%</span></p>` : '<p class="muted">Current conditions unavailable.</p>';
  const nws = st.nws === undefined ? '<p class="muted">NWS forecast loading…</p>'
    : st.nws?.length ? st.nws.map((p) => `<p class="st-nws"><b>${esc(p.name)}:</b> ${esc(p.text)}</p>`).join("") : '<p class="muted">No NWS forecast text here.</p>';
  return `<div class="st-now"><p class="st-sec">Current conditions</p>${line}${nws}<p class="st-src">Now: Open-Meteo at mid elevation. Today/tonight: National Weather Service.</p></div>`;
}
function avyBlock(st) {
  const a = st.avy;
  if (a === undefined) return '<div class="st-avy"><p class="muted">Avalanche forecast loading…</p></div>';
  if (!a || a.none) return '<div class="st-avy"><p class="st-sec">Avalanche</p><p class="muted">No avalanche center forecast covers this spot.</p></div>';
  const band = (k, lvl) => `<div class="st-band d${fin(lvl) && lvl > 0 ? lvl : 0}"><span>${k}</span><b>${fin(lvl) && lvl > 0 ? `${lvl} ${DANGER[lvl]}` : "No rating"}</b></div>`;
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
function bestBlock(b, chip, day, half, range) {
  if (!b.pos) return "";
  const when = dayLabel(day).toLowerCase();
  const chips = `<div class="bchips" role="tablist" aria-label="Rank by">${CHIPS.map(([k, label, ic]) => `<button type="button" role="tab" class="bchip${k === chip ? " on" : ""}" aria-selected="${k === chip}" data-chip="${k}">${icon(ic)}${label}</button>`).join("")}</div>`;
  const seg = (attr, opts, cur) => `<div class="seg bseg" role="tablist">${opts.map(([k, l]) => `<button type="button" role="tab" aria-selected="${k === cur}" class="${k === cur ? "on" : ""}" ${attr}="${k}">${l}</button>`).join("")}</div>`;
  const when2 = `<div class="bwhen">${seg("data-day", [[0, "Today"], [1, "Tomorrow"]], day)}${chip === "weather" || chip === "overall" ? seg("data-half", [["am", "AM"], ["pm", "PM"]], half) : ""}</div>${rangeSeg(range)}`;
  const head = `<div class="bpage-h"><button type="button" class="st-link-btn" data-sec-back="1">‹ Back</button><h2 class="st-h">Best places ${when}</h2></div>${when2}${chips}<p class="bwhy">${CHIP_WHY[chip]}</p><p class="st-sub">${range === "any" ? `Every ski area and backcountry zone we track, any distance from ${esc(b.where || "your location")}.` : `Within about ${range} driving miles of ${esc(b.where || "your location")}.`} Backcountry spots lose points for avalanche danger.</p>`;
  if (!b.list) return `${head}<p class="muted">Ranking loading…</p>`;
  if (!b.list.length) return `${head}<p class="muted">${range === "any" ? "Nothing has forecast data yet." : `Nothing tracked within ${range} driving miles. Try a wider distance.`}</p>`;
  return `${head}<ol class="bl">${b.list.map((c, i) => rowHtml(c, day, i, half)).join("")}</ol>
    <p class="blegend">Dashed tags are forecasts for the time shown; "est." marks a model estimate of snow quality. No observed reports are wired in yet.</p>`;
}

export function mountTotals(root, places) {
  const bcSpots = places.filter((p) => p.mode === "backcountry").map(fromPlace);
  const best = { pos: null, msg: "", bc: null, layer: null, list: null };
  json(`summaries.json?t=${Math.floor(Date.now() / 600000)}`).then((d) => { for (const [k, v] of Object.entries(d?.spots || {})) SAVED.set(k, { ...v, at: d.at }); draw(); }).catch(() => {});
  const state = new Map();   // id -> { state, sum, depth }
  const known = places.filter((p) => p.mode === "resort").map(fromPlace);   // resorts with SNOTEL, avalanche zone and cams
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
  let wxSeq = 0;
  function loadWx() {
    const spots = [...pool, ...bcSpots, ...known.filter((k) => inRange(best.pos, k, range))].filter((sp) => miles(best.pos, sp) * ROAD_FACTOR <= rangeMi(range) && !wx.has(sp.id));
    if (!spots.length) return;
    const my = ++wxSeq;
    json(wxUrl(spots)).then((d) => { const l = Array.isArray(d) ? d : [d]; spots.forEach((sp, i) => wx.set(sp.id, wxDays(l[i]))); if (my === wxSeq) draw(); }).catch(() => {});
  }
  function locate(auto) {
    const geo = globalThis.navigator?.geolocation;
    if (!geo) { geoState = "denied"; best.msg = auto ? "" : "This browser can't share a location."; draw(); return; }
    geoState = "asking"; best.msg = auto ? "" : "Getting your location…"; draw();
    geo.getCurrentPosition((p) => { best.pos = { lat: p.coords.latitude, lon: p.coords.longitude }; best.where = "your location"; geoState = "ok"; best.msg = ""; placeAround(); },
      () => { geoState = "denied"; best.msg = auto ? "" : "Couldn't get your location."; draw(); }, { timeout: 10000, maximumAge: 600000 });
  }
  let favs = LS.get(FAV_KEY) || [];
  let chip = LS.get(CHIP_KEY) || "snow";
  // Day and AM/PM: the saved pick holds for the rest of the date it was made, then the time rule takes over again.
  const today = () => new Date().toLocaleDateString("en-CA");
  const savedDay = LS.get(DAY_KEY);
  let day = savedDay?.on === today() ? savedDay.day : targetDay();
  let half = savedDay?.on === today() && savedDay.half ? savedDay.half : defaultHalf(day);
  let backTo = null;
  // A saved 180 (the old default, before steps of 50) becomes 150; anything unknown falls back to the default.
  let range = LS.get(RANGE_KEY) === "180" ? "150" : RANGES.includes(LS.get(RANGE_KEY)) ? LS.get(RANGE_KEY) : String(MAX_DRIVE_MI);
  if (LS.get(RANGE_KEY) === "180") LS.set(RANGE_KEY, range);
  // Section nav (Scott, 2026-12-18): one section at a time instead of a long scroll. The All tab and the older Ski
  // landing (TLDR, Where to go, All places list) were dropped on 2026-12-19; Best's "Anywhere" covers far resorts.
  let sec = FROM_ALL ? "best" : favs.length ? "favs" : null, userSec = FROM_ALL;
  let viewing = [];   // spots opened from search or the ranking this visit; not saved
  const shut = new Set(LS.get(SHUT_KEY) || []);   // collapsed card ids, kept in this browser
  let q = "", results = [], seq = 0;

  root.innerHTML = `<div class="st-top"><h2 class="st-h">Find a ski area or town</h2>
    <div class="st-search"><input type="search" id="st-q" placeholder="Search US ski areas or towns" autocomplete="off" aria-label="Search US ski areas or towns">
    <ul id="st-res" class="st-res" role="listbox" hidden></ul></div></div>
${SPRITE}<div id="st-cta"></div><nav class="st-nav" id="st-nav" aria-label="Ski sections"></nav>
    <div id="st-view"></div>
    <section class="card st-bestcard" id="st-bestw" aria-label="Best places to ski"></section>
    <div id="st-favs"></div><div id="st-cards"></div>
    <p class="st-foot">Snow from ECMWF, GFS, ICON and GEM (Open-Meteo) at each spot's mid elevation. Daily bars: muted is the last 3 days; solid is the model mean and the light part reaches the highest model. Total bars show the low to high model; the tick is the mean. Snow level is estimated as the freezing level minus 1,000 ft (SL). FL is the freezing level range. Ski areas from OpenSkiMap. Avalanche danger from avalanche.org (NWAC in Washington). Summaries for the Washington resorts are written every 30 minutes from 5 AM to 9 PM, including just after NWAC's 6 PM forecast, by a job that also reads the cam stills; other spots get a forecast-only summary.</p>`;
  const $ = (s) => root.querySelector(s);

  function load(spots) {
    const todo = spots.filter((s) => !state.has(s.id));
    if (!todo.length) return;
    for (const s of todo) state.set(s.id, { state: "loading" });
    const later = (s, key, p) => p.catch(() => null).then((v) => { const cur = state.get(s.id); if (cur?.state === "ok") { cur[key] = v; draw(); } });
    const nowP = batchWithSaved("now", todo, () => json(currentUrl(todo)).then((d) => (Array.isArray(d) ? d : [d]))).catch(() => []);
    forecast(todo).then((list) => todo.forEach((s, i) => {
      if (!list[i]) { state.set(s.id, { state: "error" }); return; }
      state.set(s.id, { state: "ok", sum: summarize(list[i]), depth: undefined, now: undefined, nws: undefined, avy: undefined });
      later(s, "depth", depth(s));
      later(s, "now", nowP.then((l) => nowFacts(l[i]?.current)));
      later(s, "nws", nwsText(s, json));
      later(s, "avy", avalanche(s, json));
    }))
      .catch(() => todo.forEach((s) => state.set(s.id, { state: "error" })))
      .finally(draw);
  }
  function rankNow() {
    if (!best.pos) { best.list = null; return; }
    const from = best.pos;
    const cands = [];
    const add = (s, kind, sum, level) => sum && cands.push({ id: s.id, name: s.name, kind, sum, elev: s.elev_ft, wx: wx.get(s.id), level,
      driveMi: miles(from, s) * ROAD_FACTOR });
    for (const s of [...pool, ...near, ...favs, ...viewing, ...known.filter((k) => inRange(best.pos, k, range))]) { const st = state.get(s.id); if (st?.state === "ok" && !cands.some((c) => c.id === s.id)) add(s, "resort", st.sum); }
    if (best.bc && best.layer) bcSpots.forEach((s, i) => {
      const f = (best.layer.features || []).find((x) => String(x.id) === String(s.avy?.zone));
      add(s, "backcountry", best.bc[i], f?.properties?.danger_level);
    });
    best.list = best.bc ? rankBy(chip, cands, day, half, rangeMi(range)) : null;
  }
  function draw() {
    load([...viewing, ...favs, ...near, ...pool, ...(sec === "best" ? known.filter((k) => inRange(best.pos, k, range)) : [])]);
    rankNow();
    const placeSet = !!best.pos;
    if (!sec && placeSet) sec = "near";
    const tabs = [["near", "Nearby", placeSet], ["best", "Best", placeSet], ["favs", `Favorites${favs.length ? ` (${favs.length})` : ""}`, true]].filter((t) => t[2]);
    $("#st-nav").innerHTML = placeSet || favs.length ? `<div class="seg st-seg" role="tablist">${tabs.map(([k, label]) => `<button type="button" role="tab" aria-selected="${k === sec}" class="${k === sec ? "on" : ""}" data-sec="${k}">${label}</button>`).join("")}</div>` : "";
    root.classList.toggle("sec-none", !sec);
    root.classList.toggle("page-best", sec === "best" && placeSet);   // Best places is its own page
    $("#st-bestw").hidden = sec !== "best" || !placeSet;
    $("#st-favs").hidden = sec !== "favs";
    $("#st-cards").hidden = sec !== "near";
    $("#st-bestw").innerHTML = bestBlock(best, chip, day, half, range);
    const isFav = (s) => favs.some((f) => f.id === s.id);
    // Viewing shows picked spots unless the open section already shows that card.
    const view = viewing.filter((s) => !(sec === "favs" && isFav(s)) && !(sec === "near" && near.some((d) => d.id === s.id)));
    const c = (s, fav) => card(s, state.get(s.id), fav, !shut.has(s.id));
    $("#st-view").innerHTML = view.length ? `<p class="st-group">Viewing</p>${view.map((s) => c(s, false)).join("")}` : "";
    $("#st-favs").innerHTML = favs.length ? `${favs.map((s) => c(s, true)).join("")}` : '<p class="muted">No favorites yet. Tap the star on a spot to keep it here.</p>';
    const hq = root.querySelector("#st-home-q"), hv = hq?.value || "", hf = hq && document.activeElement === hq;
    // Nearby follows the shared distance filter; Anywhere adds every tracked resort, nearest first.
    const dist = (s) => (best.pos ? miles(best.pos, s) * ROAD_FACTOR : 0);
    const nearAny = range === "any" ? [...near, ...known.filter((k) => !near.some((n) => n.id === k.id))].sort((a, b) => dist(a) - dist(b)) : near.filter((s) => dist(s) <= rangeMi(range));
    const nearOnly = editHome ? [] : nearAny.filter((s) => !isFav(s));
    const nearHead = `<div class="st-near-h"><p class="st-place">Nearby, from <b>${esc(best.where || "you")}</b></p>${geoState === "ok" ? "" : '<button type="button" class="st-link-btn" data-home-edit="1">Change</button>'}</div>`;
    // With favorites, those are the default; "Nearby" adds itself only after the viewer shares a location.
    // Nearby: the closest NEAR_N, collapsed to their headers until tapped, with "Show more" for the rest.
    const nearShown = nearAll ? nearOnly : nearOnly.slice(0, NEAR_N), nearRest = nearOnly.length - nearShown.length;
    if (sec === "near") load(nearShown);
    $("#st-cards").innerHTML = (placeSet ? rangeSeg(range) : "") + (placeSet && !nearOnly.length ? `<p class="muted">Nothing tracked within ${range} driving miles. Try a wider distance.</p>` : "") + nearShown.map((s) => card(s, state.get(s.id), false, nearOpen.has(s.id))).join("")
      + (nearRest > 0 ? `<button type="button" class="st-link-btn st-more" data-near-more="1">Show ${nearRest} more</button>` : "");
    // The place card sits at the top: a primary call to action until a place is set, then a one-line "Near X · Change".
    $("#st-cta").innerHTML = placeSet && !editHome ? nearHead
      : `<div class="card st-start"><h2 class="st-h">Where are you skiing from?</h2>
        <p class="st-sub">${geoState === "denied" ? "Location is off or unavailable. Search for a ski area or town above, then star it to keep it here." : geoState === "asking" ? "Getting your location…" : "Share your location to see the closest ski areas, or search above. Star a spot to keep it here."}</p>
        ${geoState === "asking" ? "" : `<button type="button" class="st-geo" data-geo="1">Use my location</button>`}
        ${homeForm()}</div>
        ${last && !placeSet ? `<p class="st-group">Last viewed</p>${c(last, false)}` : ""}`;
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
    const g = await json(`${GEO}?name=${encodeURIComponent(q)}&count=6&countryCode=US&language=en`).catch(() => ({}));
    if (my !== seq) return;
    results = [...areas, ...(g.results || []).map((x) => ({ ...fromTown(x), kind: "Town" }))];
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
      const spot = [...viewing, ...near, ...pool, ...(last ? [last] : [])].find((s) => s.id === fv.dataset.fav);
      if (spot && !favs.some((f) => f.id === spot.id)) { favs = [spot, ...favs]; LS.set(FAV_KEY, favs); }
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
    if (e.target.closest("[data-sec-back]")) { history.state?.mwBest ? history.back() : closeBest(); return; }
    const sc = e.target.closest("[data-sec]");
    if (sc) {
      if (sc.dataset.sec === "best") { backTo = sec; history.pushState({ ...(history.state || {}), mwBest: 1 }, ""); scrollTo(0, 0); }
      sec = sc.dataset.sec; userSec = true; draw(); return;
    }
    const hp = e.target.closest("[data-home-pick]");
    if (hp) { setHome(homeChoices[+hp.dataset.homePick]); return; }
    if (e.target.closest("[data-home-edit]")) { editHome = true; homeMsg = ""; draw(); root.querySelector("#st-home-q")?.focus(); return; }
    const un = e.target.closest("[data-unfav]");
    if (un) {
      e.preventDefault();
      const gone = favs.find((f) => f.id === un.dataset.unfav);
      favs = favs.filter((f) => f.id !== un.dataset.unfav); LS.set(FAV_KEY, favs);
      if (gone && !viewing.some((s) => s.id === gone.id)) viewing = [gone, ...viewing];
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
    if (d.closest("#st-cards")) { if (d.open) nearOpen.add(d.dataset.id); else nearOpen.delete(d.dataset.id); return; }
    const id = d.dataset.id, was = shut.has(id);
    if (d.open) shut.delete(id); else shut.add(id);
    if (was !== shut.has(id)) LS.set(SHUT_KEY, [...shut]);
  }, true);
  function closeBest() { if (sec === "best") { sec = backTo && backTo !== "best" ? backTo : best.pos ? "near" : "favs"; draw(); } }
  addEventListener("popstate", closeBest);
  if (home) useHome();
  // Ask for the location on load only when there are no favorites and the browser already allows it (no surprise prompt);
  // otherwise the "Use my location" button asks. The position stays in memory only.
  if (!home) globalThis.navigator?.permissions?.query({ name: "geolocation" }).then((r) => { if (r.state === "granted") locate(true); else if (r.state === "denied") { geoState = "denied"; draw(); } }).catch(() => {});
  forecast(bcSpots).then((l) => { best.bc = l.map((d) => summarize(d)); draw(); }).catch(() => { best.bc = []; draw(); });
  json("https://api.avalanche.org/v2/public/products/map-layer").then((l) => { best.layer = l; draw(); }).catch(() => { best.layer = { features: [] }; draw(); });
  draw();
  return { refresh() { state.clear(); cache.clear(); draw(); } };
}
