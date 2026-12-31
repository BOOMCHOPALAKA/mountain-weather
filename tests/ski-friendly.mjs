// Friendly design (Scott picked it 2026-12-27): rounded type, soft rounded cards and pill badges on every page, and
// badges that never wrap (a long alert shows short copy, the full text in its label). At 390 px in light and dark, on
// Nearby, Best, Favorites and a spot page, with no horizontal overflow. Run from the repo root:
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-friendly.mjs
import { existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
if (!existsSync("wx/index.json") || !readdirSync("wx").some((f) => f.startsWith("b_"))) execFileSync("node", ["scripts/wx/build.mjs", "wx"], { env: { ...process.env, OM_SYNTH: "1" } });
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });

// Every badge on screen: one line, inside its card. Plus page width and the friendly look.
const audit = (p) => p.evaluate(() => {
  const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); const tops = []; for (const x of r.getClientRects()) if (x.width > 0 && !tops.some((t) => Math.abs(t - x.top) < 4)) tops.push(x.top); return tops.length; };
  const badges = [...document.querySelectorAll(".st-q, .st-alert, .st-ovr, .bt, .pill")].filter((el) => el.offsetParent && el.textContent.trim());
  const bad = badges.filter((el) => { const c = el.closest(".st-card, .card, section") || document.body, r = el.getBoundingClientRect(), cr = c.getBoundingClientRect();
    return lines(el) > 1 || r.right > cr.right + 0.5 || r.left < cr.left - 0.5; }).map((el) => `${el.textContent.trim()} (${lines(el)} lines)`);
  const card = [...document.querySelectorAll("details.st-card")].find((d) => d.offsetParent);
  const name = card?.querySelector(".st-name");
  return { n: badges.length, bad, sw: document.documentElement.scrollWidth, vw: innerWidth,
    font: name ? getComputedStyle(name).fontFamily : "", radius: card ? parseFloat(getComputedStyle(card).borderTopLeftRadius) : 0,
    pillR: (() => { const q = badges[0]; return q ? parseFloat(getComputedStyle(q).borderTopLeftRadius) >= q.getBoundingClientRect().height / 2 - 1 : false; })() };
});
const check = (a, where) => {
  ok(a.n > 0 && a.bad.length === 0, `${where}: every badge sits on one line inside its card (${a.n} badges${a.bad.length ? "; " + a.bad.join(" | ") : ""})`);
  ok(a.sw <= a.vw, `${where}: no horizontal overflow (${a.sw} px wide at ${a.vw})`);
};

for (const cs of ["light", "dark"]) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: cs, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"], serviceWorkers: "block" });
  await useOpenMeteo(c);
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card summary", { timeout: 40000 });
  await p.waitForSelector('#st-cards details.st-card[data-id="res_alpental"] .al-avy', { timeout: 20000 }); await p.waitForTimeout(800);
  let a = await audit(p);
  ok(/ui-rounded/.test(a.font) && a.radius >= 20 && a.pillR, `${cs} friendly look: rounded type, card corners ${a.radius} px, pill badges (${a.font.split(",")[0]})`);
  check(a, `${cs} Nearby closed`);
  const avy = await p.evaluate(() => { const el = document.querySelector('#st-cards details.st-card[data-id="res_alpental"] .al-avy'); return { t: el.textContent, label: el.getAttribute("aria-label") || "" }; });
  ok(/^Avy 3 · Considerable$/.test(avy.t) && /^Avalanche danger Considerable \(3\)$/.test(avy.label), `${cs} the long avalanche alert shows short copy with the full text as its label (${avy.t} / ${avy.label})`);
  // NOW / LATER (Scott, 2026-12-31): the card's sections are labeled Now and Later.
  const copy = await p.evaluate(() => [...document.querySelectorAll("#st-cards details.st-card")[0].querySelectorAll(".st-sh b")].map((b) => b.textContent).join());
  ok(copy === "Now,Later", `${cs} friendly copy on the card (${copy})`);
  await p.locator('#st-cards details.st-card[data-id="res_alpental"] summary .st-name').click(); await p.waitForTimeout(1200);
  check(await audit(p), `${cs} Nearby open`);
  await p.click("#st-nav [data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(1500);
  check(await audit(p), `${cs} Best`);
  await p.locator("#st-bestw details.st-card").first().evaluate((d) => { d.open = true; }); await p.waitForTimeout(500);
  const spotBtn = p.locator("#st-bestw details.st-card[open] [data-spot-page]").first();
  await spotBtn.click(); await p.waitForSelector("#st-spot:not([hidden]) .sp-chart", { timeout: 20000 }); await p.waitForTimeout(1200);
  const sp = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth, h: getComputedStyle(document.querySelector("#st-spot .st-h")).fontFamily }));
  ok(sp.sw <= sp.vw && /ui-rounded/.test(sp.h), `${cs} spot page: rounded title and no horizontal overflow (${sp.sw} px)`);
  await p.click("#st-spot [data-spot-back]"); await p.waitForTimeout(800);
  // Favorites: star Alpental from Nearby, then open the Favorites tab.
  await p.click("#st-nav [data-sec=near]"); await p.waitForTimeout(800);
  const star = p.locator('#st-cards details.st-card[data-id="res_alpental"] [data-fav]');
  if (await star.count()) { await star.first().click(); await p.waitForTimeout(500); }
  await p.click("#st-nav [data-sec=favs]"); await p.waitForTimeout(1500);
  check(await audit(p), `${cs} Favorites`);
  ok(errs.length === 0, `${cs} no page errors (${errs.join(" | ")})`);
  await c.close();
}
await b.close();
console.log(`\n${passes} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
