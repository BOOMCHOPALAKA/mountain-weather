// Ski home v3 checks at 390px, light and dark, on Open-Meteo fixtures (om-fixtures.mjs; OM=live to change):
// the Find + nav bar at the same spot on every tab and pinned under the header (2026-12-25: Best used to jump 129 px,
// and the old check accepted any nav top from 0 to 400 px), one shared spot card in every list, the 5-fact card with
// More detail, Updated X ago and Refresh on cards, the spot page with Back, elevation bands and its URL,
// searched places (Paradise and 2 others) load a forecast, and a 429 shows the limit message without blanking others.
// Run: PW=/path/to/node_modules/playwright/index.mjs node tests/ski-v3.mjs
import { useOpenMeteo } from "./om-fixtures.mjs";
import { existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
// The band checks read wx/b_<id>.json from the served folder. A fresh worktree has no wx/ (it is gitignored), which
// failed 4 band checks with no explanation (2026-12-27). Build the offline synthetic files first when they are missing.
// Run this test from the repo root, the folder BASE serves.
if (!existsSync("wx/index.json") || !readdirSync("wx").some((f) => f.startsWith("b_"))) {
  if (!existsSync("scripts/wx/build.mjs")) { console.log("FAIL run tests/ski-v3.mjs from the repo root: wx/ is missing and scripts/wx/build.mjs is not here"); process.exit(1); }
  console.log("wx/ forecast files missing: building offline synthetic files (OM_SYNTH=1 node scripts/wx/build.mjs wx, no API calls)");
  console.log(execFileSync("node", ["scripts/wx/build.mjs", "wx"], { encoding: "utf8", env: { ...process.env, OM_SYNTH: "1" } }).trim().split("\n").pop());
}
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
// The pinned bar sits right under the sticky site header, with Find and the nav both on screen.
const pinned = (p) => p.evaluate(() => {
  const bar = document.querySelector("#st-pin").getBoundingClientRect(), hd = document.querySelector("header.top").getBoundingClientRect(), nav = document.querySelector("#st-nav").getBoundingClientRect(), q = document.querySelector("#st-q").getBoundingClientRect();
  return { bar: Math.round(bar.top), header: Math.round(hd.bottom), nav: Math.round(nav.top), q: Math.round(q.top), ok: Math.abs(bar.top - hd.bottom) <= 1 && q.top >= hd.bottom - 1 && nav.bottom < innerHeight / 2 };
});
for (const cs of ["light", "dark"]) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: cs, ...geo });
  om.push(await useOpenMeteo(c));
  const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-nav [data-sec=best]", { timeout: 40000 }); await p.waitForTimeout(3000);
  let L = await lists(p); ok(L["#st-cards"].n > 0 && L["#st-cards"].bad === 0, `${cs} Nearby uses the shared card (${JSON.stringify(L["#st-cards"])})`);
  // Same nav position on every tab, at scroll 0, in both directions (±1 px). This is the check that would have caught
  // the Best jump. A screenshot after each tap.
  const tops = [];
  for (const t of ["near", "best", "favs", "near"]) {
    await p.click(`#st-nav [data-sec=${t}]`); await p.waitForTimeout(t === "best" ? 2500 : 800); await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(200);
    tops.push([t, (await navTop(p)).top, await p.evaluate(() => Math.round(document.querySelector("#st-q").getBoundingClientRect().top))]);
    if (cs === "light") await p.screenshot({ path: `${SHOTS}/v11-tab-${tops.length}-${t}.png` });
  }
  ok(tops.every(([, n, q]) => Math.abs(n - tops[0][1]) <= 1 && Math.abs(q - tops[0][2]) <= 1), `${cs} nav and Find sit at the same spot on every tab (${JSON.stringify(tops)})`);
  ok(await p.evaluate(() => { const l = document.querySelector("label[for=st-q]"); return l?.textContent.trim() === "Find" && document.querySelector("#st-q").offsetParent !== null; }), `${cs} search is labeled Find and shown`);
  await p.mouse.wheel(0, 1500); await p.waitForTimeout(400);
  let n = await pinned(p); ok(n.ok, `${cs} Find and nav stay pinned under the header after scrolling on Nearby (${JSON.stringify(n)})`);
  await p.click("#st-nav [data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(1500);
  L = await lists(p); ok(L["#st-bestw .bl"].n === 5 && L["#st-bestw .bl"].bad === 0 && L.brow === 0, `${cs} Best uses the shared card (${JSON.stringify(L)})`);
  ok(await p.locator("[data-sec-back]").count() === 0, `${cs} no Back button on Best`);
  await p.mouse.wheel(0, 1500); await p.waitForTimeout(400); n = await pinned(p); ok(n.ok, `${cs} Find and nav stay pinned on Best (${JSON.stringify(n)})`); await p.mouse.wheel(0, -5000); await p.waitForTimeout(300);
  // Best row layout at 390 px (Scott, 2026-12-25): the name column gets at least 60% of the card's content width, and no
  // tag wraps inside itself. Fails on ed5fc8f: name column 148 of 290 px, tags on 2 or 3 lines.
  const rowFit = await p.evaluate(() => [...document.querySelectorAll("#st-bestw details.st-card")].map((d) => {
    const cs = getComputedStyle(d), content = d.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); const tops = []; for (const x of r.getClientRects()) if (x.width > 0 && !tops.some((t) => Math.abs(t - x.top) < 6)) tops.push(x.top); return tops.length; };
    return { name: d.querySelector(".st-name").textContent, pct: Math.round((100 * d.querySelector(".st-name").getBoundingClientRect().width) / content), tagLines: [...d.querySelectorAll(".bt")].map(lines) };
  }));
  ok(rowFit.length === 5 && rowFit.every((r) => r.pct >= 60 && r.tagLines.every((n) => n === 1)), `${cs} Best rows: name column >= 60% of the card and no tag wraps (${JSON.stringify(rowFit.slice(0, 2))})`);
  const ages = await p.evaluate(() => [...document.querySelectorAll("#st-bestw details.st-card")].map((d) => d.querySelector("summary .st-upd")?.textContent || ""));
  ok(ages.length === 5 && ages.every((t) => /^Updated (just now|\d+ (min|h|days) ago)/.test(t)), `${cs} every Best card header shows Updated X ago (${JSON.stringify(ages.slice(0, 2))})`);
  const first = p.locator("#st-bestw details.st-card").first();
  await first.locator("summary .st-name").click(); await p.waitForTimeout(800);
  const cardInfo = await first.evaluate((d) => ({ open: d.open, facts: [...d.querySelectorAll(".st-fact .st-fk")].map((x) => x.textContent), more: d.querySelector("[data-spot-page]")?.textContent, refresh: !!d.querySelector("[data-spot-refresh]"), bars: d.querySelectorAll(".st-rows, .st-bars, .st-now, .st-avy").length, rates: d.querySelectorAll(".st-rates").length, out: d.querySelectorAll(".st-7d-c").length, h: Math.round(d.getBoundingClientRect().height) }));
  ok(cardInfo.open && JSON.stringify(cardInfo.facts) === JSON.stringify(["24h model range", "Snow next 3 days", "Best window"]) && cardInfo.more === "More detail" && cardInfo.refresh && cardInfo.bars === 0 && cardInfo.rates === 1 && cardInfo.out === 7 && cardInfo.h < 1100,   // friendly design and rating reasons (12/27) add about 100 px
   
    `${cs} an open Best card shows the ratings, the 3 facts (temp and wind live in Right now), the 7-day outlook, More detail and Refresh (${JSON.stringify(cardInfo)})`);
  if (cs === "light") await p.screenshot({ path: `${SHOTS}/v9-best-open-${cs}.png` });
  // Back returns to Best at the same scroll with the same card open.
  // The open card can be taller than the screen: scroll so More detail is on screen, or the click scrolls the page itself.
  await first.evaluate((d) => scrollTo(0, Math.max(d.getBoundingClientRect().top + scrollY - 200, d.querySelector("[data-spot-page]").getBoundingClientRect().bottom + scrollY - 700))); await p.waitForTimeout(300);
  const firstId = await first.getAttribute("data-id");
  const y0 = await first.evaluate((d) => Math.round(d.getBoundingClientRect().top));
  await first.locator("[data-spot-page]").click(); await p.waitForTimeout(2500);
  const pg = await p.evaluate(() => ({ hash: location.hash, shown: !document.querySelector("#st-spot").hidden, charts: document.querySelectorAll("#st-spot .sp-chart svg").length, models: document.querySelectorAll("#st-spot .sp-models tbody tr").length, title: document.querySelector("#st-spot h2")?.textContent, w: document.documentElement.scrollWidth,
    back: document.querySelector("#st-spot [data-spot-back]")?.textContent.trim(), deep: document.querySelectorAll("#st-spot .st-rows .st-row, #st-spot .st-bars").length, upd: document.querySelector("#st-spot .sp-upd")?.innerText.replace(/\n/g, " ") }));
  ok(pg.hash.startsWith("#ski/spot/") && pg.shown && pg.charts === 4 && pg.models >= 7 && pg.w === 390 && /Back/.test(pg.back || "") && pg.deep >= 5 && /Updated .*Refresh/.test(pg.upd || ""),
    `${cs} spot page opens with its own URL, Back, the moved snow blocks, 4 charts and the model table (${JSON.stringify(pg)})`);
  await p.mouse.wheel(0, 1200); await p.waitForTimeout(400);
  n = await pinned(p); ok(n.ok, `${cs} Find and nav stay pinned on the spot page (${JSON.stringify(n)})`);
  await p.mouse.wheel(0, -5000); await p.waitForTimeout(300);
  await p.click("#st-spot [data-spot-back]"); await p.waitForTimeout(1200);
  const bk = await p.evaluate((id) => ({ hash: location.hash, best: !document.querySelector("#st-bestw").hidden, spot: document.querySelector("#st-spot").hidden, y: Math.round(document.querySelector(`#st-bestw details.st-card[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect().top), open: !!document.querySelector(`#st-bestw details.st-card[data-id="${CSS.escape(id)}"]`)?.open }), firstId);
  ok(bk.hash === "#ski" && bk.best && bk.spot && Math.abs(bk.y - y0) <= 2 && bk.open, `${cs} Back returns to Best with the card still open, at the same place on screen (${JSON.stringify({ ...bk, y0 })})`);
  await p.goForward(); await p.waitForTimeout(1500);
  await p.screenshot({ path: `${SHOTS}/v9-spot-${cs}.png` });
  await p.screenshot({ path: `${SHOTS}/v9-spot-full-${cs}.png`, fullPage: true });
  await p.goBack(); await p.waitForTimeout(800);
  ok(await p.evaluate(() => location.hash === "#ski" && document.querySelector("#st-spot").hidden), `${cs} browser Back closes the spot page`);
  await p.goForward(); await p.waitForTimeout(800);
  ok(await p.evaluate(() => location.hash.startsWith("#ski/spot/") && !document.querySelector("#st-spot").hidden), `${cs} Forward reopens it`);
  await p.reload({ waitUntil: "load" }); await p.waitForTimeout(5000);
  ok(await p.evaluate(() => location.hash.startsWith("#ski/spot/") && !document.querySelector("#st-spot").hidden && document.querySelectorAll("#st-spot .sp-chart").length === 4), `${cs} the spot URL survives a reload`);
  // Elevation bands on a place's page, from a cold load; Back with nothing behind it goes to the ski list.
  await p.goto(BASE + "?cold=1#ski/spot/res_alpental", { waitUntil: "load" }); await p.waitForTimeout(4000);
  const bd = await p.evaluate(() => [...document.querySelectorAll("#st-spot .sp-band-c")].map((x) => [x.querySelector(".sp-bh b").textContent, x.querySelector(".sp-bh span").textContent, x.querySelectorAll(".sp-bvals b").length, x.classList.contains("out")]));
  ok(JSON.stringify(bd.map((x) => x[0])) === '["Upper","Middle","Lower"]' && bd[0][1] === "5,500–6,500 ft" && bd[2][1] === "2,500–4,000 ft" && bd.every((x) => x[2] === 4) && bd[0][3] === true && bd[2][3] === false,
    `${cs} Alpental's page shows NWAC Snoqualmie bands with 4 values each, Upper grayed above the top (${JSON.stringify(bd)})`);
  if (cs === "light") { await p.locator("#st-spot .sp-bands").evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - 140)); await p.waitForTimeout(300); await p.screenshot({ path: `${SHOTS}/v11-bands-${cs}.png` }); }
  await p.goto(BASE + "#ski/spot/res_bachelor", { waitUntil: "load" }); await p.waitForTimeout(3500);
  const bb = await p.evaluate(() => [...document.querySelectorAll("#st-spot .sp-band-c .sp-bh")].map((x) => x.innerText.replace(/\n/g, " ")));
  ok(bb.length === 3 && /^Top 9,100 ft/.test(bb[0]) && /^Base 5,700 ft/.test(bb[2]) && !bb.some((t) => /Considerable|rating/.test(t)), `${cs} Bachelor (outside NWAC) shows base, mid and top with no NWAC rating (${JSON.stringify(bb)})`);
  await p.evaluate(() => scrollTo(0, 600));
  await p.click("#st-spot [data-spot-back]"); await p.waitForTimeout(1200);
  ok(await p.evaluate(() => location.hash === "#ski" && document.querySelector("#st-spot").hidden && !!document.querySelector("#st-nav [data-sec]")), `${cs} Back on a cold-loaded spot page goes to the ski list`);
  // Refresh on a card: one spot, live (fixtures here); its Updated line says it was fetched in this browser.
  await p.click("#st-nav [data-sec=near]"); await p.waitForTimeout(800);
  const nc = p.locator("#st-cards details.st-card").first();
  if (!(await nc.evaluate((d) => d.open))) await nc.locator("summary .st-name").click();
  await p.waitForTimeout(500);
  await nc.locator("[data-spot-refresh]").click(); await p.waitForTimeout(2500);
  const nu = await p.locator("#st-cards details.st-card").first().locator("summary .st-upd").textContent();
  ok(/^Updated just now · fetched in this browser/.test(nu || ""), `${cs} Refresh on a card updates that spot ("${nu}")`);
  ok(errs.length === 0, `${cs} no page errors ${errs.slice(0, 2).join(" | ")}`);
  await c.close();
}
// Find from Best and from a spot page: the picked spot's card shows (under Viewing on Nearby).
{
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"] }); om.push(await useOpenMeteo(c));
  const p = await c.newPage();
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-nav [data-sec=best]", { timeout: 40000 }); await p.waitForTimeout(1500);
  for (const from of ["best", "spot"]) {
    if (from === "best") await p.click("#st-nav [data-sec=best]"); else await p.goto(BASE + "#ski/spot/res_crystal", { waitUntil: "load" });
    await p.waitForTimeout(2000);
    await p.fill("#st-q", "Leavenworth"); await p.waitForTimeout(1500); await p.locator("#st-res [data-pick]", { hasText: "Washington" }).first().click(); await p.waitForTimeout(2500);
    const r = await p.evaluate(() => { const d = document.querySelector('#st-view details.st-card[data-id^="geo:"]'); return { shown: !!d?.offsetParent, sec: document.querySelector("#st-nav .on")?.dataset.sec, spot: !document.querySelector("#st-spot").hidden, hash: location.hash }; });
    ok(r.shown && r.sec === "near" && !r.spot, `a Find pick from ${from === "best" ? "Best" : "a spot page"} shows its card (${JSON.stringify(r)})`);
  }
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
    const card = await p.evaluate(() => { const d = document.querySelector("#st-view details.st-card"); return d ? { name: d.querySelector(".st-name").textContent, sub: d.querySelector(".st-sub").textContent, ok: !!d.querySelector(".st-facts"), text: d.innerText.slice(0, 160).replace(/\n/g, " / ") } : null; });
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
  const cards = await p.evaluate(() => [...document.querySelectorAll("#st-view details.st-card")].map((d) => [d.querySelector(".st-name").textContent, d.querySelector(".st-facts") ? "forecast" : d.innerText.replace(/\n/g, " ")]));
  ok(cards.some(([, t]) => /limit reached/.test(t)) && cards.some(([, t]) => t === "forecast"), `429 on one searched spot shows the limit message and the other card still loads (${JSON.stringify(cards)})`);
  await c.close();
}
const tot = om.reduce((a, x) => { for (const k in x) a[k] = (a[k] || 0) + x[k]; return a; }, {});
if (tot.synthetic) console.log(`NOTE: ${tot.synthetic} Open-Meteo responses were SYNTHETIC stand-ins (no recording for that request); amounts are not real forecasts.`);
console.log("open-meteo:", JSON.stringify(tot), "fails:", fails);
await b.close(); process.exit(fails ? 1 : 0);
