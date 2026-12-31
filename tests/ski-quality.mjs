// Snow quality from temperature, and readable chart times (Scott, 2026-12-29). Government Camp read "heavy wet snow"
// and Scott asked whether temperature at elevation counts. Part 1: the tag uses the snowfall-weighted temperature at
// the spot's elevation over the hours that snow (dry 28°F and below, dense 28 to 32, wet 32 to 34, rain above), not the
// lowest snow level of the whole 24 h. Part 2: the pinned Govy file at 390 px shows "Heavy wet snow", and every
// "Next 72 hours" chart has hour labels, midnight dividers and a now marker, legible and inside the screen.
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-quality.mjs
import { readFileSync } from "node:fs";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
import * as T from "../totals.js";
import * as B from "../best.js";
import { TIPS } from "../tips.js";
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };

// Part 1. A hand-made response: 48 hours from local midnight, snow 0.3 in/h from 08:00 to 17:00 at temperature tc and
// freezing level fz, then a dry, colder night whose freezing level drops to night ft (the hour the old rule keyed on).
const MODELS = ["ecmwf_ifs", "gfs_seamless", "icon_seamless", "gem_seamless"];
function fc({ tc, fz, night = 3000, rate = 0.3 }) {
  const time = [], hourly = {};
  for (let i = 0; i < 48; i++) time.push(`2026-12-29T${String(i % 24).padStart(2, "0")}:00`.replace("29T", i < 24 ? "29T" : "30T"));
  const snowing = (i) => i >= 8 && i <= 17;
  for (const m of MODELS) {
    hourly[`snowfall_${m}`] = time.map((_, i) => (snowing(i) ? rate : 0));
    hourly[`temperature_2m_${m}`] = time.map((_, i) => (snowing(i) ? tc : tc - 6));
    hourly[`freezing_level_height_${m}`] = time.map((_, i) => (snowing(i) ? fz : i >= 22 ? night : fz - 300));
  }
  return { utc_offset_seconds: 0, hourly: { time, ...hourly } };
}
const NOW = Date.parse("2026-12-29T07:30:00Z"), ELEV = 4152;
const run = (o) => { const s = T.summarize(fc(o), NOW); return { s, q: T.quality(s, ELEV), c: B.conditions(s, ELEV, 0) }; };

const govy = run({ tc: 32.5, fz: 4400, night: 3300 });
ok(Math.abs((govy.s.h24.snowT ?? NaN) - 32.5) < 0.01, `snow-hour temperature is the temperature while it snows (${govy.s.h24.snowT})`);
ok(govy.q[0] === "wet" && govy.q[1] === "Heavy wet snow", `Govy-like 32.5°F snow below a 3,300 ft night freezing level reads Heavy wet snow (${govy.q})`);
ok(govy.c.key === "wet", `Best conditions agree for today (${govy.c.key})`);
const cases = [
  // At 18°F ratio.js makes the same water about 2.4 times deeper (Scott, 2026-12-31), so 0.3 in/h reads Powder day.
  [{ tc: 18, fz: 1500, rate: 0.1 }, "fresh", "Light dry snow"],
  [{ tc: 18, fz: 1500 }, "pow", "Powder day"],
  [{ tc: 25, fz: 2500 }, "fresh", "Fresh snow"],
  [{ tc: 25, fz: 2500, rate: 0.7 }, "pow", "Powder day"],
  [{ tc: 30, fz: 3600 }, "dense", "Dense new snow"],
  [{ tc: 30, fz: 3600, rate: 0.7 }, "dense", "Dense new snow"],
  [{ tc: 33, fz: 4600 }, "wet", "Heavy wet snow"],
  [{ tc: 35, fz: 6000 }, "rain", "Rain at mid mountain"],
  [{ tc: 33, fz: 5400 }, "rain", "Rain at mid mountain"],
];
for (const [o, k, label] of cases) { const r = run(o); ok(r.q[0] === k && r.q[1] === label, `${o.tc}°F, ${o.rate || 0.3} in/h, freezing level ${o.fz} ft gives ${label} (${r.q})`); }
const warmNight = run({ tc: 26, fz: 2600, night: 1200 });
ok(warmNight.q[0] === "fresh", `a cold 26°F snow reads Fresh snow even when the snow level is far below mid (${warmNight.q})`);
const old = T.summarize(fc({ tc: 26, fz: 2600, night: 1200 }), NOW); delete old.h24.snowT; delete old.h24.snowSL;
ok(T.quality(old, ELEV)[0] === "fresh" && T.quality({ ...old, snowLevel: 4000 }, ELEV)[0] === "wet", "a summary without snow-hour temperature falls back to the snow level rule");
ok(B.conditions(run({ tc: 30, fz: 3600 }).s, ELEV, 0).label === "Dense snow", "Best has a Dense snow conditions tag");
const tq = (k, key = "quality") => TIPS[key]({ dataset: { q: k } });
ok(/temperature/.test(tq("pow")) && /28°F/.test(tq("pow")) && /snow level/.test(tq("rain")) && /temperature/.test(TIPS.cond) && /temperature/.test(tq("dense", "condtag")), "the quality, cond and condtag tips say they use temperature, and the rain tip names the snow level");

// Part 2. The pinned Govy file from 2026-12-29 14:38Z, with the clock at 08:16 PT.
const GOVY = readFileSync(new URL("./fixtures/wx/govy-20261229.json", import.meta.url), "utf8");
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: 45.3058, longitude: -121.7433 }, permissions: ["geolocation"], serviceWorkers: "block" });
await useOpenMeteo(c);
await c.route("**/wx/45.3058_-121.7433_4152.json*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: GOVY }));
const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.clock.setFixedTime(new Date("2026-12-29T16:16:00Z"));
await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card", { timeout: 60000 });
await p.fill("#st-q", "Summit Ski"); await p.waitForSelector("#st-res [data-pick]", { timeout: 20000 });
await p.locator("#st-res [data-pick]", { hasText: "Mid-mountain" }).first().click();
const card = "#st-view details.st-card";
await p.waitForSelector(`${card} .st-past`, { timeout: 60000 }); await p.waitForTimeout(1500);
const q = await p.evaluate((card) => document.querySelector(`${card} .st-q`)?.textContent?.trim(), card);
ok(q === "Heavy wet snow", `Govy at 08:16 PT shows Heavy wet snow (${q})`);
await p.evaluate((card) => { document.querySelector(card).open = true; }, card); await p.waitForTimeout(300);
await p.locator(`${card} [data-spot-page]`).click(); await p.waitForSelector("#st-spot:not([hidden]) .sp-chart svg", { timeout: 20000 }); await p.waitForTimeout(1000);
const charts = await p.evaluate(() => [...document.querySelectorAll("#st-spot .sp-charts .sp-chart")].filter((ch) => ch.querySelector("svg")).map((ch) => {
  const svg = ch.querySelector("svg"), r = (e) => e.getBoundingClientRect();
  const hl = [...svg.querySelectorAll(".sp-hl")].map((t) => ({ t: t.textContent, ...r(t).toJSON() }));
  const k = r(svg).width / svg.viewBox.baseVal.width;   // rendered font size = CSS size in viewBox units x the svg scale
  const tx = [...svg.querySelectorAll("text")].map((t) => ({ t: t.textContent, h: parseFloat(getComputedStyle(t).fontSize) * k, l: r(t).left, rt: r(t).right }));
  const overlap = hl.some((a, i) => hl.slice(i + 1).some((z) => a.left < z.right && z.left < a.right));
  return { title: ch.querySelector(".sp-ct")?.firstChild?.textContent.trim(), hl: hl.map((x) => x.t), overlap,
    days: svg.querySelectorAll(".sp-day").length, dayLabels: [...svg.querySelectorAll(".sp-dl")].map((t) => t.textContent),
    now: svg.querySelectorAll(".sp-now").length, nowLabel: svg.querySelector(".sp-nl")?.textContent,
    minH: Math.min(...tx.map((x) => x.h)), out: tx.filter((x) => x.l < 0 || x.rt > innerWidth).map((x) => x.t) };
}));
ok(charts.length === 4, `four charts with an svg (${charts.map((x) => x.title)})`);
for (const ch of charts) {
  ok(ch.hl.length >= 6 && ch.hl.every((t) => /^(6a|12p|6p)$/.test(t)) && !ch.overlap, `${ch.title}: hour labels at 6a, 12p and 6p that do not overlap (${ch.hl.join(" ")})`);
  ok(ch.days >= 2 && ch.dayLabels.length === ch.days && ch.dayLabels.every((t) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(t)), `${ch.title}: a divider and weekday at each midnight (${ch.dayLabels.join(" ")})`);
  ok(ch.now === 1 && ch.nowLabel === "Now", `${ch.title}: one now marker`);
  ok(ch.minH >= 10 && !ch.out.length, `${ch.title}: chart text renders at 10 px or larger and inside the screen (min ${ch.minH.toFixed(1)} px${ch.out.length ? `, out: ${ch.out}` : ""})`);
}
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll at 390 px");
ok(!errs.length, `no page errors (${errs.join("; ")})`);
await b.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
