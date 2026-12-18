// page/totals.js
// Ski snow totals (design: "Mountain Weather Page - Ski Snow Totals - Design", approved 2026-12-17).
// One card per spot: 24 h, 5-day and 10-day snow with a low-to-high bar across four models, the snow level,
// SNOTEL depth, and a last-3-days strip. Search covers US ski areas (ski-areas.json, from OpenSkiMap) and US
// towns (Open-Meteo geocoding). Picked spots are saved in this browser as favorites.
// Snow level is an estimate: Open-Meteo has no snow level variable, so it is the freezing level minus 1,000 ft.
const MODELS = [["ecmwf_ifs", "ECMWF"], ["gfs_seamless", "GFS"], ["icon_seamless", "ICON"], ["gem_seamless", "GEM"]];
const OM = "https://api.open-meteo.com/v1/forecast";
const GEO = "https://geocoding-api.open-meteo.com/v1/search";
const AWDB = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1";
const FAV_KEY = "mw3:snow-favs";
const TTL = 30 * 60000;
const SNOW_LEVEL_DROP_FT = 1000;
const DEFAULTS = ["res_baker", "res_stevens", "res_summit_snoq", "res_crystal", "res_white_pass", "res_mission"];

const fin = (x) => typeof x === "number" && Number.isFinite(x);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const r1 = (x) => (fin(x) ? (x < 10 ? Math.round(x * 10) / 10 : Math.round(x)) : null);
const ft = (x) => (fin(x) ? `${Math.round(x / 100) * 100}`.replace(/\B(?=(\d{3})+$)/g, ",") : "–");
const LS = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* blocked */ } },
};

const cache = new Map();
async function json(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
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
async function depth(spot) {
  const st = await nearestStation(spot);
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
async function forecast(spots) {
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
  return { id: p.id, name: p.title, sub: `Mid ${ft(pt.elev_ft)} ft`, lat: pt.lat, lon: pt.lon, elev_ft: pt.elev_ft, snotel: p.snotel?.[0] || null };
}
const fromArea = (a) => {
  const mid = Math.round((a.base + a.top) / 2);
  return { id: `osm:${a.name}|${a.st}`, name: a.name, sub: `${a.st} · Mid ${ft(mid)} ft`, lat: a.lat, lon: a.lon, elev_ft: mid };
};
const fromTown = (g) => ({ id: `geo:${g.id}`, name: g.name, sub: `${g.admin1 || ""} · ${ft(g.elevation * 3.28084)} ft`, lat: g.latitude, lon: g.longitude, elev_ft: Math.round((g.elevation || 0) * 3.28084) });

/* ---------- rendering ---------- */
function bar(w, max) {
  const r = w.range;
  if (!r) return `<div class="st-row"><span class="st-k"></span><span class="st-v muted">–</span><span class="st-bar"></span></div>`;
  const pct = (x) => `${Math.min(100, (x / max) * 100).toFixed(1)}%`;
  const title = w.per.map(([n, v]) => `${n} ${fin(v) ? r1(v) + '"' : "–"}`).join(", ");
  return `<span class="st-v">${r1(r.lo) === r1(r.hi) ? r1(r.lo) : `${r1(r.lo)}–${r1(r.hi)}`}″</span>
    <span class="st-bar" role="img" aria-label="Models: ${esc(title)}" title="${esc(title)}"><span class="st-fill" style="left:${pct(r.lo)};width:max(3px, calc(${pct(r.hi)} - ${pct(r.lo)}))"></span><span class="st-mid" style="left:${pct(r.mid)}"></span></span>`;
}
// OpenSnow-style daily bars: past 3 days muted on the left, then the next 10 days. The solid part is the model
// mean; the lighter extension above it reaches the highest model.
function dailyBars(s) {
  const wd = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2);
  const cols = [...s.days.map((x) => ({ day: x.day, mid: x.snow, hi: x.snow, past: true })),
    ...s.next.map((x) => ({ day: x.day, mid: x.range?.mid ?? null, hi: x.range?.hi ?? null, past: false }))];
  const max = Math.max(1, ...cols.map((c) => c.hi).filter(fin));
  const pct = (x) => `${Math.min(100, (x / max) * 100).toFixed(1)}%`;
  return `<div class="st-bars" role="img" aria-label="Daily snow, last 3 days then next 10 days">${cols.map((c, i) => `
    <div class="st-col${c.past ? " past" : ""}${i === s.days.length ? " today" : ""}">
      <span class="st-num">${fin(c.mid) && c.mid >= 0.1 ? r1(c.mid) : ""}</span>
      <span class="st-track">${fin(c.hi) ? `<span class="st-hi" style="height:${pct(c.hi)}"></span>` : ""}${fin(c.mid) ? `<span class="st-mean" style="height:${pct(c.mid)}"></span>` : ""}</span>
      <span class="st-dn">${i === s.days.length ? "Tod" : wd(c.day)}</span>
    </div>`).join("")}</div>`;
}
function card(spot, st, fav) {
  const star = fav ? `<button type="button" class="st-x" data-unfav="${esc(spot.id)}" aria-label="Remove ${esc(spot.name)}">×</button>` : "";
  const head = `<div class="st-head"><div><h3 class="st-name">${esc(spot.name)}</h3><p class="st-sub">${esc(spot.sub)}</p></div>${star}</div>`;
  if (!st || st.state === "loading") return `<article class="card st-card">${head}<p class="muted">Loading…</p></article>`;
  if (st.state === "error") return `<article class="card st-card">${head}<p class="muted">Forecast unavailable.</p></article>`;
  const s = st.sum, max = Math.max(12, s.d10.range?.hi || 0, s.d5.range?.hi || 0);
  const row = (k, w) => `<div class="st-row"><span class="st-k">${k}</span>${bar(w, max)}</div>`;
  const d = st.depth;
  const dep = d === undefined ? "…" : d && fin(d.in) ? `${Math.round(d.in)}″` : "–";
  const depSrc = d === undefined ? "" : d?.name ? `SNOTEL ${esc(d.name)}${fin(d.mi) ? `, ${d.mi.toFixed(0)} mi` : ""}` : "No SNOTEL within 25 mi";
  const wd = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
  const past = s.days.map((x) => `<div class="st-day"><b>${wd(x.day)}</b><span class="st-sn">${r1(x.snow)}″</span>
    <span>SL ${fin(x.frzLo) ? ft(x.frzLo - SNOW_LEVEL_DROP_FT) : "–"}</span><span>FL ${ft(x.frzLo)}–${ft(x.frzHi)}</span>
    <span>${fin(x.hi) ? Math.round(x.hi) : "–"}° / ${fin(x.lo) ? Math.round(x.lo) : "–"}°</span></div>`).join("");
  return `<article class="card st-card">${head}
    ${dailyBars(s)}
    <div class="st-rows">${row("24h", s.h24)}${row("5 day", s.d5)}${row("10 day", s.d10)}</div>
    <p class="st-meta"><span>Snow level ~${ft(s.snowLevel)} ft</span><span>Depth ${dep} <small>${depSrc}</small></span></p>
    <div class="st-past" aria-label="Last 3 days"><p class="st-past-h">Last 3 days</p><div class="st-days">${past}</div></div>
  </article>`;
}

/* ---------- controller ---------- */
export function mountTotals(root, places) {
  const state = new Map();   // id -> { state, sum, depth }
  const defaults = DEFAULTS.map((id) => places.find((p) => p.id === id)).filter(Boolean).map(fromPlace);
  let favs = LS.get(FAV_KEY) || [];
  let q = "", results = [], seq = 0;

  root.innerHTML = `<div class="st-top"><h2 class="st-h">Snow totals</h2>
    <div class="st-search"><input type="search" id="st-q" placeholder="Search US resorts or towns" autocomplete="off" aria-label="Search US resorts or towns">
    <ul id="st-res" class="st-res" role="listbox" hidden></ul></div></div>
    <div id="st-favs"></div><div id="st-cards"></div>
    <p class="st-foot">Snow from ECMWF, GFS, ICON and GEM (Open-Meteo) at each spot's mid elevation. Daily bars: muted is the last 3 days; solid is the model mean and the light part reaches the highest model. Total bars show the low to high model; the tick is the mean. Snow level is estimated as the freezing level minus 1,000 ft (SL). FL is the freezing level range. Ski areas from OpenSkiMap.</p>`;
  const $ = (s) => root.querySelector(s);

  function load(spots) {
    const todo = spots.filter((s) => !state.has(s.id));
    if (!todo.length) return;
    for (const s of todo) state.set(s.id, { state: "loading" });
    forecast(todo).then((list) => todo.forEach((s, i) => {
      state.set(s.id, { state: "ok", sum: summarize(list[i]), depth: undefined });
      depth(s).catch(() => null).then((dep) => { const cur = state.get(s.id); if (cur?.state === "ok") { cur.depth = dep; draw(); } });
    }))
      .catch(() => todo.forEach((s) => state.set(s.id, { state: "error" })))
      .finally(draw);
  }
  function draw() {
    load([...favs, ...defaults]);
    $("#st-favs").innerHTML = favs.length ? `<p class="st-group">Favorites</p>${favs.map((s) => card(s, state.get(s.id), true)).join("")}` : "";
    $("#st-cards").innerHTML = `<p class="st-group">Washington resorts</p>${defaults.map((s) => card(s, state.get(s.id), false)).join("")}`;
  }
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
      if (!favs.some((f) => f.id === spot.id)) { favs = [spot, ...favs]; LS.set(FAV_KEY, favs); }
      q = ""; results = []; $("#st-q").value = ""; drawResults(); draw();
      return;
    }
    const un = e.target.closest("[data-unfav]");
    if (un) { favs = favs.filter((f) => f.id !== un.dataset.unfav); LS.set(FAV_KEY, favs); draw(); }
  });
  draw();
  return { refresh() { state.clear(); cache.clear(); draw(); } };
}
