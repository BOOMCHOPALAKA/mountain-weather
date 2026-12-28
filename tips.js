// Tap-to-explain tips (Scott, 2026-12-28): one shared popover for every badge, label and rating that isn't clear at
// a glance. Markup marks a trigger with data-tip="<key>" (and data-tip-level for avalanche danger); all the copy lives
// in TIPS below, one or two plain sentences each. tests/ski-tips.mjs checks every audited badge class against it.
//
// Behavior: a tap or click opens the tip next to the finger, a second tap or a tap outside closes it, only one is open
// at a time, Esc closes it and returns focus, Enter or Space opens it from the keyboard. A tap on a trigger inside a card
// head never opens or closes the card. The popover stays inside the viewport at 390 px.

// Avalanche travel advice, North American Public Avalanche Danger Scale, from avalanche.org's page for each level
// (checked 2026-12-28): https://avalanche.org/avalanche-encyclopedia/human/resources/north-american-public-avalanche-danger-scale/
export const DANGER_TIP = {
  0: "No avalanche danger rating is published here for this day. Read the avalanche center's full forecast before going into avalanche terrain.",
  1: "Low (1) on the North American avalanche danger scale. Low is not zero: watch for signs of unstable snow and stay careful around terrain traps.",
  2: "Moderate (2) on the North American avalanche danger scale. Avalanche conditions are heightened on specific terrain features, so read the full forecast.",
  3: "Considerable (3) on the North American avalanche danger scale. Human-triggered avalanches are likely and many slopes should be avoided.",
  4: "High (4) on the North American avalanche danger scale. Avalanche terrain should be avoided; keep to very mellow slopes or dense trees with nothing steep above.",
  5: "Extreme (5) on the North American avalanche danger scale. All avalanche terrain should be avoided.",
};
const avy = (el) => DANGER_TIP[+(el?.dataset?.tipLevel) || 0] || DANGER_TIP[0];

export const TIPS = {
  // Ratings (totals.js ratings(); keep in step with it and with rankBy() in best.js)
  overall: "Overall blends the snow, weather and conditions scores, a third each, on a 1 to 5 scale. It is a model estimate for the day named, and backcountry spots lose points for avalanche danger.",
  snow: "Snow rates the day's new snow, averaged across 4 models, plus a quarter of the 5-day total. 1 is under half an inch and 5 is 10 inches or more.",
  weather: "Weather rates visibility, clear sky and light wind for the morning or afternoon, weighted 50, 30 and 20 percent. Higher means clearer and calmer.",
  cond: "Conditions is a guess at snow quality from new snow, the snow level and recent thaws. Fresh powder rates high, and icy snow or rain rates low.",
  // Avalanche danger badges: the text depends on the level.
  avy,
  // Closed card
  now: "Right now is the forecast model's estimate for mid mountain, not a station reading. G is the wind gust speed in mph.",
  asof: "The local time at the spot for these current conditions. Main places refresh about every hour and other ski areas about every 6 hours.",
  past24: "New snow in the last 24 hours, averaged across 4 weather models (ECMWF, GFS, ICON and GEM). It is a model estimate, so a resort's report can differ.",
  next24: "New snow forecast for the next 24 hours, averaged across the same 4 models.",
  quality: "A guess at snow quality from the next 24 hours of snow and the snow level against this spot's mid elevation. It is a model estimate, not an observed report.",
  pow: "A powder alert shows when the 4 models average 6 inches or more of new snow in the last 24 hours or the next 24 hours.",
  storm: "A storm alert shows when the 4 models average 18 inches or more of snow over the next 3 days.",
  rain: "The forecast snow level sits above this spot's mid elevation, so the next 24 hours of precipitation likely falls as rain there.",
  wind: "Gusts at mid mountain are 45 mph or more right now, from the forecast model's current conditions.",
  tmrw: "Tomorrow's snow (4-model average), the high and low at mid mountain, and which half of the day looks clearer.",
  week: "Total new snow forecast for the next 7 days, averaged across 4 models. The smaller range runs from the driest model to the snowiest.",
  updated: "When this spot's forecast was last built. It refreshes about every hour for main places and every 6 hours for other ski areas; \"older than usual\" means over 3 hours.",
  // Open card
  outlook: "Each day shows the 4-model average snow, the high and low at mid mountain, and whether AM or PM looks clearer. The sky and AM or PM cover the first 4 days only.",
  new24: "New snow forecast for the next 24 hours, averaged across 4 models. The line under it runs from the lowest model to the highest.",
  snow3: "New snow forecast for the next 3 days, averaged across 4 models. The line under it runs from the lowest model to the highest.",
  tempnow: "The forecast model's current temperature at this spot's mid elevation, not a station reading.",
  windnow: "The forecast model's current wind at mid mountain: direction, speed and gusts (G), in mph.",
  window: "The clearest morning or afternoon in the next 3 days, scored on visibility, clear sky and light wind.",
  // Best
  bigsnow: "New snow for the time shown, averaged across 4 models: the next 24 hours for today, the whole day for tomorrow.",
  condtag: "Estimated snow quality for the day shown, from new snow, the snow level and recent thaws. \"est.\" marks it as a model estimate.",
  skytag: "The visibility, cloud and wind forecast for the morning or afternoon shown.",
  // Spot page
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

// Make every [data-tip] in root a keyboard-reachable button. Idempotent; runs again after each redraw.
export function decorate(root) {
  for (const el of root.querySelectorAll("[data-tip]:not(.has-tip)")) {
    el.classList.add("has-tip");
    if (el.tagName !== "BUTTON") { el.setAttribute("role", "button"); el.tabIndex = 0; }
    el.setAttribute("aria-expanded", "false");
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
    const el = trigger(e.target);
    if (el) {
      e.preventDefault(); e.stopPropagation();
      if (el === cur) closeTip(); else openTip(el, e.detail === 0 ? NaN : e.clientX);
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
