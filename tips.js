// Tap-to-explain tips (Scott, 2026-12-28): one shared popover for every badge, label and rating that isn't clear at
// a glance. Markup marks a trigger with data-tip="<key>" (and data-tip-level for avalanche danger); all the copy lives
// in TIPS below, one or two plain sentences each. tests/ski-tips.mjs checks every audited badge class against it.
//
// Behavior: a tap or click opens the tip next to the finger, a second tap or a tap outside closes it, only one is open
// at a time, Esc closes it and returns focus, Enter or Space opens it from the keyboard. A tap on a trigger inside a card
// head never opens or closes the card. The popover stays inside the viewport at 390 px.

import { POW_IN } from "./best.js";

// Snow quality and surface tips (Scott, 2026-12-29): one per tag, keyed by the trigger's data-q. Each says what the
// tag means for the skier, then one line on how we estimate it, 2 sentences at most. w names the window: the next
// 24 hrs on a Nearby card's tag, the day shown on a Best card's tag. Thresholds match snowKind() and surfaceNow().
const BASIS = "Based on the last 3 days of snowfall and temperature here.";
export const QUALITY_TIP = {
  pow: (w) => `${POW_IN}″ or more of cold, dry new snow is due ${w}. We estimate it from the forecast snowfall and the temperature here while it snows, 28°F or colder.`,
  fresh: (w) => `1 to ${POW_IN}″ of dry new snow is due ${w}. We estimate it from the forecast snowfall and the temperature here while it snows, 28°F or colder.`,
  light: (w) => `Very light, dry new snow is due ${w}, under ${POW_IN}″. We estimate it from the temperature here while it snows, 20°F or colder.`,
  dense: (w) => `New snow due ${w} will be heavier and slower than powder. We estimate it from the temperature here while it snows, 28 to 32°F.`,
  wet: (w) => `Heavy, wet new snow is due ${w}. We estimate it from the temperature here while it snows, just above freezing at 32 to 34°F.`,
  rain: (w) => `Rain is likely at this elevation ${w}, not snow. We estimate it from the temperature here and the forecast snow level.`,
  wind: () => "Recent snow has likely been packed or blown around by wind. Based on 2″ or more of dry snow in the last 3 days, then 3 or more hours of 15 mph wind.",
  recent: () => `Snow from the last few days is settling, with little new due. ${BASIS}`,
  rcrust: () => "Expect a hard crust where rain fell on the snow and then froze. Based on the last 3 days of temperature, snowfall and snow level here.",
  mfcrust: () => "Expect a crust where the snow thawed and then refroze. Based on the last 3 days of temperature here, above 33°F and then 28°F or colder.",
  crust: () => "Expect a crust from a thaw, or rain, then a refreeze. Based on the last 3 days of temperature, snowfall and snow level here.",
  suncrust: () => "Sunny slopes likely have a crust from melting in the sun and freezing at night. Based on clear afternoons and cold nights here in the last 3 days.",
  soft: () => "The snow likely thawed and has not refrozen, so expect it soft. Based on the last 3 days of temperature here.",
  facet: () => "Expect loose, sugary snow after cold, clear nights. Based on 3 or more clear nights below 28°F here, with under 1″ of new snow.",
  cold: () => "Old snow that has stayed cold, likely firm and settled. Based on every hour of the last 3 days staying below 28°F here.",
  old: () => `No new snow, so expect packed old snow. ${BASIS}`,
  packed: () => `No new snow, so expect packed old snow. ${BASIS}`,
  wetsurf: () => "The surface is likely wet and heavy now. Based on the temperature here, 33°F or warmer now or for the last 3 hours.",
  rainsnow: () => "Rain is falling on the snow, so expect a wet, heavy surface. Based on the current weather and the temperature here.",
  icy: () => "Likely icy after a thaw and a hard freeze. Based on recent highs above 34°F and a freezing level below this spot.",
};
const qtip = (w) => (el) => (QUALITY_TIP[el?.dataset?.q] || (() => `Our estimate of the snow ${w}. ${BASIS}`))(w);

// Avalanche danger tips quote the Travel Advice column of the North American Public Avalanche Danger Scale word for word
// (safety copy: no wording of our own). Source, checked 2026-12-28: avalanche.org's scale graphic,
// https://avalanche.org/wp-content/uploads/2022/11/North-American-Public-Avalanche-Danger-Scale.png
// (on https://avalanche.org/avalanche-encyclopedia/danger-scale/), matching Parks Canada's text copy of the scale.
// Level 0 is the app's own line for a missing rating, not scale text.
export const DANGER_TIP = {
  0: "No avalanche danger rating is published here for this day.",
  1: "Low (1): Generally safe avalanche conditions. Watch for unstable snow on isolated terrain features.",
  2: "Moderate (2): Heightened avalanche conditions on specific terrain features. Evaluate snow and terrain carefully; identify features of concern.",
  3: "Considerable (3): Dangerous avalanche conditions. Careful snowpack evaluation, cautious route-finding, and conservative decision-making essential.",
  4: "High (4): Very dangerous avalanche conditions. Travel in avalanche terrain not recommended.",
  5: "Extreme (5): Extraordinarily dangerous avalanche conditions. Avoid all avalanche terrain.",
};
const avy = (el) => DANGER_TIP[+(el?.dataset?.tipLevel) || 0] || DANGER_TIP[0];

export const TIPS = {
  // Ratings (totals.js ratings(); keep in step with it and with rankBy() in best.js)
  overall: "Overall blends the snow, weather and conditions scores, a third each, on a 1 to 5 scale. It is a model estimate for the day named, and backcountry spots lose points for avalanche danger.",
  snow: "Snow rates the day's new snow, averaged across 4 models, plus a quarter of the 5-day total. 1 is under half an inch and 5 is 10 inches or more.",
  weather: "Weather rates visibility, clear sky and light wind for the morning or afternoon, weighted 50, 30 and 20 percent. Higher means clearer and calmer.",
  cond: "How good the snow should be, from fresh powder (high) to crust or rain (low). We estimate it from forecast snow and temperature here, or the last 3 days of weather.",
  // Avalanche danger badges: the text depends on the level.
  avy,
  // Closed card
  now: "Right now is the forecast model's estimate for mid mountain, not a station reading. G is the wind gust speed in mph.",
  asof: "The local time at the spot for these current conditions. Main places refresh about every hour and other ski areas about every 6 hours.",
  past24: "New snow in the last 24 hours, averaged across 4 weather models (ECMWF, GFS, ICON and GEM). It is a model estimate, so a resort's report can differ.",
  next24: "New snow forecast for the next 24 hours, averaged across the same 4 models.",
  quality: qtip("in the next 24 hrs"),
  pow: "A powder alert shows when the 4 models average 6 inches or more of new snow in the last 24 hours or the next 24 hours.",
  windfx: "6 inches or more of dry snow fell in the last 24 hours, then the wind blew 15 mph or more for 3 hours. We estimate it is packed or drifted.",
  storm: "A storm alert shows when the 4 models average 18 inches or more of snow over the next 3 days.",
  rain: "The forecast snow level sits above this spot's mid elevation, so the next 24 hours of precipitation likely falls as rain there.",
  wind: "Gusts at mid mountain are 45 mph or more right now, from the forecast model's current conditions.",
  tmrw: "Tomorrow's snow (4-model average), the high and low at mid mountain, and which half of the day looks clearer.",
  week: "Total new snow forecast for the next 7 days, averaged across 4 models. The smaller range runs from the driest model to the snowiest.",
  updated: "When this spot's forecast was last built. It refreshes about every hour for main places and every 6 hours for other ski areas; \"older than usual\" means over 3 hours.",
  // Open card
  outlook: "Each day shows the 4-model average snow, the high and low at mid mountain, and whether AM or PM looks clearer. The sky and AM or PM cover the first 4 days only.",
  new24: "The lowest and highest of 4 models for new snow in the next 24 hours. The card's snow row shows their average.",
  snow3: "New snow forecast for the next 3 days, averaged across 4 models. The line under it runs from the lowest model to the highest.",
  tempnow: "The forecast model's current temperature at this spot's mid elevation, not a station reading.",
  windnow: "The forecast model's current wind at mid mountain: direction, speed and gusts (G), in mph.",
  window: "The clearest morning or afternoon in the next 3 days, scored on visibility, clear sky and light wind.",
  // Best
  condtag: qtip("on the day shown"),
  skytag: "The forecast sky, visibility and wind for the rest of this morning or this afternoon. Based on the hourly model forecast here.",
  // Spot page
  temp: "Mid-mountain temperature from the forecast model. Dark blue 20°F or colder, blue 21 to 32°F, light blue 33 to 39°F, amber 40°F or warmer (too warm for good snow).",
  windc: "Mid-mountain wind and gusts (G) from the forecast model, colored by gusts, else wind. Gray under 20 mph, amber 20 to 29 mph, red 30 mph or more.",
  bands: "Each band is forecast at its middle elevation. In NWAC zones the bands match NWAC's lower, middle and upper bands and show NWAC's danger rating for each.",
  freeair: "The model's wind at the nearest pressure level, up off the terrain. It is not wind measured on the slope.",
  last3: "Each past day shows its new snow, SL (snow level) and FL (the freezing level's low to high) in feet, then the high and low temperature.",
};

export const tipText = (key, el) => {
  const t = TIPS[key];
  return typeof t === "function" ? t(el) : t || "";
};

const TIP_ID = "ww-tip";
let tip = null, cur = null, ptrX = null, memo = null, inited = false;

// The info icon (Scott, 2026-12-28): every tip shows a small circled "i" right after its label, added here and nowhere
// else, so no tip can ship without it. It sits inside the trigger, so tapping the icon or the label opens the tip. Its
// 44 px tap area is a hit test in the click handler (nearIcon), so it moves no layout and never covers another trigger
// or button: what is under the finger wins, and only a tap on plain card space within 22 px of an icon goes to it. The icon goes before the trigger's first
// block child (a rating's reason line, Best's "Next 24h"), else at the end, and is glued to the word before it so it
// never drops to a line of its own.
const ICON = '<svg viewBox="0 0 16 16" width="14" height="14" focusable="false"><circle cx="8" cy="8" r="6.9" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="4.9" r="1" fill="currentColor"/><rect x="7.3" y="6.9" width="1.4" height="5" rx=".7" fill="currentColor"/></svg>';
function addIcon(el) {
  const i = document.createElement("span");
  i.className = "tip-i"; i.setAttribute("aria-hidden", "true"); i.innerHTML = ICON;
  // A pill (.pl) is inline-flex, so its children read as blocks; its icon always goes at the end.
  const block = el.classList.contains("pl") ? null : [...el.children].find((k) => /^(block|flex|grid|list-item|table)$/.test(getComputedStyle(k).display));
  el.insertBefore(i, block || null);
  // Glue: the last word of the text right before the icon goes into a no-wrap span with it.
  const prev = i.previousSibling, m = prev?.nodeType === 3 && /\S+\s*$/.exec(prev.data);
  if (!m) return;
  const g = document.createElement("span");
  g.className = "tip-g";
  const word = prev.data.slice(0, m.index).trim() ? prev.splitText(m.index) : prev;
  el.insertBefore(g, word);
  word.data = word.data.trimEnd();
  g.append(word, i);
}
// Make every [data-tip] in root a keyboard-reachable button with its icon. Idempotent; runs again after each redraw,
// and puts the icon back when something rewrites a trigger's text (the Updated ticker does).
export function decorate(root) {
  for (const el of root.querySelectorAll("[data-tip]")) {
    if (!el.classList.contains("has-tip")) {
      el.classList.add("has-tip");
      if (el.tagName !== "BUTTON") { el.setAttribute("role", "button"); el.tabIndex = 0; }
      el.setAttribute("aria-expanded", "false");
    }
    if (!el.querySelector(".tip-i")) addIcon(el);
  }
}
function place() {
  if (!cur || !tip) return;
  const r = cur.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight, pad = 8;
  tip.style.maxWidth = `${Math.min(300, vw - pad * 2)}px`;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  const x = r.left + (ptrX ?? r.width / 2);
  tip.style.left = `${Math.round(Math.max(pad, Math.min(vw - w - pad, x - w / 2)))}px`;
  const below = r.bottom + pad, above = r.top - h - pad;
  tip.style.top = `${Math.round(below + h <= vh - pad || above < pad ? below : above)}px`;
}
export function closeTip({ focus = false } = {}) {
  if (!cur) return;
  const el = cur;
  el.setAttribute("aria-expanded", "false");
  el.removeAttribute("aria-describedby");
  tip.hidden = true;
  cur = null; memo = null;
  if (focus && el.isConnected) el.focus();
}
function openTip(el, clientX) {
  if (cur && cur !== el) closeTip();
  cur = el;
  const r = el.getBoundingClientRect();
  ptrX = Number.isFinite(clientX) ? Math.max(0, Math.min(r.width, clientX - r.left)) : null;
  tip.textContent = tipText(el.dataset.tip, el);
  tip.hidden = false;
  el.setAttribute("aria-expanded", "true");
  el.setAttribute("aria-describedby", TIP_ID);
  // Where the trigger sits, so a redraw that replaces it moves the tip to its replacement.
  const card = el.closest("[data-id]"), all = [...(card || document).querySelectorAll(`[data-tip="${CSS.escape(el.dataset.tip)}"]`)];
  memo = { id: card?.dataset.id ?? null, host: (card || el).parentElement?.closest("[id]")?.id ?? null, key: el.dataset.tip, n: all.indexOf(el) };
  place();
}
const trigger = (t) => t?.closest?.("[data-tip]");
const HIT = 22;   // half of the 44 px tap area around each icon
const INTERACTIVE = "a, button, input, select, textarea, [role=button], [role=tab], .ww-tip";
function nearIcon(x, y, target) {
  if (!Number.isFinite(x) || target?.closest?.(INTERACTIVE)) return null;
  let best = null, bd = Infinity;
  for (const i of document.querySelectorAll(".tip-i")) {
    const r = i.getBoundingClientRect();
    if (!r.width) continue;
    const dx = Math.abs(x - (r.left + r.width / 2)), dy = Math.abs(y - (r.top + r.height / 2));
    if (dx <= HIT && dy <= HIT && dx + dy < bd) { bd = dx + dy; best = i; }
  }
  return best ? trigger(best) : null;
}

export function initTips(root) {
  decorate(root);
  new MutationObserver(() => {
    decorate(root);
    if (cur && !cur.isConnected && memo) {
      const host = (memo.host && document.getElementById(memo.host)) || document;
      const scope = memo.id == null ? host : host.querySelector(`[data-id="${CSS.escape(memo.id)}"]`);
      const next = scope?.querySelectorAll(`[data-tip="${CSS.escape(memo.key)}"]`)[memo.n];
      if (next) { cur = next; next.setAttribute("aria-expanded", "true"); next.setAttribute("aria-describedby", TIP_ID); place(); }
      else closeTip();
    }
  }).observe(root, { childList: true, subtree: true });
  if (inited) return;
  inited = true;
  tip = document.createElement("div");
  tip.id = TIP_ID; tip.className = "ww-tip"; tip.setAttribute("role", "tooltip"); tip.hidden = true;
  document.body.append(tip);
  // Capture phase, so a trigger inside a card's <summary> never toggles the card and no other handler sees the tap.
  document.addEventListener("click", (e) => {
    const el = trigger(e.target) || (e.detail ? nearIcon(e.clientX, e.clientY, e.target) : null);
    if (el) {
      e.preventDefault(); e.stopPropagation();
      if (el === cur) closeTip(); else openTip(el, e.detail === 0 || !el.contains(e.target) ? NaN : e.clientX);
      return;
    }
    if (cur && !tip.contains(e.target)) closeTip();
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && cur) { e.preventDefault(); closeTip({ focus: true }); return; }
    const el = trigger(e.target);
    if (el && el.tagName !== "BUTTON" && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault(); e.stopPropagation();
      if (el === cur) closeTip(); else openTip(el, NaN);
    }
  }, true);
  window.addEventListener("scroll", place, { passive: true, capture: true });
  window.addEventListener("resize", place);
}
