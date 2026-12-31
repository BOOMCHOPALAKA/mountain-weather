// Weekly snow total (plan item (e)) and 7-day outlook (plan item (d)), Scott 2026-12-27. No added Open-Meteo calls:
// both come from summarize() and wxDays() on data the app already fetches.
// Part 1, numbers: a hand-made forecast file gives exact totals, daily highs and lows, and AM/PM picks.
// Part 2, page at 390 px on offline files: every Nearby card shows the 7-day total and 7 daily bars; the open card shows
// 7 outlook columns that fit the width. Run from the repo root:
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-outlook.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { summarize, weekSnow, outlook } from "../totals.js";
import { wxDays } from "../best.js";
import { wxKey, fromPlace } from "../wxstatic.js";
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };

// Part 1. Pacific spot, now = Thu 2026-12-24 08:30 local; file from Mon 12-21 00:00 for 11 days.
const MODELS = ["ecmwf_ifs", "gfs_seamless", "icon_seamless", "gem_seamless"], OFF = -8 * 3600, NOW = Date.parse("2026-12-24T16:30:00Z");
const times = [...Array(11 * 24).keys()].map((i) => new Date(Date.parse("2026-12-21T00:00:00Z") + i * 3600000).toISOString().slice(0, 16));
const hourly = { time: times };
// Model k snows 0.1 * (k + 1) in an hour every hour on 12-25 and 12-28; temperature = 20 + hour of day / 2.
MODELS.forEach((m, k) => {
  hourly[`snowfall_${m}`] = times.map((t) => (t.startsWith("2026-12-25") || t.startsWith("2026-12-28") ? 0.1 * (k + 1) : 0));
  hourly[`temperature_2m_${m}`] = times.map((t) => 20 + +t.slice(11, 13) / 2);
  hourly[`freezing_level_height_${m}`] = times.map(() => 1000);
});
const fc = { utc_offset_seconds: OFF, hourly };
const s = summarize(fc, NOW), w = weekSnow(s);
// Per model, 2 days x 24 h x 0.1(k+1) at Open-Meteo's 7:1, re-ratioed by the hour's temperature (ratio.js, Scott
// 2026-12-31): day = sum over hours of 0.1(k+1) x snowRatio(20 + h/2) / 7.
const { snowRatio, OM_RATIO } = await import("../ratio.js");
const dayK = (k) => [...Array(24).keys()].reduce((a, h) => a + +(0.1 * (k + 1) / OM_RATIO * snowRatio(20 + h / 2)).toFixed(3), 0);
const perK = [0, 1, 2, 3].map((k) => 2 * dayK(k)), wantW = { total: Math.round(perK.reduce((a, b) => a + b) / 4), lo: Math.round(perK[0]), hi: Math.round(perK[3]) };
const wantDay = Math.round([0, 1, 2, 3].reduce((a, k) => a + dayK(k), 0) / 4 * 10) / 10;
ok(w.total === wantW.total && w.lo === wantW.lo && w.hi === wantW.hi && wantW.total > 12, `7-day total is the model mean, with the lowest to highest model (${JSON.stringify({ total: w.total, lo: w.lo, hi: w.hi })})`);
ok(w.days.length === 7 && w.days[0].day === "2026-12-24" && w.days.map((d) => Math.round(d.snow * 10) / 10).join(",") === `0,${wantDay},0,0,${wantDay},0,0`, `7 daily bars from today (${w.days.map((d) => d.day.slice(5) + ":" + d.snow).join(" ")})`);
// Aux covers 4 days (12-24..12-27): AM clear and calm on 12-24, PM clear on 12-25, AM foggy and PM cloudy on 12-26.
const auxT = times.filter((t) => t < "2026-12-28");
const am = (t) => +t.slice(11, 13) < 12;
const aux = { hourly: { time: auxT,
  visibility: auxT.map((t) => (t.startsWith("2026-12-26") && am(t) ? 500 : 16000)),
  cloud_cover: auxT.map((t) => (t.startsWith("2026-12-24") ? (am(t) ? 5 : 90) : t.startsWith("2026-12-25") ? (am(t) ? 90 : 5) : 80)),
  wind_speed_10m: auxT.map(() => 8) } };
const o = outlook(s, wxDays(aux));
ok(o.length === 7 && o[0].hi === 32 && o[0].lo === 20, `daily high and low are the model-mean temperature over the whole day (${o[0].hi}/${o[0].lo})`);
ok(o.slice(0, 4).map((d) => d.half).join(",") === "am,pm,pm,am" && o[0].sky === "sun" && o[2].sky === "cloud", `AM/PM picks the clearer half where aux covers the day (${o.slice(0, 4).map((d) => `${d.half}:${d.sky}`).join(" ")})`);
ok(o.slice(4).every((d) => d.half === null && d.sky === null), "days past the 4-day aux forecast show no AM/PM or sky");

// Part 2. Offline forecast files, as ski-v3 makes them.
if (!existsSync("wx/index.json") || !readdirSync("wx").some((f) => f.startsWith("b_"))) execFileSync("node", ["scripts/wx/build.mjs", "wx"], { env: { ...process.env, OM_SYNTH: "1" } });
const places = JSON.parse(readFileSync("places.json", "utf8")); const list = Array.isArray(places) ? places : places.places;
const alp = fromPlace(list.find((p) => p.id === "res_alpental"));
const file = JSON.parse(readFileSync(`wx/${wxKey(alp)}.json`, "utf8"));
const want = weekSnow(summarize(file.fc));
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/", SHOTS = process.env.SHOTS || "";
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"], serviceWorkers: "block" });
await useOpenMeteo(c);
const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card .st-brief", { timeout: 40000 }); await p.waitForTimeout(2500);
const rows = await p.evaluate(() => [...document.querySelectorAll("#st-cards details.st-card")].map((d) => ({ id: d.dataset.id, v: d.querySelector(".st-wk-v")?.textContent, bars: d.querySelectorAll(".st-wk-b").length })));
ok(rows.length > 0 && rows.every((r) => r.v && r.bars === 7), `every Nearby card shows a 7-day total and 7 bars (${JSON.stringify(rows.slice(0, 3))})`);
const a = rows.find((r) => r.id === "res_alpental");
ok(a?.v === `${want.total}″`, `Alpental's total matches its forecast file (${a?.v} vs ${want.total}″)`);
if (SHOTS) { await p.evaluate(() => scrollTo(0, document.querySelector("#st-cards details.st-card").getBoundingClientRect().top + scrollY - 200)); await p.screenshot({ path: `${SHOTS}/closed.png` }); }
await p.locator('#st-cards details.st-card[data-id="res_alpental"] summary .st-name').click(); await p.waitForTimeout(1200);
const op = await p.evaluate(() => { const d = document.querySelector('#st-cards details.st-card[data-id="res_alpental"]'), g = d.querySelector(".st-7d-g");
  return g ? { n: g.children.length, first: g.querySelector(".st-7d-d")?.textContent, fit: g.scrollWidth <= g.clientWidth + 1, minW: Math.min(...[...g.children].map((x) => x.getBoundingClientRect().width)),
    cols: [...g.children].map((x) => x.innerText.replace(/\n+/g, " ")) } : null; });
ok(op?.n === 7 && op.first === "Today", `the open card shows 7 outlook columns from Today (${JSON.stringify(op?.cols)})`);
ok(op?.fit && op.minW >= 40, `the outlook fits 390 px with no overflow, each column at least 40 px (min ${Math.round(op?.minW)} px)`);
if (SHOTS) { await p.evaluate(() => scrollTo(0, document.querySelector('#st-cards details.st-card[open]').getBoundingClientRect().top + scrollY - 200)); await p.screenshot({ path: `${SHOTS}/open.png` }); }
ok(errs.length === 0, `no page errors (${errs.join(" | ")})`);
await b.close();
console.log(`\n${passes} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
