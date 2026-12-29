// Ski home test at 390px, light and dark: nav, shared distance filter on Nearby and Best, old #all links, Hike.
// Open-Meteo is served from fixtures (see om-fixtures.mjs); OM=live or OM=record to change that.
// Run: PW=/path/to/node_modules/playwright/index.mjs node tests/ski-home.mjs  (BASE defaults to the local preview)
// Every check prints PASS or FAIL and counts (Scott, 2026-12-29: a pass has to mean something), and the exit code is 1 on
// any FAIL.
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const miles = (row) => +(row.match(/\((\d+) mi/) || [])[1];
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8791/";
const SHOTS = process.env.SHOTS || "/tmp/lisa-shots";
const om = [];
const ctx = async (o) => { const c = await b.newContext(o); om.push(await useOpenMeteo(c)); return c; };
const b = await chromium.launch({ channel: "chrome" });
const geo = { geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"] };
const rows = (p) => p.evaluate(() => [...document.querySelectorAll("#st-bestw details.st-card")].map((r) => r.querySelector(".st-name").textContent + " (" + r.querySelector(".st-sub").textContent.replace(/.*about /, "") + ")"));
for (const cs of ["light", "dark"]) {
  const c = await ctx({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: cs, ...geo });
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("[data-sec=best]", { state: "attached", timeout: 40000 }); await p.waitForTimeout(3000);
  const nav = await p.evaluate(() => document.querySelector("#st-nav").innerText.replace(/\n/g, " | ")), mainShown = await p.evaluate(() => getComputedStyle(document.querySelector("#main")).display !== "none");
  ok(nav === "Nearby | Best | Favorites" && !mainShown, `${cs}: nav reads Nearby | Best | Favorites and the hike page is hidden (${nav}, main shown ${mainShown})`);
  const near = {};
  for (const r of ["50", "any", "150"]) { await p.click(`#st-cards [data-range="${r}"]`); await p.waitForTimeout(r === "any" ? 8000 : 800);
    const [w, names, msg] = await p.evaluate(() => [document.documentElement.scrollWidth, [...document.querySelectorAll("#st-cards details")].map((d) => d.querySelector("summary")?.innerText.split("\n")[0]), document.querySelector("#st-cards .muted")?.textContent || ""]);
    near[r] = names.length;
    ok(w <= 390 && (names.length > 0 || /Try a wider distance/.test(msg)), `${cs}: Nearby at ${r} mi fits 390 px and shows cards or the wider-distance hint (${names.length} cards${msg ? `, "${msg}"` : ""})`); }
  ok(near.any >= near["150"] && near["150"] >= near["50"], `${cs}: a wider distance never shows fewer Nearby cards (50: ${near["50"]}, 150: ${near["150"]}, any: ${near.any})`);
  await p.click('#st-cards [data-range="100"]'); await p.waitForTimeout(500);
  await p.screenshot({ path: `${SHOTS}/v8-nearby-${cs}.png` });
  await p.click("[data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(2000);
  const shared = await p.evaluate(() => document.querySelector("[data-range].on")?.textContent);
  ok(shared === "100 mi", `${cs}: Best shows the distance picked on Nearby (${shared})`);
  for (const r of ["50", "100", "150", "200", "any"]) {
    await p.click(`#st-bestw [data-range="${r}"]`); await p.waitForTimeout(r === "any" ? 12000 : 800);
    const w = await p.evaluate(() => document.documentElement.scrollWidth), rs = await rows(p);
    ok(w <= 390 && rs.length <= 5 && (r === "any" || rs.every((x) => miles(x) <= +r)), `${cs}: Best at ${r} mi fits 390 px, at most 5 rows, all within range (${rs.map(miles).join(", ") || "none"})`);
  }
  await p.click('#st-bestw [data-range="150"]'); await p.waitForTimeout(500);
  await p.screenshot({ path: `${SHOTS}/v8-range-${cs}.png` });
  if (cs === "light") {
    await p.click('#st-bestw [data-range="100"]'); await p.reload({ waitUntil: "load" }); await p.waitForSelector("[data-sec=best]", { state: "attached", timeout: 40000 }); await p.waitForTimeout(2000);
    await p.click("[data-sec=best]"); await p.waitForTimeout(1500);
    const kept = await p.evaluate(() => [...document.querySelectorAll("[data-range]")].find((e) => e.classList.contains("on"))?.textContent);
    ok(kept === "100 mi", `the distance survives a reload (${kept})`);
  }
  ok(!errs.length, `${cs}: no page errors (${errs.slice(0, 2).join("; ")})`); await c.close();
}
{ // a saved 180 (old default) migrates to 150
  const c = await ctx({ viewport: { width: 390, height: 844 }, ...geo }); await c.addInitScript(() => localStorage.setItem("mw3:snow-range", JSON.stringify("180")));
  const p = await c.newPage(); await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForTimeout(6000);
  const [on, saved, opts] = await p.evaluate(() => [document.querySelector("#st-cards [data-range].on")?.textContent, localStorage.getItem("mw3:snow-range"), [...document.querySelectorAll("#st-cards [data-range]")].map((e) => e.textContent).join(" / ")]);
  ok(on === "150 mi" && saved === '"150"' && opts === "50 mi / 100 mi / 150 mi / 200 mi / Anywhere", `a saved 180 migrates to 150 (${on}, ${saved}, ${opts})`);
  await c.close();
}
for (const h of ["#all", "#ski/all"]) {
  const c = await ctx({ viewport: { width: 390, height: 844 }, ...geo }); const p = await c.newPage();
  await p.goto(BASE + h, { waitUntil: "load" }); await p.waitForTimeout(8000);
  const [hash, best, title] = await p.evaluate(() => [location.hash, document.querySelector("#totals").classList.contains("page-best"), document.querySelector("#st-bestw .st-h")?.textContent]);
  ok(hash === "#ski" && best && /^Best places/.test(title || ""), `${h} opens Best on #ski (${hash}, ${best}, ${title})`);
  await c.close();
}
const c = await ctx({ viewport: { width: 390, height: 844 } }); const p = await c.newPage();
await p.goto(BASE + "#hike", { waitUntil: "load" }); await p.waitForTimeout(4000);
const [disp, txt] = await p.evaluate(() => [getComputedStyle(document.querySelector("#main")).display, document.querySelector("#main").innerText.trim().length]);
ok(disp !== "none" && txt > 0, `#hike shows the hike page (display ${disp}, ${txt} characters)`);
const tot = om.reduce((a, x) => { for (const k in x) a[k] = (a[k] || 0) + x[k]; return a; }, {});
if (tot.synthetic) console.log(`NOTE: ${tot.synthetic} Open-Meteo responses were SYNTHETIC stand-ins; rankings and amounts are not real forecasts.`);
console.log("open-meteo:", JSON.stringify(tot));
ok(!tot.live, `no live Open-Meteo calls (${tot.live || 0})`);
await b.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
