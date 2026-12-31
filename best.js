// page/best.js
// Best places with filter chips (Scott, 2026-12-18; "Mountain Weather Page - Lisa Feedback 2026-12-18", Redesign and
// Visual language). Chips: Snow (default), Weather, Conditions, Overall. Every tag names the day it covers ("Today",
// "Tomorrow"); forecast and estimate tags are dashed. No observation feed is wired yet, so nothing shows "reported".
// The ranked day is Today until 2 PM local, then Tomorrow.
import { MAX_DRIVE_MI, DANGER_PENALTY } from "./rank.js";

const OM = "https://api.open-meteo.com/v1/forecast";
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const CHIPS = [["snow", "Snow", "snow"], ["weather", "Weather", "sun"], ["cond", "Conditions", "ice"], ["overall", "Overall", "star"]];
const DANGER = { 1: "Low", 2: "Moderate", 3: "Considerable", 4: "High", 5: "Extreme" };

// Icons (shared sprite, injected once). Color is never the only signal: every icon sits next to a word or number.
export const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
<symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></g></symbol>
<symbol id="i-cloud" viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18z" fill="currentColor"/></symbol>
<symbol id="i-partly" viewBox="0 0 24 24"><circle cx="8.5" cy="8.5" r="3.5" fill="#E69F00"/><path d="M9 19h9a3.5 3.5 0 0 0 .4-7 4.8 4.8 0 0 0-9.2 1.3A2.9 2.9 0 0 0 9 19z" fill="#8A97A0"/></symbol>
<symbol id="i-fog" viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 9h16M3 13h13M6 17h14"/></g></symbol>
<symbol id="i-snow" viewBox="0 0 24 24"><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/></g></symbol>
<symbol id="i-wind" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3"/></g></symbol>
<symbol id="i-ice" viewBox="0 0 24 24"><path d="M12 2 20 7v10l-8 5-8-5V7z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 10l4 2 4-2" fill="none" stroke="currentColor" stroke-width="2"/></symbol>
<symbol id="i-drop" viewBox="0 0 24 24"><path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z" fill="currentColor"/></symbol>
<symbol id="i-flat" viewBox="0 0 24 24"><path d="M3 15h18M5 11h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></symbol>
<symbol id="i-temp" viewBox="0 0 24 24"><path d="M10 4a2 2 0 0 1 4 0v9.3a4.5 4.5 0 1 1-4 0z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="17" r="2.2" fill="currentColor"/></symbol>
<symbol id="i-eye" viewBox="0 0 24 24"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/></symbol>
<symbol id="i-star" viewBox="0 0 24 24"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" fill="currentColor"/></symbol>
</svg>`;
export const icon = (id) => `<svg class="bi" aria-hidden="true"><use href="#i-${id}"/></svg>`;

// Which forecast day to rank: index into summarize().next (0 = today). Today until 2 PM local, then tomorrow.
export const targetDay = (now = new Date()) => (now.getHours() < 14 ? 0 : 1);
export const dayLabel = (i) => (i === 0 ? "Today" : i === 1 ? "Tomorrow" : "");
// Default half of the day: AM, except today after 11 AM (the morning is mostly gone), then PM.
export const defaultHalf = (day, now = new Date()) => (day === 0 && now.getHours() >= 11 ? "pm" : "am");

// Daytime (9 AM to 3 PM local) visibility, cloud and wind per spot and day, from one batched Open-Meteo call.
export function wxUrl(spots) {
  return `${OM}?latitude=${spots.map((s) => s.lat.toFixed(4)).join(",")}&longitude=${spots.map((s) => s.lon.toFixed(4)).join(",")}`
    + `&elevation=${spots.map((s) => Math.round((s.elev_ft || 0) / 3.28084)).join(",")}`
    + "&hourly=visibility,cloud_cover,wind_speed_10m&wind_speed_unit=mph&timezone=auto&forecast_days=3";
}
export function wxDays(d) {
  const h = d?.hourly;
  if (!h?.time) return null;
  const out = new Map();
  h.time.forEach((t, i) => {
    const hr = +t.slice(11, 13);
    if (hr < 8 || hr > 16) return;   // AM is 8 to 11, PM is 12 to 4
    const k = t.slice(0, 10);
    if (!out.has(k)) out.set(k, { am: { vis: [], cloud: [], wind: [] }, pm: { vis: [], cloud: [], wind: [] } });
    const o = out.get(k)[hr < 12 ? "am" : "pm"];
    if (fin(h.visibility?.[i])) o.vis.push(h.visibility[i] / 1609.34);
    if (fin(h.cloud_cover?.[i])) o.cloud.push(h.cloud_cover[i]);
    if (fin(h.wind_speed_10m?.[i])) o.wind.push(h.wind_speed_10m[i]);
  });
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const one = (o) => ({ vis: avg(o.vis), cloud: avg(o.cloud), wind: o.wind.length ? Math.max(...o.wind) : null });
  return [...out].map(([day, o]) => ({ day, am: one(o.am), pm: one(o.pm) }));
}

// Weather score 0 to 100: visibility weighs most (50), then sun (30), then calm wind (20). Not just "sunny".
export function weatherScore(w) {
  if (!w || !fin(w.vis)) return null;
  const vis = Math.min(w.vis, 10) / 10, sun = fin(w.cloud) ? 1 - w.cloud / 100 : 0.5, calm = fin(w.wind) ? 1 - Math.min(w.wind, 40) / 40 : 0.5;
  return 100 * (0.5 * vis + 0.3 * sun + 0.2 * calm);   // unrounded so all-cloudy days still separate
}
export function weatherTag(w) {
  if (!w || !fin(w.vis)) return null;
  if (w.vis < 1) return ["fog", "Low vis", "fog"];
  if (fin(w.wind) && w.wind >= 25) return ["wind", `Windy ${Math.round(w.wind)} mph`, "wind"];
  if (fin(w.cloud) && w.cloud >= 70) return ["cloud", `Cloudy · ${w.vis >= 10 ? "10+" : Math.round(w.vis)} mi vis`, "cloud"];
  if (fin(w.cloud) && w.cloud < 30) return ["sun", "Good weather", "sun"];
  return ["partly", "Partly cloudy", "partly"];
}

// New snow type (Scott, 2026-12-29). n: new snow in inches. snowT and snowSL: the snowfall-weighted temperature at the
// spot's elevation and snow level over the hours that snow (summarize()). Bands: above 34°F rain or mixed, 32 to 34
// wet, 28 to 32 dense, 28 and below dry. With no snow-hour temperature (an old cached summary), the old rule: the
// lowest 24 h snow level against mid elevation. The files carry no precipitation, so no snow-to-liquid ratio.
// A powder day: 6 in or more of new snow, 28°F or colder while it snows. There is no official standard; 6 in matches
// OpenSnow's powder alert (sources in docs/snow-quality.md). The quality and condtag tips quote this number.
export const POW_IN = 6;
export function snowKind(n, elev, snowT, snowSL, sl) {
  if (!fin(n) || n < 1) return null;
  if (fin(snowT)) {
    if (snowT >= 34 || (snowT > 32 && fin(snowSL) && fin(elev) && snowSL >= elev)) return "rain";
    if (snowT > 32) return "wet";
    if (snowT > 28) return "dense";
    return n >= POW_IN ? "pow" : "fresh";
  }
  const near = fin(sl) && fin(elev);
  return near && sl >= elev ? "rain" : near && sl >= elev - 1500 ? "wet" : n >= POW_IN ? "pow" : "fresh";
}

// Surface now (Scott, 2026-12-29; sources in docs/snow-quality.md). hours: the last 72 h before now, oldest first, as
// model means { t: local "YYYY-MM-DDTHH:MM", snow (in), temp (°F at the spot), frz (ft), wind (mph) and cloud (%), each
// null when the file lacks it }. cur: aux.current. Returns [key, label], or null with no hours. Rules, in order:
//   wet now:  33°F or warmer now or for the last 3 hours ("Rain on snow" when the current weather code is rain)
//   wind:     2 in or more of dry snow (30°F or colder) since the last thaw, then 3 or more hours at 15 mph or more
//   recent:   2 in or more since the last thaw ("over a crust" when a thaw and refreeze sit under it)
//   crust:    a thaw (33°F or warmer), then a refreeze (28°F or colder). Rain crust when the thaw had rain (aux
//             precipitation; without it, warm hours within 6 h of snowfall under cloud with the snow level above the
//             spot); sun crust when the thaw was only in clear afternoons; else melt-freeze crust
//   soft:     a thaw in the 72 h with no refreeze since
//   sun:      a clear afternoon (10 to 16 h, cloud under 30%) at 28°F or warmer, then a night at 25°F or colder
//   facets:   3 or more clear nights (cloud under 30%) with every hour under 28°F and under 1 in of snow
//   cold:     every hour under 28°F; else old snow.
// Sun and facets need past cloud, which the live files carry only from today's midnight (aux past_days would add it).
const MELT_F = 33, FREEZE_F = 28, WIND_MPH = 15, RAIN_CODES = [61, 63, 65, 66, 67, 80, 81, 82];
export function surfaceNow(hours, elev, cur = null) {
  const H = (hours || []).filter((h) => fin(h.temp));
  if (!H.length) return null;
  const n = H.length, melt = (h) => h.temp >= MELT_F, snowing = (h) => fin(h.snow) && h.snow >= 0.02;
  const snowSum = (a) => a.reduce((x, h) => x + (snowing(h) ? h.snow : 0), 0);
  const tNow = fin(cur?.temperature_2m) ? cur.temperature_2m : H[n - 1].temp;
  if (tNow >= MELT_F || H.slice(-3).every(melt)) return RAIN_CODES.includes(cur?.weather_code) ? ["rainsnow", "Rain on snow"] : ["wetsurf", "Wet surface"];
  let last = -1;
  H.forEach((h, i) => { if (melt(h)) last = i; });
  const after = H.slice(last + 1), fresh = snowSum(after), snowH = after.filter(snowing);
  const refrozen = last >= 0 && after.some((h) => h.temp <= FREEZE_F);
  if (fresh >= 2) {
    const snowT = snowH.reduce((a, h) => a + h.temp * h.snow, 0) / snowH.reduce((a, h) => a + h.snow, 0);
    const windy = H.slice(H.indexOf(snowH[0])).filter((h) => fin(h.wind) && h.wind >= WIND_MPH).length;
    if (snowT <= 30 && windy >= 3) return ["wind", "Wind-affected snow"];
    if (refrozen && fresh < 6) return ["recent", "Recent snow over a crust"];
    return ["recent", fresh >= 6 ? "Settling recent snow" : "Recent snow"];
  }
  const hr = (h) => +h.t.slice(11, 13), clear = (a) => { const c = a.map((h) => h.cloud).filter(fin); return c.length >= a.length / 2 && c.length > 0 && c.reduce((x, y) => x + y, 0) / c.length < 30; };
  if (refrozen) {
    let a = last;
    while (a > 0 && melt(H[a - 1])) a--;
    const spell = H.slice(a, last + 1);
    const nearSnow = (i) => H.slice(Math.max(0, i - 6), i + 7).some(snowing);
    const rain = spell.some((h, k) => (fin(h.precip) ? h.precip >= 0.01 : nearSnow(a + k) && (!fin(h.cloud) || h.cloud >= 80))
      && (!fin(h.frz) || !fin(elev) || h.frz - 1000 >= elev));
    if (rain) return ["rcrust", "Rain crust"];
    if (spell.every((h) => hr(h) >= 10 && hr(h) < 17) && clear(spell)) return ["suncrust", "Sun crust on sunny slopes"];
    return ["mfcrust", "Melt-freeze crust"];
  }
  if (last >= 0) return ["soft", "Soft, thawed snow"];
  const byDay = new Map();
  H.forEach((h, i) => { const d = h.t.slice(0, 10); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(i); });
  for (const idx of [...byDay.values()].reverse()) {
    const noon = idx.filter((i) => hr(H[i]) >= 10 && hr(H[i]) < 17).map((i) => H[i]);
    if (noon.length < 4 || !clear(noon) || Math.max(...noon.map((h) => h.temp)) < 28) continue;
    const later = H.slice(idx[idx.length - 1] + 1);
    if (later.some((h) => h.temp <= 25) && snowSum(later) < 2) return ["suncrust", "Sun crust on sunny slopes"];
  }
  const cold = H.every((h) => h.temp < FREEZE_F);
  const nights = [...byDay.keys()].filter((d) => clear(H.filter((h) => (h.t.slice(0, 10) === d && hr(h) >= 20) || (h.t.slice(0, 10) > d && h.t.slice(0, 10) <= nextDay(d) && hr(h) < 6)))).length;
  if (cold && nights >= 3 && snowSum(H) < 1) return ["facet", "Sugary, faceted snow"];
  return cold ? ["cold", "Cold settled snow"] : ["old", "Packed old snow"];
}
const nextDay = (d) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };

// Conditions estimate for the ranked day (extends totals.js quality()): new snow on that day typed by snowKind(),
// else a freeze-thaw read from the last 3 days' highs. A model estimate, never observed.
const COND = { pow: ["Powder", "snow", 100], fresh: ["New snow", "snow", 75], recent: ["Settling snow", "snow", 65], dense: ["Dense snow", "snow", 60],
  facet: ["Sugary snow", "flat", 60], packed: ["Packed", "flat", 55], cold: ["Cold settled", "flat", 55], wind: ["Wind-affected", "wind", 45],
  suncrust: ["Sun crust", "ice", 45], soft: ["Soft snow", "drop", 45], wet: ["Cascade concrete", "drop", 35], wetsurf: ["Wet snow", "drop", 30], crust: ["Crust", "ice", 25],
  icy: ["Icy", "ice", 25], rain: ["Rain", "drop", 10] };
// surfaceNow() keys -> COND keys for a day without new snow.
const SURF_COND = { wind: "wind", recent: "recent", rcrust: "crust", mfcrust: "crust", suncrust: "suncrust", soft: "soft", facet: "facet", cold: "cold", old: "packed", wetsurf: "wetsurf", rainsnow: "wetsurf" };
export function conditions(s, elev, day) {
  const d = s.next[day];
  let k = snowKind(d?.range?.mid, elev, d?.snowT, d?.snowSL, s.snowLevel);
  const surf = s.past ? surfaceNow(s.past, elev, s.cur) : null;
  // Today, snow that already fell and blew around reads wind-affected, not new.
  if (day === 0 && surf?.[0] === "wind" && ["pow", "fresh", "dense"].includes(k)) k = "wind";
  if (!k && surf) k = SURF_COND[surf[0]] || "packed";
  else if (!k) {
    const thaw = s.days.some((d) => fin(d.hi) && d.hi > 34);
    const cold = fin(s.frzNow) && fin(elev) && s.frzNow < elev;
    k = thaw && cold ? "icy" : "packed";
  }
  const [label, ic, score] = COND[k];
  return { key: k, label, icon: ic, score };
}

// Rank candidates for one chip. c: { id, name, kind, sum, elev, wx (wxDays list), level, driveMi }.
// Snow: today ranks on the next 24 h (what is falling now); tomorrow ranks on tomorrow's day total.
export function rankBy(chip, cands, day, half = "am", maxMi = MAX_DRIVE_MI) {
  const scored = cands.filter((c) => c.driveMi <= maxMi && c.sum).map((c) => {
    const amt = (day === 0 ? c.sum.h24?.range?.mid : c.sum.next[day]?.range?.mid) ?? null;
    const w = c.wx?.find((x) => x.day === c.sum.next[day]?.day)?.[half] || null;
    const ws = weatherScore(w), cond = conditions(c.sum, c.elev, day);
    const pen = c.kind === "backcountry" ? (fin(c.level) && c.level > 0 ? DANGER_PENALTY[c.level] ?? 99 : 4) : 0;
    if (c.kind === "backcountry" && c.level === 5) return null;
    const snowS = fin(amt) ? amt + 0.25 * (c.sum.d5.range?.mid || 0) - pen : null;
    const overall = fin(amt) && fin(ws) ? Math.round((Math.min(amt, 12) / 12 * 100 + ws + cond.score) / 3 - pen * 4) : null;
    const score = { snow: snowS, weather: fin(ws) ? ws - pen * 4 : null, cond: cond.score - pen * 4, overall }[chip];
    return fin(score) ? { ...c, amt, w, ws, cond, score } : null;
  }).filter(Boolean);
  // Ties (common when every spot is cloudy): more visibility, then less wind, then less cloud.
  const tie = (a, b) => (b.w?.vis ?? -1) - (a.w?.vis ?? -1) || (a.w?.wind ?? 99) - (b.w?.wind ?? 99) || (a.w?.cloud ?? 101) - (b.w?.cloud ?? 101);
  return scored.sort((a, b) => b.score - a.score || tie(a, b)).slice(0, 5);
}

const tierOf = (x) => (!fin(x) ? 0 : Math.round(x * 2) / 2 >= 12 ? 2 : Math.round(x * 2) / 2 >= 6 ? 1 : 0);
const amtText = (x) => (!fin(x) ? "–" : x < 0.25 ? "0" : String(Math.round(x * 2) / 2));
// The lowest to highest model under the big amount when they differ by 1 inch or more (Scott, 2026-12-31), like
// totals.js modelRange(): a one-model big day shows as "2–10″" instead of hiding inside the mean. Whole inches, so
// the narrow right column keeps Best's name column at 60% of the card (ski-v3).
const bigRange = (r) => (!r || !fin(r.lo) || !fin(r.hi) || Math.round(r.hi * 2) / 2 - Math.round(r.lo * 2) / 2 < 1 ? ""
  : `<em class="bbig-r" data-tip="mrange" aria-label="${amtText(r.lo)} to ${amtText(r.hi)} inches across models">${Math.round(r.lo)}–${Math.round(r.hi)}″</em>`);
// The ranked extras a Best row adds to the shared spot card (totals.js card()): rank, time-labeled tags and the big
// amount. Best has no row component of its own, so every list shows the same card (Scott, 2026-12-19).
export function rowParts(c, day, i, half = "am") {
  const when = dayLabel(day), swhen = day === 0 ? "Next 24h" : when;
  // Each fact once (Scott, 2026-12-30): the surface and avalanche pills live in the card's NOW section, so Best adds no
  // tag row. The card's LATER section carries the afternoon or tomorrow sky (Scott, 2026-12-31), so Best adds no sky line.
  return {
    rank: i + 1,
    name: c.kind === "backcountry" ? `${c.name} backcountry` : c.name,
    sub: `${c.kind === "backcountry" ? "Avalanche zone" : "Resort"} · about ${Math.round(c.driveMi)} mi`,
    tags: "", day,
    big: `<span class="bbig t${tierOf(c.amt)}">${amtText(c.amt)}″${bigRange(day === 0 ? c.sum?.h24?.range : c.sum?.next?.[day]?.range)}<small>${swhen}</small></span>`,
  };
}
