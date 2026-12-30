// Pills, not words (Scott, 2026-12-30). Part 1: the temperature and wind bands, NWS parsing and the threshold tips.
// Part 2, at 390 px on the pinned Govy file (current conditions set to 18°F, gusts 31 mph), a saved NWS forecast and a
// level 3 avalanche zone: the snow quality pill and the alert pills share one row of their own, out of the snow line;
// Right now shows sky, temperature and wind pills; More details shows icon and pill rows for now, Today and Tonight,
// with the NWS text one tap away; every colored pill has an icon and its band in words, and keeps 4.5:1 text contrast
// in light and dark mode. No page errors and no sideways scroll.
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-pills.mjs
import { readFileSync } from "node:fs";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const P = await import("../pills.js").catch(() => ({}));
const X = await import("../extras.js");
const { TIPS } = await import("../tips.js");
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };

// Part 1.
const tb = (t) => P.tempBand?.(t)?.[1], wb = (w, g) => P.windBand?.(w, g)?.[1];
ok([[-5, "t1"], [20, "t1"], [21, "t2"], [32, "t2"], [33, "t3"], [39, "t3"], [40, "t4"], [55, "t4"]].every(([t, k]) => tb(t) === k), "temperature bands: 20°F or colder, 21 to 32, 33 to 39, 40 or warmer");
ok([[5, 19, "w1"], [5, 20, "w2"], [5, 29, "w2"], [5, 30, "w3"], [31, null, "w3"], [12, null, "w1"]].every(([w, g, k]) => wb(w, g) === k), "wind bands by gust, else wind: under 20, 20 to 29, 30 or more");
const tp = P.tempPill?.(44) || "", wp = P.windPill?.("SW", [15, 18], 31) || "";
ok(/#i-temp/.test(tp) && /aria-label="44°F, too warm for good snow"/.test(tp) && /#i-wind/.test(wp) && /SW 15–18 G31/.test(wp) && /, strong"/.test(wp), "pills carry an icon, the number and the band in words");
const np = X.nwsParts?.({ shortForecast: "Snow Likely", isDaytime: true, temperature: 23, windSpeed: "15 to 18 mph", detailedForecast: "Snow likely. Cloudy, with a high near 23. Southwest wind 15 to 18 mph, with gusts as high as 31 mph. New snow accumulation of 3 to 5 inches possible." }) || {};
ok(np.sky === "Snow Likely" && np.hl === "H" && np.temp === 23 && np.dir === "SW" && np.wind?.join() === "15,18" && np.gust === 31 && np.snow?.join() === "3,5", `NWS period parsed into pill parts (${JSON.stringify(np)})`);
for (const [k, need] of [["temp", ["20°F", "21 to 32°F", "33 to 39°F", "40°F"]], ["windc", ["20 mph", "20 to 29 mph", "30 mph"]]]) {
  const s = TIPS[k] || "";
  ok(s.length <= 170 && need.every((x) => s.includes(x)) && /forecast model/.test(s), `${k} tip names its thresholds in ${s.length} chars`);
}

// Part 2.
const govy = JSON.parse(readFileSync(new URL("./fixtures/wx/govy-20261229.json", import.meta.url), "utf8"));
Object.assign(govy.aux.current, { temperature_2m: 18, wind_gusts_10m: 31, wind_speed_10m: 14, cloud_cover: 100, visibility: 2253, weather_code: 45 });
const DETAIL = ["Snow likely. Cloudy, with a high near 23. Southwest wind 15 to 18 mph, with gusts as high as 31 mph. New snow accumulation of 3 to 5 inches possible.",
  "Snow. Low around 16. South wind 12 to 15 mph, with gusts as high as 24 mph. New snow accumulation of 3 to 7 inches possible."];
const NWSF = { properties: { periods: [
  { name: "Today", isDaytime: true, temperature: 23, windSpeed: "15 to 18 mph", windDirection: "SW", shortForecast: "Snow Likely", detailedForecast: DETAIL[0] },
  { name: "Tonight", isDaytime: false, temperature: 16, windSpeed: "12 to 15 mph", windDirection: "S", shortForecast: "Snow", detailedForecast: DETAIL[1] }] } };
const LAYER = { features: [{ id: 3032, type: "Feature", geometry: { type: "Polygon", coordinates: [[[-122.2, 45.0], [-121.2, 45.0], [-121.2, 45.7], [-122.2, 45.7], [-122.2, 45.0]]] },
  properties: { name: "Test zone", center: "Test center", danger_level: 3, off_season: false } }] };
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });
for (const scheme of ["light", "dark"]) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, geolocation: { latitude: 45.3058, longitude: -121.7433 }, permissions: ["geolocation"], serviceWorkers: "block" });
  await useOpenMeteo(c);
  await c.route("**/wx/45.3058_-121.7433_4152.json*", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(govy) }));
  await c.route(/api\.weather\.gov\/points/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ properties: { forecast: "https://api.weather.gov/gridpoints/PQR/1,1/forecast" } }) }));
  await c.route(/api\.weather\.gov\/gridpoints/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(NWSF) }));
  await c.route(/api\.avalanche\.org\/v2\/public\/products\/map-layer/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(LAYER) }));
  await c.route(/api\.avalanche\.org\/v2\/public\/product\?/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.clock.setFixedTime(new Date("2026-12-29T16:16:00Z"));
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card", { timeout: 60000 });
  await p.fill("#st-q", "Summit Ski"); await p.waitForSelector("#st-res [data-pick]", { timeout: 20000 });
  await p.locator("#st-res [data-pick]", { hasText: "Mid-mountain" }).first().click();
  const card = "#st-view details.st-card";
  await p.waitForSelector(`${card} .st-alerts .al-avy`, { timeout: 60000 }); await p.waitForTimeout(1200);
  const k = await p.evaluate((card) => {
    const d = document.querySelector(card), row = d.querySelector(".st-alerts"), cr = d.getBoundingClientRect();
    const pills = [...row.children].filter((x) => !x.matches(".st-rowk")), tops = pills.map((x) => { const r = x.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    const lines = (el) => { const r = [...el.getClientRects()]; return r.length; };
    const now = d.querySelector(".st-cnow");
    return { inRow: !!row.querySelector(".st-q") && !!row.querySelector(".al-avy"), qInPast: !!d.querySelector(".st-past .st-q"), first: pills[0]?.classList.contains("st-q"),
      sameLine: Math.abs(tops[0] - tops[1]) <= 2, dump: pills.map((x) => [x.textContent.trim(), Math.round(x.getBoundingClientRect().width), Math.round(x.getBoundingClientRect().top)]), rowW: Math.round(row.getBoundingClientRect().width), oneLine: pills.every((x) => x.getBoundingClientRect().height < 30), inside: pills.every((x) => { const r = x.getBoundingClientRect(); return r.left >= cr.left && r.right <= cr.right; }),
      t: now.querySelector(".pl-t")?.className, tl: now.querySelector(".pl-t")?.getAttribute("aria-label"), w: now.querySelector(".pl-w")?.className, wl: now.querySelector(".pl-w")?.getAttribute("aria-label"),
      sky: now.querySelector(".pl-sky")?.textContent, mph: /mph/.test(now.textContent) };
  }, card);
  ok(k.inRow && !k.qInPast && k.first, `${scheme}: the snow quality pill leads the alert row, out of the snow line`);
  ok(k.sameLine && k.oneLine && k.inside, `${scheme}: quality and avy pills sit on one line, each on a single line inside the card (${JSON.stringify(k.dump)} in ${k.rowW} px)`);
  ok(/t1/.test(k.t) && /18°F, very cold/.test(k.tl) && /w3/.test(k.w) && /gusts 31, strong/.test(k.wl) && k.sky === "Fog" && !k.mph, `${scheme}: Right now shows sky, temperature and wind pills with no words around them (${k.t} "${k.tl}", ${k.w} "${k.wl}")`);
  await p.evaluate((card) => { document.querySelector(card).open = true; }, card); await p.waitForTimeout(300);
  await p.locator(`${card} [data-spot-page]`).click(); await p.waitForSelector("#st-spot:not([hidden]) .st-nwsr", { timeout: 20000 }); await p.waitForTimeout(800);
  const m = await p.evaluate((DETAIL) => {
    const L = (c) => { const m = c.match(/[\d.]+/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
    const box = document.querySelector("#st-spot .st-now"), nl = box.querySelector(".st-now-l");
    const rows = [...box.querySelectorAll(".st-nwsr")].map((r) => ({ name: r.querySelector(".st-nwsn")?.textContent, kinds: [...r.querySelectorAll(".pl")].map((x) => x.className.split(" ")[1] + ":" + x.textContent.trim()) }));
    const det = [...box.querySelectorAll("details.st-nwsd")].map((x) => ({ open: x.open, text: x.querySelector(".st-nws")?.textContent }));
    const bg = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return "rgb(255,255,255)"; };
    const low = [...document.querySelectorAll("#st-spot .pl, #st-view .pl")].filter((x) => x.checkVisibility()).map((x) => { const a = L(getComputedStyle(x).color), z = L(bg(x)); return { t: x.textContent.trim(), r: (Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05), icon: !!x.querySelector(".bi") }; });
    return { tempTip: nl.querySelector(".pl-t")?.dataset.tip, windTip: nl.querySelector(".pl-w")?.dataset.tip, vis: !!nl.querySelector('.pl-c use[href="#i-eye"]'), cloud: !!nl.querySelector('.pl-c use[href="#i-cloud"]'),
      words: /Wind |Vis |Cloud /.test(nl.textContent), rows, det, low: low.filter((x) => x.r < 4.5 || !x.icon), n: low.length, wide: document.documentElement.scrollWidth > innerWidth };
  }, DETAIL);
  ok(m.tempTip === "temp" && m.windTip === "windc" && m.vis && m.cloud && !m.words, `${scheme}: Current conditions is a row of chips: temperature and wind with threshold tips, vis and cloud icons`);
  ok(m.rows.length === 2 && m.rows[0].name === "Today" && m.rows[0].kinds.join() === "pl-c:Snow Likely,pl-t:H 23°F,pl-w:SW 15–18 G31,pl-s:3–5″" && m.rows[1].kinds.join() === "pl-c:Snow,pl-t:L 16°F,pl-w:S 12–15 G24,pl-s:3–7″", `${scheme}: Today and Tonight as icon and pill rows (${JSON.stringify(m.rows)})`);
  ok(m.det.length === 2 && m.det.every((x, i) => !x.open && x.text === DETAIL[i]), `${scheme}: the full NWS text is one tap away for each period`);
  ok(m.n >= 8 && !m.low.length, `${scheme}: all ${m.n} pills have an icon and 4.5:1 text contrast (${JSON.stringify(m.low)})`);
  ok(!m.wide && !errs.length, `${scheme}: no sideways scroll, no page errors (${errs.join("; ")})`);
  await c.close();
}
await b.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
