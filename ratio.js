// Temperature-based snow ratio (Scott, 2026-12-31; docs/opensnow-compare.md rank 2). Open-Meteo's hourly `snowfall` is
// the frozen precipitation times a fixed 0.7 cm per mm, a 7:1 snow-to-liquid ratio for every storm (Open-Meteo GFS API
// docs). Cold snow is fluffier than that: at Mt Bachelor on 12/30 the snow fell at 16 to 23°F and our 7:1 totals ran at
// about half of OpenSnow's and the OSU snow pillow's.
//
// reratio() turns each model's hourly snowfall back into liquid (÷ 7) and applies a Kuchera-style ratio from that
// model's 2 m temperature at the spot. Kuchera (as printed in Veals et al. 2025, Weather and Forecasting 40):
//   SLR = 12 + 2 × (271.16 − T)  when T > 271.16 K
//   SLR = 12 + (271.16 − T)      when T ≤ 271.16 K
// where T is meant to be the warmest temperature from the surface to 500 hPa. We use the 2 m temperature instead
// (no added Open-Meteo calls), which can run high when warmer air sits aloft, so the ratio is clamped to 7 (never below
// Open-Meteo's own) through 15. Veals et al. found Kuchera biased high in western mountains; the 15 cap (Chief's default, 2026-12-31: 2 m temperature misses warmer air aloft) limits that.
const fin = (x) => typeof x === "number" && Number.isFinite(x);
export const OM_RATIO = 7, RATIO_MIN = 7, RATIO_MAX = 15;
// °F -> snow-to-liquid ratio, clamped. A missing temperature keeps Open-Meteo's 7.
export function snowRatio(tF) {
  if (!fin(tF)) return OM_RATIO;
  const k = (tF - 32) * 5 / 9 + 273.15;
  const r = k > 271.16 ? 12 + 2 * (271.16 - k) : 12 + (271.16 - k);
  return Math.min(RATIO_MAX, Math.max(RATIO_MIN, r));
}
const done = new WeakSet();
// An Open-Meteo multi-model response -> the same response with every snowfall_<model> series re-ratioed by that
// model's temperature_2m_<model> (or plain `snowfall` by `temperature_2m`). Returns a new object; the input is not
// changed. Calling it again on its own output returns that output unchanged.
export function reratio(d) {
  const h = d?.hourly;
  if (!h || done.has(d)) return d;
  const out = { ...h };
  for (const k of Object.keys(h)) {
    if (!/^snowfall(_|$)/.test(k) || !Array.isArray(h[k])) continue;
    const t = h[k.replace(/^snowfall/, "temperature_2m")] || [];
    out[k] = h[k].map((s, i) => (fin(s) ? +(s / OM_RATIO * snowRatio(t[i])).toFixed(3) : s));
  }
  const r = { ...d, hourly: out };
  done.add(r);
  return r;
}
