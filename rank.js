// page/rank.js
// "Best places to ski" (Scott, 2026-12-17): resorts and NWAC backcountry zones within about a 150-mile drive (was 180 until 2026-12-19), scored on
// new snow (24 h and 5 day) and, for backcountry only, avalanche danger. Pure scoring is exported for tests.
// Drive distance is estimated as straight-line miles x 1.25 (no routing service); labeled "about" on the page.
// Privacy: the viewer's position is read on a tap only, kept in memory, never stored or sent (same rule as app.js).
export const SEATTLE = { lat: 47.6062, lon: -122.3321, label: "Seattle" };
export const MAX_DRIVE_MI = 150;   // default of the shared Nearby/Best distance filter
export const ROAD_FACTOR = 1.25;
export const DANGER_PENALTY = { 1: 0, 2: 2, 3: 6, 4: 15 };   // inches of "snow score" taken off; 5 Extreme is left out
const NAMES = { 1: "Low", 2: "Moderate", 3: "Considerable", 4: "High", 5: "Extreme" };
const fin = (x) => typeof x === "number" && Number.isFinite(x);
const r1 = (x) => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x));

export function score(c) {
  const h24 = c.h24 ?? 0, d5 = c.d5 ?? 0;
  const snow = h24 + 0.5 * d5;
  if (c.kind !== "backcountry") return { score: snow, out: false };
  if (c.level === 5) return { score: -Infinity, out: true };
  const pen = fin(c.level) && c.level > 0 ? DANGER_PENALTY[c.level] : 4;   // unrated: treat as between Moderate and Considerable
  return { score: snow - pen, out: false };
}
export function reason(c) {
  const parts = [`${r1(c.h24 ?? 0)}″ next 24h`, `${r1(c.d5 ?? 0)}″ in 5 days`];
  if (c.kind === "backcountry") parts.push(fin(c.level) && c.level > 0 ? `avalanche danger ${NAMES[c.level]}` : "avalanche danger not rated");
  else parts.push("patrolled resort");
  parts.push(`about ${Math.round(c.driveMi)} mi drive`);
  return parts.join(" · ");
}
export function rank(cands, top = 5) {
  return cands.filter((c) => c.driveMi <= MAX_DRIVE_MI && fin(c.h24) && fin(c.d5))
    .map((c) => ({ ...c, ...score(c) })).filter((c) => !c.out)
    .sort((a, b) => b.score - a.score).slice(0, top);
}
