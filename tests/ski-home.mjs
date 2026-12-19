// Ski home test at 390px, light and dark: nav, shared distance filter on Nearby and Best, old #all links, Hike.
// Open-Meteo is served from fixtures (see om-fixtures.mjs); OM=live or OM=record to change that.
// Run: PW=/path/to/node_modules/playwright/index.mjs node tests/ski-home.mjs  (BASE defaults to the local preview)
import { useOpenMeteo } from "./om-fixtures.mjs";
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
  console.log(cs, "nav:", await p.evaluate(() => document.querySelector("#st-nav").innerText.replace(/\n/g, " | ")), "mainShown:", await p.evaluate(() => getComputedStyle(document.querySelector("#main")).display !== "none"));
  for (const r of ["50", "any", "150"]) { await p.click(`#st-cards [data-range="${r}"]`); await p.waitForTimeout(r === "any" ? 8000 : 800);
    console.log(cs, "NEARBY", r, await p.evaluate(() => [document.documentElement.scrollWidth, [...document.querySelectorAll("#st-cards details")].map((d) => d.querySelector("summary")?.innerText.split("\n")[0]).join(", "), document.querySelector("#st-cards .muted")?.textContent || ""])); }
  await p.click('#st-cards [data-range="100"]'); await p.waitForTimeout(500);
  await p.screenshot({ path: `${SHOTS}/v8-nearby-${cs}.png` });
  await p.click("[data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(2000);
  console.log(cs, "best shows shared:", await p.evaluate(() => document.querySelector("[data-range].on")?.textContent));
  for (const r of ["50", "100", "150", "200", "any"]) {
    await p.click(`#st-bestw [data-range="${r}"]`); await p.waitForTimeout(r === "any" ? 12000 : 800);
    console.log(cs, r, await p.evaluate(() => document.documentElement.scrollWidth), cs === "light" ? JSON.stringify(await rows(p)) : `${(await rows(p)).length} rows`);
  }
  await p.click('#st-bestw [data-range="150"]'); await p.waitForTimeout(500);
  await p.screenshot({ path: `${SHOTS}/v8-range-${cs}.png` });
  if (cs === "light") {
    await p.click('#st-bestw [data-range="100"]'); await p.reload({ waitUntil: "load" }); await p.waitForSelector("[data-sec=best]", { state: "attached", timeout: 40000 }); await p.waitForTimeout(2000);
    await p.click("[data-sec=best]"); await p.waitForTimeout(1500);
    console.log("range after reload:", await p.evaluate(() => [...document.querySelectorAll("[data-range]")].find((e) => e.classList.contains("on"))?.textContent));
  }
  console.log(cs, "errors", errs.length, errs.slice(0, 2)); await c.close();
}
{ // a saved 180 (old default) migrates to 150
  const c = await ctx({ viewport: { width: 390, height: 844 }, ...geo }); await c.addInitScript(() => localStorage.setItem("mw3:snow-range", JSON.stringify("180")));
  const p = await c.newPage(); await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForTimeout(6000);
  console.log("migrate 180 ->", await p.evaluate(() => [document.querySelector("#st-cards [data-range].on")?.textContent, localStorage.getItem("mw3:snow-range"), [...document.querySelectorAll("#st-cards [data-range]")].map((e) => e.textContent).join(" / ")]));
  await c.close();
}
for (const h of ["#all", "#ski/all"]) {
  const c = await ctx({ viewport: { width: 390, height: 844 }, ...geo }); const p = await c.newPage();
  await p.goto(BASE + h, { waitUntil: "load" }); await p.waitForTimeout(8000);
  console.log(h, "->", await p.evaluate(() => [location.hash, document.querySelector("#totals").classList.contains("page-best"), document.querySelector("#st-bestw .st-h")?.textContent]));
  await c.close();
}
const c = await ctx({ viewport: { width: 390, height: 844 } }); const p = await c.newPage();
await p.goto(BASE + "#hike", { waitUntil: "load" }); await p.waitForTimeout(4000);
console.log("hike mainShown:", await p.evaluate(() => [getComputedStyle(document.querySelector("#main")).display, document.querySelector("#main").innerText.slice(0, 60)]));
const tot = om.reduce((a, x) => { for (const k in x) a[k] = (a[k] || 0) + x[k]; return a; }, {});
if (tot.synthetic) console.log(`NOTE: ${tot.synthetic} Open-Meteo responses were SYNTHETIC stand-ins; rankings and amounts are not real forecasts.`);
console.log("open-meteo:", JSON.stringify(om.reduce((a, x) => { for (const k in x) a[k] = (a[k] || 0) + x[k]; return a; }, {})));
await b.close();
