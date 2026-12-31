// scripts/summaries/write.mjs: writes summaries.json from the forecast files, with no AI and no API key (Scott,
// 2026-12-25: "do no ai"). Runs in .github/workflows/pages.yml right after scripts/wx/build.mjs, so every deploy
// carries a fresh takeaway for every tracked spot. The same input always gives the same sentences.
//   node scripts/summaries/write.mjs <wxDir> <summaries.json> [nowISO]   (nowISO: tests pin the clock; Pages omits it)
// Output, the shape totals.js reads: { at, spots: { <spot id>: { text, cam: false } } }.
// Each text has up to four short sentences, built from the 4-model mean:
//   snow:    "6 to 9 inches in the next 24 hours, 14 over 3 days, most of it Saturday night."
//   quality: "Snow quality estimate: heavy wet snow."
//   weather: "Best weather window: Sunday morning, good weather."
//   temp and wind: "Next 24 hours: 22 to 30°F at mid mountain, wind up to 25 mph, gusts 40."
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { summarize, quality, spread } from "../../totals.js";
import { wxDays, weatherScore, weatherTag } from "../../best.js";
import { reratio } from "../../ratio.js";

const MODELS = ["ecmwf_ifs", "gfs_seamless", "icon_seamless", "gem_seamless"];
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const QUALITY = { pow: "powder", fresh: "fresh snow", dense: "dense new snow", wet: "heavy wet snow", rain: "rain at mid mountain", recent: "settling recent snow", old: "old snow, no new snow",
  wind: "wind-affected snow", rcrust: "rain crust", mfcrust: "melt-freeze crust", suncrust: "sun crust on sunny slopes", soft: "soft, thawed snow",
  facet: "sugary, faceted snow", cold: "cold settled snow", wetsurf: "wet surface", rainsnow: "rain on snow" };
// Snow amounts in words: under half an inch is "a trace", then whole inches.
const inch = (x) => (!fin(x) || x < 0.5 ? null : Math.round(x));
const amt = (r) => {
  if (!r) return null;
  const lo = inch(r.lo) ?? 0, hi = inch(r.hi) ?? 0, mid = inch(r.mid);
  if (!mid) return null;
  if (hi - lo >= 2 && lo >= 1) return `${lo} to ${hi} inches`;
  return `${mid} inch${mid === 1 ? "" : "es"}`;
};

// Day names from the forecast's own local dates, so a run at 1 AM UTC still says "today" for Pacific spots.
const weekday = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const dayName = (day, today) => {
  if (day === today) return "today";
  const t = new Date(`${today}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1);
  return day === t.toISOString().slice(0, 10) ? "tomorrow" : weekday(day);
};
const PART = { night: "night", am: "morning", pm: "afternoon" };
const when = (day, part, today) => {
  const d = dayName(day, today);
  if (part === "night") return d === "today" ? "tonight" : `${d} night`;
  return d === "today" ? `this ${PART[part]}` : `${d} ${PART[part]}`;
};

// The next 72 hours from the current hour, in the forecast's local time: index, local time string, model mean.
function hours(fc, nowMs) {
  const h = fc.hourly, off = (fc.utc_offset_seconds || 0) * 1000;
  let i0 = h.time.findIndex((s) => Date.parse(`${s}:00Z`) - off > nowMs - 3600000);
  if (i0 < 0) return [];
  const out = [];
  for (let i = i0; i < Math.min(i0 + 72, h.time.length); i++) {
    const m = (v) => spread(MODELS.map((k) => h[`${v}_${k}`]?.[i]))?.mid ?? null;
    out.push({ i, t: h.time[i], snow: m("snowfall"), temp: m("temperature_2m") });
  }
  return out;
}
// The 12-hour block with the most snow: night (6 PM to 6 AM, named for the evening's day), morning (6 AM to noon) or
// afternoon (noon to 6 PM).
function peak(hs) {
  const blocks = new Map();
  for (const x of hs) {
    const hr = +x.t.slice(11, 13);
    let day = x.t.slice(0, 10), part = hr >= 6 && hr < 12 ? "am" : hr >= 12 && hr < 18 ? "pm" : "night";
    if (hr < 6) { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); day = d.toISOString().slice(0, 10); }
    const k = `${day}|${part}`;
    blocks.set(k, (blocks.get(k) || 0) + (x.snow || 0));
  }
  let top = null;
  for (const [k, v] of blocks) if (!top || v > top.v) top = { k, v };
  if (!top || top.v < 0.5) return null;
  const [day, part] = top.k.split("|");
  return { day, part, v: top.v };
}

// One spot's forecast file ({ fc, aux }) -> the summary text, or null when the file has no usable forecast.
export function summaryText(file, elevFt, nowMs = Date.now()) {
  const fc = reratio(file?.fc);   // the same temperature-based snow ratio as the cards (ratio.js)
  if (!fc?.hourly?.time) return null;
  const s = summarize(fc, nowMs, file.aux);
  const today = s.next[0]?.day;
  if (!today) return null;
  const hs = hours(fc, nowMs);
  const out = [];

  // 1. Snow: the next 24 hours, 3 days and the heaviest 12-hour block; else what the last 3 days brought.
  const a24 = amt(s.h24.range), a72 = inch(s.d3.range?.mid), pk = peak(hs);
  if (a72) {
    const lead = a24 ? `${a24[0].toUpperCase()}${a24.slice(1)} in the next 24 hours` : "Little snow in the next 24 hours";
    const total = a24 && a72 > (inch(s.h24.range?.mid) || 0) ? `, ${a72} over 3 days` : !a24 ? `, ${a72} inch${a72 === 1 ? "" : "es"} over 3 days` : "";
    out.push(`${lead}${total}${pk ? `, most of it ${when(pk.day, pk.part, today)}` : ""}.`);
  } else {
    const past = inch(s.days.reduce((x, d) => x + (d.snow || 0), 0));
    out.push(past ? `No new snow in the next 3 days. The last 3 days brought ${past} inch${past === 1 ? "" : "es"}.` : "No new snow in the next 3 days or the last 3.");
  }

  // 2. Snow quality: the same estimate as the card's tag (totals.js quality()).
  const q = quality(s, elevFt);
  if (q && q[0] !== "old") out.push(`Snow quality estimate: ${QUALITY[q[0]]}.`);

  // 3. The best AM or PM weather window in the next 3 days (best.js weatherScore(), the card's "Best window").
  let top = null;
  const hr = +(hs[0]?.t || "T00").slice(11, 13);   // a half of today that is over is not a window
  for (const d of (wxDays(file.aux) || []).filter((d) => d.day >= today).slice(0, 3)) for (const hf of ["am", "pm"]) {
    if (d.day === today && (hf === "am" ? hr >= 11 : hr >= 16)) continue;
    const sc = weatherScore(d[hf]);
    if (fin(sc) && (!top || sc > top.sc)) top = { sc, day: d.day, hf, w: d[hf] };
  }
  const sky = { fog: "low visibility", wind: "windy", cloud: "cloudy", sun: "good weather", partly: "partly cloudy" }[weatherTag(top?.w)?.[0]];
  if (top && sky) out.push(`Best weather window: ${when(top.day, top.hf, today)}, ${sky}.`);

  // 4. Temperature range and the strongest wind or gust in the next 24 hours.
  const t24 = hs.slice(0, 24).map((x) => x.temp).filter(fin);
  const ah = file.aux?.hourly, j0 = ah?.time ? ah.time.indexOf(hs[0]?.t) : -1;
  const next24 = (v) => (j0 >= 0 ? (ah[v] || []).slice(j0, j0 + 24).filter(fin) : []);
  const w24 = next24("wind_speed_10m"), g24 = next24("wind_gusts_10m");
  const bits = [];
  if (t24.length) { const lo = Math.round(Math.min(...t24)), hi = Math.round(Math.max(...t24)); bits.push(lo === hi ? `near ${lo}°F at mid mountain` : `${lo} to ${hi}°F at mid mountain`); }
  if (w24.length) {
    const w = Math.round(Math.max(...w24)), g = g24.length ? Math.round(Math.max(...g24)) : null;
    bits.push(`wind up to ${w} mph${g && g > w ? `, gusts ${g}` : ""}`);
  }
  if (bits.length) out.push(`Next 24 hours: ${bits.join(", ")}.`);
  return out.join(" ");
}

// Every spot file in wxDir (not index.json or the b_ band files) -> { at, spots }. The spot's elevation comes from
// its file name, wx/<lat>_<lon>_<elev ft>.json (wxstatic.js wxKey()).
export function writeAll(wxDir, nowMs = Date.now()) {
  const spots = {};
  for (const f of readdirSync(wxDir).filter((f) => f.endsWith(".json") && f !== "index.json" && !f.startsWith("b_")).sort()) {
    let d; try { d = JSON.parse(readFileSync(join(wxDir, f), "utf8")); } catch { continue; }
    if (!d?.id) continue;
    const elev = Number(f.replace(/\.json$/, "").split("_")[2]);
    const text = summaryText(d, Number.isFinite(elev) ? elev : null, nowMs);
    if (text) spots[d.id] = { text, cam: false };
  }
  return { at: new Date(nowMs).toISOString(), spots };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [wxDir = "wx", outFile = "summaries.json", nowIso] = process.argv.slice(2);
  const out = writeAll(wxDir, nowIso ? Date.parse(nowIso) : Date.now());
  writeFileSync(outFile, JSON.stringify(out, null, 1) + "\n");
  console.log(`summaries: ${Object.keys(out.spots).length} spots written to ${outFile}`);
}
