// Pills and chips (Scott, 2026-12-30): fewer words, more icons and color. Temperature and wind pills are colored by
// fixed bands; every pill also shows its number and an icon, and carries the band in words (aria-label and title), so
// color is never the only signal. Full sentences stay in the summaries; the NWS text stays one tap away.
import { icon } from "./best.js";
const fin = Number.isFinite;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Temperature bands, °F (Default picked 2026-12-30): 20 or colder dark blue, 21 to 32 blue, 33 to 39 light blue,
// 40 or warmer amber, too warm for good snow.
export const TEMP_BANDS = [[20, "t1", "very cold"], [32, "t2", "below freezing"], [39, "t3", "near freezing"], [Infinity, "t4", "too warm for good snow"]];
export const tempBand = (t) => (fin(t) ? TEMP_BANDS.find(([max]) => Math.round(t) <= max) : null);
// Wind bands by gust, else sustained wind, mph: under 20 calm, 20 to 29 breezy, 30 or more strong (the alert color).
export const WIND_BANDS = [[19, "w1", "light"], [29, "w2", "breezy"], [Infinity, "w3", "strong"]];
export const windBand = (wind, gust) => { const v = fin(gust) ? gust : wind; return fin(v) ? WIND_BANDS.find(([max]) => Math.round(v) <= max) : null; };

const pill = (cls, ic, text, label, tip = "") => `<span class="pl ${cls}"${tip ? ` data-tip="${tip}"` : ""} aria-label="${esc(label)}" title="${esc(label)}">${icon(ic)}${text}</span>`;
// t: temperature; pre: "H" or "L" for a high or low; t2: a second value shown as "t/t2" (high/low), colored by t.
export function tempPill(t, { pre = "", t2 = null, tip = "" } = {}) {
  const b = tempBand(t); if (!b) return "";
  const txt = `${pre ? `${pre} ` : ""}${Math.round(t)}°${fin(t2) ? `/${Math.round(t2)}°` : "F"}`;
  return pill(`pl-t ${b[1]}`, "temp", esc(txt), `${pre === "H" ? "High " : pre === "L" ? "Low " : ""}${Math.round(t)}°F${fin(t2) ? `, low ${Math.round(t2)}°F` : ""}, ${b[2]}`, tip);
}
// wind: sustained (a number, or [lo, hi] for a range); gust may be null.
export function windPill(dir, wind, gust, { tip = "" } = {}) {
  const [lo, hi] = Array.isArray(wind) ? wind : [wind, null], top = fin(hi) ? hi : lo;
  const b = windBand(top, gust); if (!b) return "";
  const sp = `${Math.round(lo)}${fin(hi) && hi !== lo ? `–${Math.round(hi)}` : ""}`;
  const txt = `${dir ? `${esc(dir)} ` : ""}${sp}${fin(gust) ? ` G${Math.round(gust)}` : ""}`;
  return pill(`pl-w ${b[1]}`, "wind", txt, `Wind ${dir || ""} ${sp} mph${fin(gust) ? `, gusts ${Math.round(gust)}` : ""}, ${b[2]}`.replace(/\s+/g, " "), tip);
}
export const snowPill = (lo, hi, under = false) => (under ? pill("pl-s", "snow", "&lt;1″", "New snow under 1 inch")
  : fin(hi) ? pill("pl-s", "snow", `${fin(lo) && lo !== hi ? `${lo}–` : ""}${hi}″`, `New snow ${fin(lo) && lo !== hi ? `${lo} to ` : ""}${hi} inches`) : "");
export const visChip = (mi) => (fin(mi) ? pill("pl-c", "eye", `${mi >= 10 ? "10+" : mi} mi`, `Visibility ${mi >= 10 ? "10 or more" : mi} miles`) : "");
export const cloudChip = (pct) => (fin(pct) ? pill("pl-c", "cloud", `${pct}%`, `Cloud cover ${pct}%`) : "");
// Sky word (Open-Meteo's skyWord, or NWS shortForecast) -> an icon chip with the word.
export function skyIcon(w) {
  const s = String(w || "").toLowerCase();
  return /thunder/.test(s) ? "cloud" : /snow|flurr/.test(s) ? "snow" : /rain|drizzle|shower|freezing|sleet/.test(s) ? "drop" : /fog|haze|smoke/.test(s) ? "fog"
    : /partly|mostly sunny|partly cloudy/.test(s) ? "partly" : /cloud|overcast/.test(s) ? "cloud" : /sun|clear/.test(s) ? "sun" : "cloud";
}
export const skyChip = (w) => (w ? `<span class="pl pl-c pl-sky">${icon(skyIcon(w))}${esc(w)}</span>` : "");
