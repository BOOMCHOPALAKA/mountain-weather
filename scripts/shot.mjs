// One screenshot and check run for a spot card (Scott, 2026-12-30). Replaces the one-off /tmp scripts used for
// before/after and live proof. It opens #ski at a phone width, finds a card, screenshots it (and optionally its More
// details page), and prints one JSON report: the card's text, the shot paths, page errors, console errors, Open-Meteo
// requests, sideways scroll and headClear (the sticky Find bar and tabs leave the card's head visible). It exits 1 on
// any page or console error, any Open-Meteo request, sideways scroll or a covered card head.
//
// Open-Meteo is always blocked and counted: this script never calls it. With --cache DIR, wx files, NWS and avalanche
// replies are served from DIR, filled once from GitHub Pages and the live APIs, so a before run and an after run see
// the same data. Without --cache they load live (local wx files, live NWS and avalanche).
//
//   node scripts/shot.mjs --spot "Hood Canal" --list best --out shots/after
//   node scripts/shot.mjs --url live --spot Timberline --theme dark --details --out shots/live
//   node scripts/shot.mjs --find "Summit Ski" --pick Mid-mountain --cache /tmp/wx-cache --time 2026-12-29T16:16:00Z
//
// Options (all optional):
//   --url URL|live     page to open; "live" is the GitHub Pages site (default http://127.0.0.1:8797/)
//   --spot TEXT        the card whose text contains TEXT (default: the first card in the list)
//   --list near|best|favs   which list to look in (default near); favs stars the card on its list first
//   --find TEXT --pick TEXT search with Find and pick a result; the card then shows on its own (overrides --list)
//   --geo LAT,LON      the browser's location (default Seattle, 47.6062,-122.3321)
//   --theme light|dark (default light)        --width PX (default 390)
//   --out DIR          where shots go (default ./shots); files are <list>-card[-dark].png and details[-dark].png
//   --cache DIR        record and replay wx, NWS and avalanche replies in DIR
//   --time ISO         pin the page clock      --details   also open More details and shoot its top
//   --wait-avy         wait up to 30 s for the card's avalanche pill before the shot
//   PW env             path to playwright's index.mjs, if the "playwright" package is not installed here
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";

const LIVE = "https://boomchopalaka.github.io/mountain-weather/";
const OM = /open-meteo\.com/;
// argv: the words after the script name. Returns the options with defaults filled in.
export function parseArgs(argv) {
  const o = { url: "http://127.0.0.1:8797/", list: "near", geo: "47.6062,-122.3321", theme: "light", width: 390, out: "shots" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, "");
    if (["details", "wait-avy"].includes(k)) o[k] = true;
    else o[k] = argv[++i];
  }
  if (o.url === "live") o.url = `${LIVE}?v=${Date.now()}`;
  if (!/[?#]/.test(o.url) && !o.url.endsWith("/")) o.url += "/";
  o.width = Number(o.width);
  return o;
}
const cacheFile = (dir, url) => join(dir, createHash("md5").update(url).digest("hex") + ".json");

export async function shot(o) {
  const { chromium } = await import(process.env.PW || "playwright");
  mkdirSync(o.out, { recursive: true });
  const [lat, lon] = o.geo.split(",").map(Number), dark = o.theme === "dark";
  const b = await chromium.launch({ channel: "chrome" });
  const c = await b.newContext({ viewport: { width: o.width, height: 844 }, deviceScaleFactor: 2, colorScheme: dark ? "dark" : "light",
    geolocation: { latitude: lat, longitude: lon }, permissions: ["geolocation"], serviceWorkers: "block" });
  const r = { url: o.url, spot: o.spot || null, list: o.find ? "view" : o.list, theme: o.theme, shots: [], text: null, details: null, pageErrors: [], consoleErrors: [], openMeteo: [], sideways: false, headClear: false };
  await c.route(OM, (rt) => { r.openMeteo.push(rt.request().url()); return rt.abort(); });
  if (o.cache) {
    mkdirSync(o.cache, { recursive: true });
    const serve = async (rt, live) => {
      const f = cacheFile(o.cache, live);
      if (!existsSync(f)) { const res = await fetch(live, { headers: { "User-Agent": "weather-window-shot" } }); writeFileSync(f, res.ok ? await res.text() : "null"); }
      return rt.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: readFileSync(f, "utf8") });
    };
    await c.route("**/wx/*.json*", (rt) => serve(rt, LIVE + "wx/" + new URL(rt.request().url()).pathname.split("/wx/")[1]));
    await c.route(/api\.weather\.gov|api\.avalanche\.org/, (rt) => serve(rt, rt.request().url()));
  }
  const p = await c.newPage();
  p.on("pageerror", (e) => r.pageErrors.push(e.message));
  p.on("console", (m) => { if (m.type() === "error") r.consoleErrors.push(m.text()); });
  if (o.time) await p.clock.setFixedTime(new Date(o.time));
  try {
    await p.goto(o.url.includes("#") ? o.url : o.url + "#ski", { waitUntil: "load" });
    await p.waitForSelector("#st-cards details.st-card", { timeout: 60000 }); await p.waitForTimeout(1500);
    let scope = "#st-cards";
    if (o.find) {
      await p.fill("#st-q", o.find); await p.waitForSelector("#st-res [data-pick]", { timeout: 20000 });
      await p.locator("#st-res [data-pick]", o.pick ? { hasText: o.pick } : {}).first().click();
      scope = "#st-view"; await p.waitForSelector(`${scope} details.st-card .st-past`, { timeout: 60000 });
    } else if (o.list !== "near") {
      await p.click("#st-nav [data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); scope = "#st-bestw";
      if (o.list === "favs") {
        const star = p.locator(`${scope} details.st-card`, o.spot ? { hasText: o.spot } : {}).first().locator("[data-fav]");
        if (await star.count()) { await star.click(); await p.waitForTimeout(600); }
        await p.click("#st-nav [data-sec=favs]"); await p.waitForSelector("#st-favs details.st-card", { timeout: 40000 }); scope = "#st-favs";
      }
    }
    await p.waitForTimeout(2500);
    const card = p.locator(`${scope} details.st-card`, o.spot ? { hasText: o.spot } : {}).first();
    if (!(await card.count())) throw new Error(`no card${o.spot ? ` containing "${o.spot}"` : ""} in ${scope}`);
    if (o["wait-avy"]) await card.locator(".al-avy").waitFor({ timeout: 30000 }).catch(() => r.pageErrors.push("no avalanche pill after 30 s"));
    // Close the card so the shot is the closed card, then scroll it just below whatever sticks to the top (Find, tabs).
    await card.evaluate((d) => { d.open = false; }); await card.scrollIntoViewIfNeeded();
    r.headClear = await card.evaluate((d) => {
      // The page stacks two sticky layers (the top bar, then the Find box and tabs); take the lowest edge of any in the top half.
      const stuck = [...document.querySelectorAll("body *")].filter((e) => /sticky|fixed/.test(getComputedStyle(e).position) && !d.contains(e));
      const top = Math.max(0, ...stuck.map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0 && b.bottom < innerHeight / 2).map((b) => b.bottom));
      scrollBy(0, d.getBoundingClientRect().top - top - 8);
      return d.getBoundingClientRect().top >= top;
    }); await p.waitForTimeout(300);
    const name = `${r.list}-card${dark ? "-dark" : ""}.png`;
    await card.screenshot({ path: join(o.out, name) }); r.shots.push(resolve(o.out, name));
    r.text = await card.evaluate((d) => d.querySelector("summary").innerText.split("\n").map((s) => s.trim()).filter(Boolean).join(" | "));
    if (o.details) {
      await card.evaluate((d) => { d.open = true; }); await p.waitForTimeout(300);
      await card.locator("[data-spot-page]").click(); await p.waitForSelector("#st-spot:not([hidden]) .st-now", { timeout: 20000 }); await p.waitForTimeout(3000);
      await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
      const dn = `details${dark ? "-dark" : ""}.png`;
      await p.screenshot({ path: join(o.out, dn) }); r.shots.push(resolve(o.out, dn));
      r.details = (await p.locator("#st-spot .st-now").innerText()).split("\n").map((s) => s.trim()).filter(Boolean).join(" | ");
    }
    r.sideways = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  } catch (e) { r.pageErrors.push(`run failed: ${e.message.split("\n")[0]}`); }
  await b.close();
  r.ok = !r.pageErrors.length && !r.consoleErrors.length && !r.openMeteo.length && !r.sideways && r.headClear;
  return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await shot(parseArgs(process.argv.slice(2)));
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
