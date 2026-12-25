// Open-Meteo budget checks (Scott, 2026-12-19). The ski page reads the hourly wx/ files, so loading #ski, Best and
// Favorites makes 0 Open-Meteo calls. A searched place makes single-location calls; the spot page shows "Updated" and
// its Refresh calls Open-Meteo for that one spot, with a plain message on a 429. 390px, light and dark.
// Writes synthetic wx/ files first (scripts/wx/build.mjs with OM_SYNTH=1); never calls the live API.
// Run: PW=/path/to/node_modules/playwright/index.mjs node tests/ski-cache.mjs
import { execFileSync } from "node:child_process";
import { useOpenMeteo } from "./om-fixtures.mjs";
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8791/", SHOTS = process.env.SHOTS || "/tmp/lisa-shots";
execFileSync("node", ["scripts/wx/build.mjs", "wx"], { env: { ...process.env, OM_SYNTH: "1" }, stdio: "inherit" });
const b = await chromium.launch({ channel: "chrome" });
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const locs = (u) => (new URL(u).searchParams.get("latitude") || "").split(",").length;
for (const cs of ["light", "dark"]) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: cs, serviceWorkers: "block",
    geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"] });
  await useOpenMeteo(c);
  let fail429 = false;
  await c.route(/open-meteo\.com\//, (r) => (fail429 && /\/\/api\.open-meteo/.test(r.request().url()) ? r.fulfill({ status: 429, body: '{"error":true,"reason":"Daily API request limit exceeded."}' }) : r.fallback()));
  const p = await c.newPage(); let calls = []; const errs = [];
  p.on("request", (r) => { if (/open-meteo\.com/.test(r.url())) calls.push(r.url()); });
  p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "#ski", { waitUntil: "load" });
  await p.waitForSelector("#st-cards details.st-card", { timeout: 40000 }); await p.waitForTimeout(3000);
  await p.click("#st-nav [data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(1500);
  await p.click("#st-nav [data-sec=favs]"); await p.waitForTimeout(800);
  ok(calls.length === 0, `${cs} #ski load, Best and Favorites make 0 Open-Meteo calls (${calls.length})`);
  const upd = await p.locator("#st-bestw .st-upd").first().textContent().catch(() => "");
  ok(/^Updated /.test(upd || ""), `${cs} cards show the file's Updated time ("${upd}")`);
  await p.click("#st-nav [data-sec=near]"); await p.waitForTimeout(300);
  calls = [];
  await p.fill("#st-q", "Paradise"); await p.waitForTimeout(1200); await p.locator("#st-res li").first().click(); await p.waitForTimeout(2500);
  const fc = calls.filter((u) => /\/\/api\.open-meteo/.test(u));
  ok(fc.length === 2 && fc.every((u) => locs(u) === 1), `${cs} a searched place makes 2 single-location forecast calls (${fc.map(locs)})`);
  calls = [];
  await p.locator('[data-spot-page^="pt:"]').first().click(); await p.waitForTimeout(1500);
  ok(calls.length === 0, `${cs} the spot page reuses the loaded data (${calls.length} calls)`);
  const head = await p.locator(".sp-upd").innerText();
  ok(/Updated .*fetched in this browser/.test(head) && /Refresh/.test(head), `${cs} spot page shows Updated and Refresh ("${head.replace(/\n/g, " ")}")`);
  await p.locator("#st-spot [data-spot-refresh]").click(); await p.waitForTimeout(1500);
  const rf = calls.filter((u) => /\/\/api\.open-meteo/.test(u));
  ok(rf.length === 2 && rf.every((u) => locs(u) === 1), `${cs} Refresh calls Open-Meteo for this one spot (${rf.map(locs)})`);
  await p.screenshot({ path: `${SHOTS}/v10-spot-${cs}.png` });
  // A tracked spot's page: data from the file, Refresh live for that spot only.
  await p.goto(BASE + "#ski/spot/" + encodeURIComponent("res_crystal"), { waitUntil: "load" }); await p.waitForTimeout(2500);
  fail429 = true; calls = [];
  const before = await p.locator(".sp-upd span").textContent().catch(() => "");
  await p.locator("#st-spot [data-spot-refresh]").click(); await p.waitForTimeout(1500);
  const msg = await p.locator("#st-spot .sp-msg").textContent().catch(() => "");
  ok(/daily limit/.test(msg || "") && (await p.locator(".sp-chart").count()) >= 4, `${cs} a 429 on Refresh shows the limit message and keeps the page ("${msg}"; was "${before}")`);
  if (cs === "light") await p.screenshot({ path: `${SHOTS}/v10-refresh-429-${cs}.png` });
  // A tracked spot whose hourly file is missing (the job's batch failed): the card fetches that one spot live; with the
  // limit reached it says so. Never a blank card.
  for (const limit of [false, true]) {
    await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card", { timeout: 40000 }); await p.waitForTimeout(1500);
    const id = await p.locator("#st-cards details.st-card").first().getAttribute("data-id");
    await p.evaluate(() => { localStorage.clear(); });
    await c.route(/\/wx\/[^/]+\.json/, (r) => (/index\.json/.test(r.request().url()) ? r.fallback() : r.fulfill({ status: 404, body: "" })));
    fail429 = limit; calls = [];
    await p.goto(BASE + "?fresh=" + Date.now() + "#ski/spot/" + encodeURIComponent(id), { waitUntil: "load" }); await p.waitForTimeout(3000);
    const fcl = calls.filter((u) => /\/\/api\.open-meteo/.test(u));
    const txt = (await p.locator("#st-spot").innerText().catch(() => "")).replace(/\n/g, " ");
    if (!limit) ok(fcl.length >= 2 && fcl.every((u) => locs(u) === 1) && (await p.locator(".sp-chart").count()) >= 4 && /fetched in this browser/.test(txt), `${cs} a spot with no file loads live, one location per call (${fcl.map(locs)})`);
    else ok(/limit reached/i.test(txt), `${cs} a spot with no file and the limit reached shows the limit notice ("${txt.slice(0, 120)}")`);
    await c.unroute(/\/wx\/[^/]+\.json/); fail429 = false;
  }
  ok(errs.length === 0, `${cs} no page errors (${errs.join(" | ")})`);
  await c.close();
}
await b.close();
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
