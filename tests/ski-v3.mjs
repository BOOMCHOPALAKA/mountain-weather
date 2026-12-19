// Ski home v3 checks at 390px, light and dark, on Open-Meteo fixtures (om-fixtures.mjs; OM=live to change):
// fixed nav on every view, one shared spot card in every list, Best cards open, the spot page and its URL,
// searched places (Paradise and 2 others) load a forecast, and a 429 shows the limit message without blanking others.
// Run: PW=/path/to/node_modules/playwright/index.mjs node tests/ski-v3.mjs
import { useOpenMeteo } from "./om-fixtures.mjs";
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8791/", SHOTS = process.env.SHOTS || "/tmp/lisa-shots";
const b = await chromium.launch({ channel: "chrome" });
const geo = { geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"] };
let fails = 0; const om = [];
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"} ${msg}`); if (!cond) fails++; };
// Every list item must be the shared card; Best has no row component of its own.
const lists = (p) => p.evaluate(() => {
  const out = {};
  for (const sel of ["#st-cards", "#st-favs", "#st-view", "#st-bestw .bl"]) {
    const el = document.querySelector(sel); if (!el) continue;
    const items = sel.endsWith(".bl") ? [...el.children].map((li) => li.firstElementChild) : [...el.querySelectorAll(":scope > details, :scope > article, :scope > .card:not(.st-start)")];
    out[sel] = { n: items.length, bad: items.filter((x) => !x?.matches("details.st-card")).length };
  }
  out.brow = document.querySelectorAll(".brow").length; return out;
});
const navTop = (p) => p.evaluate(() => { const n = document.querySelector("#st-nav"); const r = n.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), text: n.innerText.replace(/\n/g, " | ") }; });
for (const cs of ["light", "dark"]) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: cs, ...geo });
  om.push(await useOpenMeteo(c));
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-nav [data-sec=best]", { timeout: 40000 }); await p.waitForTimeout(3000);
  let L = await lists(p); ok(L["#st-cards"].n > 0 && L["#st-cards"].bad === 0, `${cs} Nearby uses the shared card (${JSON.stringify(L["#st-cards"])})`);
  await p.mouse.wheel(0, 1500); await p.waitForTimeout(300);
  let n = await navTop(p); ok(n.top <= 1 && n.h > 20, `${cs} nav stays at the top after scrolling on Nearby (${JSON.stringify(n)})`);
  await p.click("#st-nav [data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(1500);
  L = await lists(p); ok(L["#st-bestw .bl"].n === 5 && L["#st-bestw .bl"].bad === 0 && L.brow === 0, `${cs} Best uses the shared card (${JSON.stringify(L)})`);
  ok(await p.locator("[data-sec-back]").count() === 0, `${cs} no Back button on Best`);
  n = await navTop(p); ok(n.top >= 0 && n.top < 400 && n.text.includes("Nearby"), `${cs} nav shown on Best (${JSON.stringify(n)})`);
  await p.mouse.wheel(0, 1500); await p.waitForTimeout(300); n = await navTop(p); ok(n.top <= 1, `${cs} nav stays at the top after scrolling on Best`); await p.mouse.wheel(0, -5000); await p.waitForTimeout(300);
  const first = p.locator("#st-bestw details.st-card").first();
  await first.locator("summary").click(); await p.waitForTimeout(800);
  ok(await first.evaluate((d) => d.open && !!d.querySelector(".st-rows, .st-sum, .muted")), `${cs} tapping a Best card opens it`);
  if (cs === "light") await p.screenshot({ path: `${SHOTS}/v9-best-open-${cs}.png` });
  await first.locator("[data-spot-page]").click(); await p.waitForTimeout(2500);
  const pg = await p.evaluate(() => ({ hash: location.hash, shown: !document.querySelector("#st-spot").hidden, charts: document.querySelectorAll("#st-spot .sp-chart svg").length, models: document.querySelectorAll("#st-spot .sp-models tbody tr").length, title: document.querySelector("#st-spot h2")?.textContent, w: document.documentElement.scrollWidth }));
  ok(pg.hash.startsWith("#ski/spot/") && pg.shown && pg.charts === 4 && pg.models >= 7 && pg.w === 390, `${cs} spot page opens with its own URL, 4 charts and the model table (${JSON.stringify(pg)})`);
  await p.mouse.wheel(0, 1200); await p.waitForTimeout(300);
  n = await navTop(p); ok(n.top <= 1, `${cs} nav stays on the spot page`);
  await p.mouse.wheel(0, -5000); await p.waitForTimeout(300);
  await p.screenshot({ path: `${SHOTS}/v9-spot-${cs}.png` });
  await p.screenshot({ path: `${SHOTS}/v9-spot-full-${cs}.png`, fullPage: true });
  await p.goBack(); await p.waitForTimeout(800);
  ok(await p.evaluate(() => location.hash === "#ski" && document.querySelector("#st-spot").hidden), `${cs} browser Back closes the spot page`);
  await p.goForward(); await p.waitForTimeout(800);
  ok(await p.evaluate(() => location.hash.startsWith("#ski/spot/") && !document.querySelector("#st-spot").hidden), `${cs} Forward reopens it`);
  await p.reload({ waitUntil: "load" }); await p.waitForTimeout(5000);
  ok(await p.evaluate(() => location.hash.startsWith("#ski/spot/") && !document.querySelector("#st-spot").hidden && document.querySelectorAll("#st-spot .sp-chart").length === 4), `${cs} the spot URL survives a reload`);
  ok(errs.length === 0, `${cs} no page errors ${errs.slice(0, 2).join(" | ")}`);
  await c.close();
}
// Searched places: Paradise plus 2 other non-resort places get a forecast card; then a forced 429 on one.
{
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); om.push(await useOpenMeteo(c));
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForTimeout(2000);
  for (const [q, want] of [["Paradise", "Paradise & Longmire"], ["Harts Pass", ""], ["Leavenworth", "Washington"]]) {
    await p.fill("#st-q", q); await p.waitForTimeout(1500);
    const res = p.locator("#st-res [data-pick]", { hasText: want || q }).first();
    const label = await res.innerText().catch(() => "(none)");
    await res.click(); await p.waitForTimeout(2500);
    if (q === "Paradise") ok(/^Paradise\b/.test(label) && /5,400 ft/.test(label), `Paradise search leads with Paradise, 5,400 ft (${label.replace(/\n/g, " ")})`);
    const card = await p.evaluate(() => { const d = document.querySelector("#st-view details.st-card"); return d ? { name: d.querySelector(".st-name").textContent, sub: d.querySelector(".st-sub").textContent, ok: !!d.querySelector(".st-rows"), text: d.innerText.slice(0, 160).replace(/\n/g, " / ") } : null; });
    ok(card?.ok, `search "${q}" -> ${label.replace(/\n/g, " ")} -> card has a forecast (${JSON.stringify(card)})`);
  }
  await p.screenshot({ path: `${SHOTS}/v9-search.png` });
  await c.close();
}
{
  const c = await b.newContext({ viewport: { width: 390, height: 844 } });
  om.push(await useOpenMeteo(c));
  // Registered after the fixtures, so it wins for Leavenworth's forecast (Playwright tries the newest route first).
  await c.route(/open-meteo\.com\//, (r) => (/latitude=47\.5962/.test(r.request().url()) && r.request().url().includes("snowfall") ? r.fulfill({ status: 429, body: "{}" }) : r.fallback()));
  const p = await c.newPage();
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForTimeout(1500);
  for (const q of ["Paradise", "Leavenworth"]) { await p.fill("#st-q", q); await p.waitForTimeout(1500); await p.locator("#st-res [data-pick]", { hasText: q === "Paradise" ? "Paradise & Longmire" : "Washington" }).first().click(); await p.waitForTimeout(6500); }
  const cards = await p.evaluate(() => [...document.querySelectorAll("#st-view details.st-card")].map((d) => [d.querySelector(".st-name").textContent, d.querySelector(".st-rows") ? "forecast" : d.innerText.split("\n").pop()]));
  ok(cards.some(([, t]) => /limit reached/.test(t)) && cards.some(([, t]) => t === "forecast"), `429 on one searched spot shows the limit message and the other card still loads (${JSON.stringify(cards)})`);
  await c.close();
}
const tot = om.reduce((a, x) => { for (const k in x) a[k] = (a[k] || 0) + x[k]; return a; }, {});
if (tot.synthetic) console.log(`NOTE: ${tot.synthetic} Open-Meteo responses were SYNTHETIC stand-ins (no recording for that request); amounts are not real forecasts.`);
console.log("open-meteo:", JSON.stringify(tot), "fails:", fails);
await b.close(); process.exit(fails ? 1 : 0);
