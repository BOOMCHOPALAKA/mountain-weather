// Each fact once on a card (Scott, 2026-12-30: the Hood Canal Best card showed avy 3 three times and wind-affected
// twice). On the pinned wind-affected Govy file with a level 3 avalanche zone, at 390 px: the header is name, sub line
// and the Overall pill, with no reason line; Best adds no tag row (no surface, sky or avalanche tag); the avalanche
// level, "wind-affected" and the 24 h amounts each show once per closed card; today's half-day sky reads "This morning"
// or "This afternoon", never "AM" or "PM"; the open card has no Overall, temperature or wind repeat.
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-once.mjs
import { readFileSync } from "node:fs";
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const WIND = readFileSync(new URL("./fixtures/wx/surface-wind.json", import.meta.url), "utf8");
const LAYER = { features: [{ id: 3032, type: "Feature", geometry: { type: "Polygon", coordinates: [[[-122.2, 45.0], [-121.2, 45.0], [-121.2, 45.7], [-122.2, 45.7], [-122.2, 45.0]]] },
  properties: { name: "Test zone", center: "Test center", danger_level: 3, off_season: false } }] };
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: 45.3058, longitude: -121.7433 }, permissions: ["geolocation"], serviceWorkers: "block" });
await useOpenMeteo(c);
await c.route("**/wx/45.3058_-121.7433_4152.json*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: WIND }));
await c.route(/api\.avalanche\.org\/v2\/public\/products\/map-layer/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(LAYER) }));
await c.route(/api\.avalanche\.org\/v2\/public\/product\?/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.clock.setFixedTime(new Date("2026-12-29T20:00:00Z"));
await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card", { timeout: 60000 });
await p.fill("#st-q", "Summit Ski"); await p.waitForSelector("#st-res [data-pick]", { timeout: 20000 });
await p.locator("#st-res [data-pick]", { hasText: "Mid-mountain" }).first().click();
const card = "#st-view details.st-card";
await p.waitForSelector(`${card} .st-alerts .al-avy`, { timeout: 60000 }); await p.waitForTimeout(1200);
const count = (t, re) => (t.match(re) || []).length;
const v = await p.evaluate((card) => { const d = document.querySelector(card); return { text: d.querySelector("summary").innerText, why: !!d.querySelector(".st-ovw"), sub: d.querySelector(".st-hmain").innerText.split("\n").filter(Boolean) }; }, card);
ok(!v.why && v.sub.length === 3 && /^Overall/.test(v.sub[2]), `the header is the name, the sub line and the Overall pill (${JSON.stringify(v.sub)})`);
const AVY = /Avy \d|\b\d ?(Low|Moderate|Considerable|High|Extreme)\b|avy \d/g;
ok(count(v.text, AVY) === 1, `the avalanche level shows once (${count(v.text, AVY)})`);
ok(count(v.text, /wind-affected/gi) === 1, `wind-affected shows once (${count(v.text, /wind-affected/gi)})`);
const rowk = await p.evaluate((card) => { const l = document.querySelector(`${card} .st-past`), r = l?.nextElementSibling; return { k: l ? getComputedStyle(l, "::before").content : null, row: r?.className, kids: [...(r?.children || [])].map((x) => x.className.split(" ")[0]) }; }, card);
ok(rowk.k === '"Snow"' && rowk.row === "st-alerts" && rowk.kids.includes("st-q") && rowk.kids.includes("st-alert"), `the snow block is labeled Snow, with the quality and alert pills right under its amounts (${JSON.stringify(rowk)})`);
const amt = v.text.match(/Last 24 hrs\s*([\d.]+)″/)?.[1];
ok(amt && count(v.text, new RegExp(`${amt.replace(".", "\\.")}″`, "g")) === 1, `the last 24 h amount shows once (${amt}″)`);
await p.evaluate((card) => { document.querySelector(card).open = true; }, card); await p.waitForTimeout(400);
const o = await p.evaluate((card) => { const d = document.querySelector(card); return { rates: d.querySelector(".st-rates")?.innerText || "", facts: [...d.querySelectorAll(".st-fact .st-fk")].map((x) => x.textContent) }; }, card);
ok(!/Overall/.test(o.rates) && !o.facts.some((f) => /Temp now|Wind now|New snow 24h/.test(f)), `the open card repeats neither Overall nor the temperature, wind or 24 h amount (${o.facts.join(", ")})`);
await p.click("#st-nav [data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(2500);
const best = await p.evaluate(() => [...document.querySelectorAll("#st-bestw details.st-card")].map((d) => { const t = d.querySelector("summary").innerText;
  return { id: d.dataset.id, tags: d.querySelectorAll(".bt, .bavy").length, ampm: /\b(Today|Tomorrow) (AM|PM)\b/.test(t), avy: (t.match(/Avy \d|\b\d ?(Low|Moderate|Considerable|High|Extreme)\b|avy \d/g) || []).length, why: !!d.querySelector(".st-ovw"),
    later: d.querySelector(".st-later > b")?.textContent || null }; }));
ok(best.length > 0 && best.every((x) => !x.tags && !x.ampm && !x.why), `Best cards have no tag row, no "AM"/"PM" label and no reason line (${best.length} cards)`);
ok(best.every((x) => x.avy <= 1), `each Best card shows its avalanche level at most once (${best.map((x) => x.avy).join(",")})`);
ok(best.every((x) => x.later === null || /^This (morning|afternoon)$/.test(x.later)), `today's half-day sky is labeled in plain words (${[...new Set(best.map((x) => x.later))].join(", ")})`);
ok(!errs.length && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no page errors, no sideways scroll (${errs.join("; ")})`);
await b.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
