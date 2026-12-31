// Closed and open card content (Scott, 2026-12-27). Closed card, top to bottom: current conditions with an "as of" time,
// new snow in the last 24 h, alerts, tomorrow, the week. One Overall rating on the closed card, all three on the open
// card. All from files the app already loads, so no added Open-Meteo calls.
// Part 1, numbers on hand-made data. Part 2, page at 390 px on offline files. Run from the repo root:
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-cards.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { summarize, alerts, ratings, asOf } from "../totals.js";
import { nowFacts } from "../extras.js";
import { wxKey, fromPlace } from "../wxstatic.js";
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };

// Part 1. now = Thu 2026-12-24 08:30 Pacific. Model k snows 0.1 * (k + 1) an hour on 12-23 (the past 24 h covers
// 12-23 08:00 to 12-24 08:00, so 16 snowy hours) and nothing after.
const MODELS = ["ecmwf_ifs", "gfs_seamless", "icon_seamless", "gem_seamless"], NOW = Date.parse("2026-12-24T16:30:00Z");
const times = [...Array(11 * 24).keys()].map((i) => new Date(Date.parse("2026-12-21T00:00:00Z") + i * 3600000).toISOString().slice(0, 16));
const mk = (rate) => { const hourly = { time: times };
  MODELS.forEach((m, k) => {
    hourly[`snowfall_${m}`] = times.map((t) => (t.startsWith("2026-12-23") ? rate * (k + 1) : 0));
    hourly[`temperature_2m_${m}`] = times.map(() => 34);   // 34°F keeps ratio.js at Open-Meteo's 7:1, so the inches stay exact
    hourly[`freezing_level_height_${m}`] = times.map(() => 600);
  });
  return summarize({ utc_offset_seconds: -8 * 3600, hourly }, NOW); };
const s = mk(0.1);
// 16 h x 0.1(k+1): 1.6, 3.2, 4.8, 6.4; mean 4.
ok(Math.abs(s.p24.range.mid - 4) < 1e-9, `last 24 h snow is the model mean of the 24 h before now (${s.p24.range.mid})`);
ok(alerts({ sum: s }).length === 0, "4 in. in the last 24 h raises no powder alert");
const big = mk(0.2);   // mean 8 in.
ok(alerts({ sum: big })[0]?.[0] === "pow" && /8″ in the last 24 h/.test(alerts({ sum: big })[0][1]), `8 in. in the last 24 h raises a powder alert (${JSON.stringify(alerts({ sum: big }))})`);
ok(alerts({ sum: s, avy: { level: 3, offSeason: false } })[0]?.[0] === "avy" && alerts({ sum: s, avy: { level: 3, offSeason: true } }).length === 0, "avalanche danger 3 or more raises an alert, except off season");
ok(alerts({ sum: s, now: { gust: 52 } }).some(([k]) => k === "wind") && !alerts({ sum: s, now: { gust: 30 } }).some(([k]) => k === "wind"), "gusts of 45 mph or more raise a wind alert");
ok(asOf("2026-12-24T08:15", "2026-12-24") === "as of 8:15 AM" && asOf("2026-12-23T15:00", "2026-12-24") === "as of Wed 3:00 PM", `as-of time is local, with the weekday when not today (${asOf("2026-12-23T15:00", "2026-12-24")})`);
const wxd = [{ day: "2026-12-24", am: { cloud: 5, vis: 16, wind: 5 }, pm: { cloud: 5, vis: 16, wind: 5 } }];
const r = ratings({ sum: s, wxd }, 3000, 0, { half: "am" });
ok(r && [r.snow, r.weather, r.cond, r.overall].every((x) => Number.isInteger(x) && x >= 1 && x <= 5), `ratings are whole numbers 1 to 5 (${JSON.stringify(r)})`);
const rbc = ratings({ sum: s, wxd, avy: { level: 4 } }, 3000, 0, { half: "am", backcountry: true });
ok(rbc.overall < r.overall, `backcountry at danger 4 rates lower overall (${rbc.overall} vs ${r.overall})`);

// Part 2. Offline forecast files, as ski-v3 makes them.
if (!existsSync("wx/index.json") || !readdirSync("wx").some((f) => f.startsWith("b_"))) execFileSync("node", ["scripts/wx/build.mjs", "wx"], { env: { ...process.env, OM_SYNTH: "1" } });
const places = JSON.parse(readFileSync("places.json", "utf8")); const list = Array.isArray(places) ? places : places.places;
const alp = fromPlace(list.find((p) => p.id === "res_alpental"));
const file = JSON.parse(readFileSync(`wx/${wxKey(alp)}.json`, "utf8"));
const wantPast = summarize(file.fc).p24?.range?.mid, wantNow = nowFacts(file.aux?.current);
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/", SHOTS = process.env.SHOTS || "";
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"], serviceWorkers: "block" });
await useOpenMeteo(c);
const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card .st-stack", { timeout: 40000 }); await p.waitForTimeout(2500);
const rows = await p.evaluate(() => [...document.querySelectorAll("#st-cards details.st-card")].map((d) => {
  const st = d.querySelector(".st-stack"); const kids = st ? [...st.children].map((x) => x.className.split(" ")[0]) : [];
  const now = [...(st?.querySelector(".st-sect-n")?.children || [])].map((x) => x.className.split(" ")[0]), later = st?.querySelector(".st-sect-l .st-sh")?.textContent.replace(/\s+/g, "") || "";
  return { id: d.dataset.id, kids, now, later, asof: d.querySelector(".st-asof")?.textContent || "", past: d.querySelector(".st-past")?.textContent || "", ovr: d.querySelector(".st-ovr")?.textContent || "" }; }));
// NOW / LATER (Scott, 2026-12-31): a NOW section (current conditions, last 24 h, pills), a LATER section, then the week.
const order = ["st-cnow", "st-past", "st-alerts"];
ok(rows.length > 0 && rows.every((x) => x.kids.join() === "st-sect,st-sect,st-week" && x.now[0] === "st-sh" && x.now[1] === "st-cnow" && x.now.includes("st-past")
  && x.now.filter((y) => order.includes(y)).join() === order.filter((y) => x.now.includes(y)).join() && /^Later(Thisafternoon|Tomorrow)$/.test(x.later)),
  `every closed card is NOW (now, last 24 h, pills), LATER (labeled), then the week (${JSON.stringify(rows[0] && [rows[0].kids, rows[0].now, rows[0].later])})`);
ok(rows.every((x) => /^as of /.test(x.asof)), `every closed card shows current conditions with an as-of time (${rows.slice(0, 3).map((x) => x.asof).join(" | ")})`);
ok(rows.every((x) => /^Overall( for \w+)? [1-5]\/5$/.test(x.ovr)), `every closed card shows one Overall rating (${rows.slice(0, 3).map((x) => x.ovr).join(" | ")})`);
const a = rows.find((x) => x.id === "res_alpental");
const half = (x) => (!(x >= 0.05) ? "0" : x < 0.25 ? "<0.5" : String(Math.round(x * 2) / 2));
ok(a && a.past.startsWith(`Last 24 hrs ${half(wantPast)}″`) && a.asof === asOf(wantNow?.time, summarize(file.fc).next[0].day), `Alpental's last 24 h and as-of time match its file (${a?.past} · ${a?.asof})`);
if (SHOTS) { await p.evaluate(() => scrollTo(0, document.querySelector("#st-cards details.st-card").getBoundingClientRect().top + scrollY - 120)); await p.screenshot({ path: `${SHOTS}/closed.png` }); }
await p.locator('#st-cards details.st-card[data-id="res_alpental"] summary .st-name').click(); await p.waitForTimeout(1200);
const op = await p.evaluate(() => { const d = document.querySelector('#st-cards details.st-card[data-id="res_alpental"]');
  return { rates: d.querySelector(".st-rates")?.innerText.replace(/\n+/g, " ") || "", ovr: d.querySelectorAll(".st-ovr").length }; });
// Overall is the header pill only (Scott, 2026-12-30: each fact once).
ok(/Snow [1-5–]\/?5? .*Weather [1-5]\/5 .*Conditions [1-5]\/5/.test(op.rates) && !/Overall/.test(op.rates), `the open card shows Snow, Weather and Conditions, and Overall only in the header (${op.rates})`);
if (SHOTS) { await p.evaluate(() => scrollTo(0, document.querySelector('#st-cards details.st-card[open]').getBoundingClientRect().top + scrollY - 120)); await p.screenshot({ path: `${SHOTS}/open.png` }); }
ok(errs.length === 0, `no page errors (${errs.join(" | ")})`);
await b.close();
console.log(`\n${passes} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
