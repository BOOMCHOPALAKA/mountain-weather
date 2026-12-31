// Rating reasons and the snow label (Scott, 2026-12-27, msg 8060): "Fresh since yesterday" read oddly and "Overall 2/5"
// said nothing. Every rating shows a 2 to 4 word reason from what drove it, and names the day when it is not today; the
// snow line reads "Last 24 hrs x″" (NOW; LATER has what comes next). Part 1, reasons on hand-made inputs. Part 2, page at 390 px.
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-reasons.mjs
import { existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import * as T from "../totals.js";
// A namespace import, so the page checks still run (and fail) on code that has no reasons().
const reasons = T.reasons || (() => ({ snow: "", weather: "", cond: "", overall: "" }));
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const words = (t) => t.split(/[\s,]+/).filter(Boolean).length;

// Part 1.
const pow = reasons({ amt: 12, d5: 14, w: { vis: 16, cloud: 10, wind: 5 }, cond: { key: "pow" }, pen: 0 });
ok(pow.overall === "deep snow, sunny" && pow.weather === "sunny, calm" && pow.cond === "fresh powder", `deep, clear, calm day (${JSON.stringify(pow)})`);
const meh = reasons({ amt: 1, d5: 2, w: { vis: 10, cloud: 90, wind: 30 }, cond: { key: "fresh" }, pen: 0 });
ok(meh.overall === "light snow, windy" && meh.weather === "windy, cloudy" && meh.snow === "light snow", `light snow and wind (${JSON.stringify(meh)})`);
const more = reasons({ amt: 0.2, d5: 9, w: { vis: 0.5, cloud: 100, wind: 5 }, cond: { key: "packed" }, pen: 0 });
ok(more.snow === "no snow, more coming" && more.weather === "low visibility", `storm later in the 5 days and fog (${JSON.stringify(more)})`);
const bc = reasons({ amt: 4, d5: 6, w: { vis: 10, cloud: 50, wind: 15 }, cond: { key: "fresh" }, pen: 6, lvl: 3 });
// The avalanche level is its own pill (Scott, 2026-12-30: each fact once), so reasons name it only when unrated.
ok(bc.overall === "moderate snow, some sun" && !/avy/.test(JSON.stringify(bc)), `backcountry reasons leave the rated avalanche level to its pill (${JSON.stringify(bc)})`);
// 10 to 24 mph wind under any sky reads "light wind", so the weather reason never shrinks to one word (2026-12-31).
const lw = [10, 50, 90].map((cloud) => reasons({ amt: 4, d5: 6, w: { vis: 10, cloud, wind: 15 }, cond: { key: "fresh" }, pen: 0 }).weather);
ok(lw.join("|") === "sunny, light wind|some sun, light wind|cloudy, light wind" && lw.every((x) => words(x) >= 2 && words(x) <= 4), `10 to 24 mph wind keeps a 2 to 4 word weather reason (${lw.join(" | ")})`);
const unr = reasons({ amt: 4, d5: 6, w: { vis: 10, cloud: 50, wind: 15 }, cond: { key: "fresh" }, pen: 4, lvl: null });
ok(unr.overall === "avy unrated, moderate snow", `an unrated backcountry spot says so (${JSON.stringify(unr)})`);
const none = reasons({ amt: null, d5: null, w: null, cond: null, pen: 0 });
ok(Object.values(none).every((t) => t && words(t) >= 2 && words(t) <= 4), `missing data still gives a short reason (${JSON.stringify(none)})`);
ok([pow, meh, more, bc].flatMap(Object.values).every((t) => words(t) >= 2 && words(t) <= 4), "every reason is 2 to 4 words");

// Part 2.
if (!existsSync("wx/index.json") || !readdirSync("wx").some((f) => f.startsWith("b_"))) execFileSync("node", ["scripts/wx/build.mjs", "wx"], { env: { ...process.env, OM_SYNTH: "1" } });
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"], serviceWorkers: "block" });
await useOpenMeteo(c);
const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card .st-stack", { timeout: 40000 }); await p.waitForTimeout(2500);
const closed = await p.evaluate(() => [...document.querySelectorAll("details.st-card")].filter((d) => d.offsetParent).map((d) => {
  const o = d.querySelector(".st-ovr"), why = o?.nextElementSibling;
  return { o: o?.textContent || "", why: why?.classList.contains("st-why") ? why.textContent : "", past: d.querySelector(".st-past")?.textContent || "", text: d.innerText }; }));
ok(closed.length > 0 && closed.every((x) => /^Overall( for \w+)? [1-5]\/5$/.test(x.o) && !x.why),
  `every closed card's header has the Overall pill and no reason line (Scott, 2026-12-30) (${closed.slice(0, 2).map((x) => `${x.o} ${x.why}`).join(" | ")})`);
const target = await p.evaluate(async () => (await import("./best.js")).targetDay());
ok(closed.every((x) => (target === 0 ? !/ for /.test(x.o) : / for tomorrow /.test(x.o))), `the Overall names the day it rates when not today (target day ${target}: ${closed[0]?.o})`);
// NOW / LATER (Scott, 2026-12-31): NOW's snow line is the last 24 hrs only; LATER carries what comes next.
ok(closed.every((x) => /^Last 24 hrs [\d.<]+″$/.test(x.past.trim())), `NOW's snow line reads Last 24 hrs only (${closed[0]?.past})`);
await p.locator("#st-cards details.st-card").first().locator("summary .st-name").click(); await p.waitForTimeout(1200);
const open = await p.evaluate(() => [...document.querySelector("#st-cards details.st-card[open]").querySelectorAll(".st-rate")].map((r) => ({ t: r.querySelector("b")?.textContent, score: r.childNodes[1]?.textContent.trim(), why: r.querySelector(".st-why")?.textContent || "" })));
ok(open.length === 3 && open.map((r) => r.t).join() === "Snow,Weather,Conditions" && open.every((r) => /^([1-5]\/5|–)$/.test(r.score) && words(r.why) >= 2 && words(r.why) <= 4),
  `the open card's three ratings each have a 2 to 4 word reason (${open.map((r) => `${r.t} ${r.score} ${r.why}`).join(" | ")})`);
// No card label says "since yesterday", on any tab.
const allText = [];
for (const t of ["near", "best", "favs"]) { await p.click(`#st-nav [data-sec=${t}]`); await p.waitForTimeout(t === "best" ? 2000 : 800); allText.push(await p.evaluate(() => document.querySelector("#ski, main, body").innerText)); }
ok(!allText.some((t) => /since yesterday/i.test(t)), "no label anywhere says \"since yesterday\"");
// Layout at 390 px: badges on one line inside their card, no horizontal overflow.
await p.click("#st-nav [data-sec=near]"); await p.waitForTimeout(800);
const lay = await p.evaluate(() => {
  const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); const tops = []; for (const x of r.getClientRects()) if (x.width > 0 && !tops.some((t) => Math.abs(t - x.top) < 4)) tops.push(x.top); return tops.length; };
  const bad = [...document.querySelectorAll(".st-q, .st-alert, .st-ovr, .bt, .pill")].filter((el) => el.offsetParent && el.textContent.trim()).filter((el) => { const cr = (el.closest(".st-card") || document.body).getBoundingClientRect(), r = el.getBoundingClientRect(); return lines(el) > 1 || r.right > cr.right + 0.5; }).map((el) => el.textContent.trim());
  return { bad, sw: document.documentElement.scrollWidth, vw: innerWidth };
});
ok(lay.bad.length === 0 && lay.sw <= lay.vw, `390 px: no badge wraps or overflows, page ${lay.sw} px wide (${lay.bad.join(" | ")})`);
ok(errs.length === 0, `no page errors (${errs.join(" | ")})`);
await b.close();
console.log(`\n${passes} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
