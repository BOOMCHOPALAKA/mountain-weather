// Snow surface now (Scott, 2026-12-29): with no new snow due, the quality tag reads the surface from the last 72 hours
// (crusts after a thaw and refreeze, rain on snow, wind-affected, sugary facets in cold clear spells). Saved files only:
// tests/fixtures/wx/surface-*.json (written by make-surface.mjs), so the result is the same on any day.
// Part 1: the model on each file. Part 2: the card at 390 px shows each tag inside the card.
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-surface.mjs
import { readFileSync } from "node:fs";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
import * as T from "../totals.js";
import * as B from "../best.js";
import { TIPS } from "../tips.js";
import { summaryText } from "../scripts/summaries/write.mjs";
import { useOpenMeteo } from "./om-fixtures.mjs";
import { auxUrl } from "../extras.js";
import { omWeight } from "../wxstatic.js";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const NOW = Date.parse("2026-12-29T20:00:00Z"), ELEV = 4152;
const load = (n) => JSON.parse(readFileSync(new URL(`./fixtures/wx/surface-${n}.json`, import.meta.url), "utf8"));
const read = (d) => { const s = T.summarize(d.fc, NOW, d.aux); return { q: T.quality(s, ELEV), c: B.conditions(s, ELEV, 0) }; };
// The live files carry aux from today's midnight only: the same file cut that way.
const today = (d) => { const h = d.aux.hourly, j = h.time.indexOf("2026-12-29T00:00"); return { ...d, aux: { ...d.aux, hourly: Object.fromEntries(Object.entries(h).map(([k, v]) => [k, v.slice(j)])) } }; };

const WANT = {
  "cold-dry": ["facet", "Sugary, faceted snow", "Sugary snow"],
  "warm-wet": ["rainsnow", "Rain on snow", "Wet snow"],
  "rain-crust": ["rcrust", "Rain crust", "Crust"],
  "sun-crust": ["suncrust", "Sun crust on sunny slopes", "Sun crust"],
  "wind": ["wind", "Wind-affected snow", "Wind-affected"],
};
for (const [n, [k, label, cond]] of Object.entries(WANT)) {
  const r = read(load(n));
  ok(r.q?.[0] === k && r.q?.[1] === label && r.c.label === cond, `${n}: tag ${label}, Best ${cond} (${r.q}, ${r.c.label})`);
}
const coldToday = read(today(load("cold-dry"))), sunToday = read(today(load("sun-crust")));
ok(coldToday.q?.[1] === "Cold settled snow", `cold and dry without past cloud reads Cold settled snow, not facets (${coldToday.q})`);
ok(sunToday.q?.[0] !== "suncrust", `clear afternoons need past cloud to call a sun crust (${sunToday.q})`);
const rc = load("rain-crust"), warm = rc.fc.hourly.time.findIndex((t) => t === "2026-12-27T05:00");
ok(rc.fc.hourly.snowfall_ecmwf_ifs[warm] === 0 && rc.fc.hourly.temperature_2m_ecmwf_ifs[warm] >= 34, "the rain-crust file has no snowfall in its warm hours (rain is inferred, not read)");
const govy = JSON.parse(readFileSync(new URL("./fixtures/wx/govy-20261229.json", import.meta.url), "utf8"));
const gs = T.summarize(govy.fc, Date.parse("2026-12-29T16:16:00Z"), govy.aux);
ok(T.quality(gs, ELEV)[1] === "Heavy wet snow", `Govy with snow due still types the new snow (${T.quality(gs, ELEV)})`);
ok(B.surfaceNow?.(gs.past, ELEV, gs.cur)?.[1] === "Soft, thawed snow", `Govy's surface after a thaw with no refreeze reads Soft, thawed snow (${B.surfaceNow?.(gs.past, ELEV, gs.cur)})`);
ok(/rain crust/.test(summaryText(rc, ELEV, NOW) || ""), `the written summary names the rain crust (${summaryText(rc, ELEV, NOW)?.match(/Snow quality[^.]*/)?.[0]})`);
const tq = (k) => TIPS.quality({ dataset: { q: k } });
ok(/estimate/.test(tq("pow")) && /last 3 days/.test(tq("mfcrust")) && /wind/.test(tq("wind")) && /clear/.test(tq("suncrust")) && /crust/.test(TIPS.cond), "the tips say it is an estimate and name the surface inputs");

// The aux request asks for 3 past days (past wind and cloud) at no added weighted calls.
const spot = [{ lat: 45.3058, lon: -121.7433, elev_ft: 4152 }], au = auxUrl(spot), noPast = au.replace("&past_days=3", "");
ok(/[?&]past_days=3(&|$)/.test(au) && omWeight(au) === omWeight(noPast), `aux asks for past_days=3 at the same weight (${omWeight(au)} vs ${omWeight(noPast)})`);

// Part 2.
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });
for (const [n, [k, label]] of Object.entries(WANT)) {
  const body = JSON.stringify(load(n));
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: 45.3058, longitude: -121.7433 }, permissions: ["geolocation"], serviceWorkers: "block" });
  await useOpenMeteo(c);
  await c.route("**/wx/45.3058_-121.7433_4152.json*", (r) => r.fulfill({ status: 200, contentType: "application/json", body }));
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.clock.setFixedTime(new Date(NOW));
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card", { timeout: 60000 });
  await p.fill("#st-q", "Summit Ski"); await p.waitForSelector("#st-res [data-pick]", { timeout: 20000 });
  await p.locator("#st-res [data-pick]", { hasText: "Mid-mountain" }).first().click();
  const card = "#st-view details.st-card";
  await p.waitForSelector(`${card} .st-past`, { timeout: 60000 }); await p.waitForTimeout(1200);
  const r = await p.evaluate((card) => {
    const el = document.querySelector(card), q = el.querySelector(".st-q"), cr = el.getBoundingClientRect(), qr = q?.getBoundingClientRect();
    const pow = [...el.querySelectorAll(".al-pow, .al-windfx")].map((x) => x.textContent).join(" ");
    const bw = (el.innerText.match(/Best window\s+([^\n]+)/) || [])[1] || "";
    return { pow, bw, text: q?.textContent.trim(), cls: q?.className, inside: !!qr && qr.left >= cr.left && qr.right <= cr.right, icon: !!q?.querySelector(".tip-i"), wide: document.documentElement.scrollWidth > innerWidth };
  }, card);
  ok(r.text === label && r.cls?.includes(`q-${k}`) && r.inside && r.icon && !r.wide && !errs.length, `${n} at 390 px: "${label}" tag with its ⓘ, inside the card (${JSON.stringify(r)}${errs.length ? ` errors: ${errs}` : ""})`);
  ok(!/^(Sat|Sun|Mon)\b/.test(r.bw), `${n}: the best window is today or later, never a past day (${r.bw})`);
  if (n === "wind") ok(!/Powder|powder/.test(r.pow) && (/Wind-affected/.test(r.pow) || /Wind-affected/.test(r.text)), `wind: the new snow alert says wind-affected, not powder (${r.pow})`);
  await c.close();
}
await b.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
