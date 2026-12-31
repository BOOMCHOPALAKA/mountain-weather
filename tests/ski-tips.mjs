// Tap-to-explain tips (Scott, 2026-12-28). Every badge, label and rating on the audit list carries a tip whose copy is
// in tips.js, and tapping it at 390 px opens the one shared popover: inside the screen, with aria-expanded and
// aria-describedby set, without opening or closing the card, one at a time, closed by a second tap, a tap outside or
// Esc (focus returns), and opened from the keyboard. Covers Nearby closed and open cards, Best, Favorites and a spot
// page. Run from the repo root:
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-tips.mjs
// SHOTS=/dir also saves tip-closed.png and tip-open.png.
import { existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
if (!existsSync("wx/index.json") || !readdirSync("wx").some((f) => f.startsWith("b_"))) execFileSync("node", ["scripts/wx/build.mjs", "wx"], { env: { ...process.env, OM_SYNTH: "1" } });
// Loaded so the checks still run (and fail) on code without tips.js.
const T = await import("../tips.js").catch(() => ({}));
const TIPS = T.TIPS || {}, DANGER_TIP = T.DANGER_TIP || {};
// Snow quality tips depend on the tag (data-q); with no tag they give the general line.
const text = (k, lvl, q) => (k === "avy" ? DANGER_TIP[lvl] || "" : typeof TIPS[k] === "string" ? TIPS[k] : typeof TIPS[k] === "function" ? TIPS[k]({ dataset: q ? { q } : {} }) : "");

// The audit list: where each badge class lives and the tip key it must carry.
const CLOSED = [[".st-ovr", "overall"], [".st-sect-n .st-sh > b", "now"], [".st-asof", "asof"], [".st-past > span:first-child > b", "past24"], [".st-sect-l .st-sh > b", "later"],
  [".st-q", "quality"], [".st-alert.al-avy", "avy"], [".st-wk-k", "week"], [".st-upd", "updated"]];
const ALERTS = ["pow", "storm", "rain", "wind"];   // not in the fixtures today: a cloned alert badge with each key
const OPEN = [[".st-rates > .st-rate:nth-child(2)", "snow"], [".st-rates > .st-rate:nth-child(3)", "weather"], [".st-rates > .st-rate:nth-child(4)", "cond"], 
  [".st-7d .st-sec", "outlook"], [".st-fact:nth-child(1) .st-fk", "new24"], [".st-fact:nth-child(2) .st-fk", "snow3"], [".st-fact:nth-child(3) .st-fk", "window"]];
// Best has no tag row (Scott, 2026-12-30): its half-day sky is the card's "This morning"/"This afternoon" line, shown today.
const BEST = [[".st-ovr", "overall"], [".st-q", "quality"]];
const SPOT = [[".sp-bands > .st-sec > span", "bands"], [".sp-bd", "avy"], [".st-band b", "avy"], [".sp-bvals > span:nth-child(4) > small:first-child", "freeair"], [".st-past-h", "last3"], [".sp-age", "updated"], [".st-now-l .pl-t", "temp"], [".st-now-l .pl-w", "windc"]];
const KEYS = [...new Set([...CLOSED, ...OPEN, ...BEST, ...SPOT].map(([, k]) => k).concat(ALERTS))].filter((k) => k !== "avy");

// 1. The dictionary: one entry per audited key, one or two plain sentences, no dashes.
const sentences = (s) => (s.match(/[.!?](?=\s|$)/g) || []).length;
const plain = (s) => !/[—–]| - /.test(s);
for (const k of KEYS) { const s = text(k); ok(s && sentences(s) >= 1 && sentences(s) <= 2 && plain(s), `tips.js has a 1-2 sentence tip for "${k}" (${s ? sentences(s) + " sentences" : "missing"})`); }
for (const l of [0, 1, 2, 3, 4, 5]) { const s = text("avy", l); ok(s && sentences(s) <= 2 && plain(s), `tips.js has avalanche danger copy for level ${l}`); }
// Safety copy: each level quotes the scale's Travel Advice word for word (avalanche.org's North American Public Avalanche
// Danger Scale graphic, checked 2026-12-28) and adds nothing of its own.
const SCALE = { 1: "Low (1): Generally safe avalanche conditions. Watch for unstable snow on isolated terrain features.",
  2: "Moderate (2): Heightened avalanche conditions on specific terrain features. Evaluate snow and terrain carefully; identify features of concern.",
  3: "Considerable (3): Dangerous avalanche conditions. Careful snowpack evaluation, cautious route-finding, and conservative decision-making essential.",
  4: "High (4): Very dangerous avalanche conditions. Travel in avalanche terrain not recommended.",
  5: "Extreme (5): Extraordinarily dangerous avalanche conditions. Avoid all avalanche terrain." };
for (const l of [1, 2, 3, 4, 5]) ok(text("avy", l) === SCALE[l], `level ${l} tip is the scale's travel advice word for word`);

const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: false, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"], serviceWorkers: "block" });
await useOpenMeteo(c);
const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card summary", { timeout: 40000 });
const ALP = '#st-cards details.st-card[data-id="res_alpental"]';
await p.waitForSelector(`${ALP} .al-avy`, { timeout: 20000 }); await p.waitForTimeout(800);

const tipState = () => p.evaluate(() => {
  const t = document.getElementById("ww-tip"), r = t && !t.hidden ? t.getBoundingClientRect() : null;
  return { shown: !!r && r.width > 0, text: t?.textContent || "", box: r && { l: r.left, r: r.right, t: r.top, b: r.bottom }, open: document.querySelectorAll('[data-tip][aria-expanded="true"]').length };
});
// Tap one trigger and check everything a tip must do; then tap it again to close.
async function tapCheck(scope, sel, key, where, { keep = false } = {}) {
  const loc = p.locator(`${scope} ${sel}`).first();
  if (!(await loc.count())) { ok(false, `${where}: ${sel} is on screen`); return; }
  await loc.scrollIntoViewIfNeeded();
  const before = await loc.evaluate((el) => ({ tip: el.dataset.tip || "", lvl: +(el.dataset.tipLevel || 0), q: el.dataset.q || "", role: el.getAttribute("role") || el.tagName.toLowerCase(), tab: el.tabIndex, card: el.closest("details")?.open ?? null }));
  const want = text(key, before.lvl, before.q);
  await loc.click(); await p.waitForTimeout(120);
  const s = await tipState();
  const after = await loc.evaluate((el) => ({ exp: el.getAttribute("aria-expanded"), desc: el.getAttribute("aria-describedby"), card: el.closest("details")?.open ?? null }));
  const vw = 390, vh = 844;
  ok(before.tip === key && before.role === "button" && before.tab === 0 && s.shown && !!want && s.text === want && s.open === 1
    && s.box.l >= 0 && s.box.r <= vw && s.box.t >= 0 && s.box.b <= vh && after.exp === "true" && after.desc === "ww-tip" && after.card === before.card,
    `${where}: ${sel} opens the "${key}" tip on screen (${s.shown ? `${Math.round(s.box.l)}–${Math.round(s.box.r)} px` : "no tip"}; card ${before.card === after.card ? "unchanged" : "toggled"}${s.text === want ? "" : `; text "${s.text.slice(0, 40)}"`}${before.tip === key ? "" : `; data-tip "${before.tip}"`}${s.open === 1 ? "" : `; ${s.open} open`}${after.exp === "true" ? "" : "; aria-expanded " + after.exp})`);
  if (keep) return;
  await loc.click(); await p.waitForTimeout(80);
  const s2 = await tipState(), card2 = await loc.evaluate((el) => el.closest("details")?.open ?? null);
  ok(!s2.shown && s2.open === 0 && card2 === before.card, `${where}: a second tap on ${sel} closes the tip and leaves the card as it was`);
}

// 2. Nearby, closed card.
for (const [sel, k] of CLOSED) await tapCheck(ALP, sel, k, "Nearby closed");
for (const k of ALERTS) {
  // A data redraw can wipe the injected badge: add it again until it is there.
  for (let i = 0; i < 5 && !(await p.locator(`${ALP} .t-clone.al-${k}`).count()); i++) {
    await p.evaluate(([alp, key]) => { const a = document.querySelector(`${alp} .al-avy`); const x = a.cloneNode(true); x.className = `st-alert al-${key} t-clone`; x.dataset.tip = key; delete x.dataset.tipLevel; x.textContent = key; a.parentNode.append(x); }, [ALP, k]);
    await p.waitForTimeout(150);
  }
  await tapCheck(ALP, `.t-clone.al-${k}`, k, "Nearby closed");
  await p.evaluate(() => document.querySelectorAll(".t-clone").forEach((x) => x.remove()));
}
// One at a time, tap outside, Esc and the keyboard.
await tapCheck(ALP, ".st-ovr", "overall", "Nearby closed", { keep: true });
await p.locator(`${ALP} .st-asof`).click(); await p.waitForTimeout(100);
let s = await tipState();
ok(s.open === 1 && s.text === text("asof"), `one tip at a time: opening "as of" closes Overall (${s.open} open)`);
await p.mouse.click(380, 30); await p.waitForTimeout(100);
s = await tipState();
ok(!s.shown && s.open === 0, "a tap outside closes the tip");
const ovr = p.locator(`${ALP} .st-ovr`);
await ovr.focus(); await p.keyboard.press("Enter"); await p.waitForTimeout(100);
s = await tipState();
const kb = await p.evaluate((alp) => ({ card: document.querySelector(alp).open, focus: document.activeElement?.classList.contains("st-ovr") }), ALP);
ok(s.shown && s.text === text("overall") && kb.card === false, `Enter on a focused trigger opens its tip and leaves the card closed (card ${kb.card ? "opened" : "closed"})`);
await p.keyboard.press("Escape"); await p.waitForTimeout(100);
s = await tipState();
const back = await p.evaluate(() => document.activeElement?.classList.contains("st-ovr") && document.activeElement.getAttribute("aria-expanded") === "false" && !document.activeElement.hasAttribute("aria-describedby"));
ok(!s.shown && back, "Esc closes the tip, clears aria-expanded and aria-describedby, and returns focus to its trigger");
await p.keyboard.press(" "); await p.waitForTimeout(100);
s = await tipState();
const sp = await p.evaluate((alp) => document.querySelector(alp).open, ALP);
ok(s.shown && sp === false, "Space also opens the tip without opening the card");
await p.keyboard.press("Escape"); await p.waitForTimeout(80);
if (process.env.SHOTS) {
  await p.locator(`${ALP} .st-ovr`).scrollIntoViewIfNeeded(); await p.evaluate((alp) => scrollBy(0, document.querySelector(alp).getBoundingClientRect().top - 190), ALP);
  await p.locator(`${ALP} .st-ovr`).click(); await p.waitForTimeout(150);
  await p.screenshot({ path: `${process.env.SHOTS}/tip-closed.png` }); await p.locator(`${ALP} .st-ovr`).click();
}

// 3. Nearby, open card.
await p.locator(`${ALP} summary .st-name`).click(); await p.waitForTimeout(1200);
ok(await p.evaluate((alp) => document.querySelector(alp).open, ALP), "tapping the card name still opens the card");
for (const [sel, k] of OPEN) await tapCheck(ALP, sel, k, "Nearby open");
if (process.env.SHOTS) {
  const r = p.locator(`${ALP} .st-rate`).first();
  await r.scrollIntoViewIfNeeded(); await p.evaluate((alp) => scrollBy(0, document.querySelector(`${alp} .st-rates`).getBoundingClientRect().top - 260), ALP);
  await r.click(); await p.waitForTimeout(150);
  await p.screenshot({ path: `${process.env.SHOTS}/tip-open.png` }); await r.click();
}

// 4. Best (closed rows).
await p.click("#st-nav [data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(1500);
const bestId = await p.evaluate(() => [...document.querySelectorAll("#st-bestw details.st-card")].find((d) => d.querySelector(".st-q") && !d.open)?.dataset.id);
for (const [sel, k] of BEST) await tapCheck(`#st-bestw details.st-card[data-id="${bestId}"]`, sel, k, "Best");
// Best's half-day sky line is gone (the card's LATER section carries it, Scott 2026-12-31).
ok(!(await p.locator("#st-bestw .st-later").count()) && (await p.locator("#st-bestw details.st-card .st-sect-l").count()) > 0, "Best rows show the card's LATER section and no separate sky line");
await tapCheck(`#st-bestw details.st-card[data-id="${bestId}"]`, ".st-sect-l .st-sh > b", "later", "Best");
const bavy = await p.evaluate(() => document.querySelector("#st-bestw .bavy")?.closest("details")?.dataset.id);
if (bavy) await tapCheck(`#st-bestw details.st-card[data-id="${bavy}"]`, ".bavy", "avy", "Best");

// 5. Favorites: star Alpental on Nearby, then the Favorites tab.
await p.click("#st-nav [data-sec=near]"); await p.waitForTimeout(800);
const star = p.locator(`${ALP} [data-fav]`);
if (await star.count()) { await star.first().click(); await p.waitForTimeout(500); }
await p.click("#st-nav [data-sec=favs]"); await p.waitForTimeout(1500);
const FAV = '#st-favs details.st-card[data-id="res_alpental"]';
for (const [sel, k] of [[".st-ovr", "overall"], [".st-alert.al-avy", "avy"], [".st-sect-l .st-sh > b", "later"]]) await tapCheck(FAV, sel, k, "Favorites");

// 6. Spot page (Alpental: NWAC bands with danger ratings).
await p.click("#st-nav [data-sec=near]"); await p.waitForTimeout(800);
await p.evaluate((alp) => { document.querySelector(alp).open = true; }, ALP); await p.waitForTimeout(400);
await p.locator(`${ALP} [data-spot-page]`).click(); await p.waitForSelector("#st-spot:not([hidden]) .sp-bands .sp-bh", { timeout: 20000 }); await p.waitForTimeout(1200);
for (const [sel, k] of SPOT) await tapCheck("#st-spot", sel, k, "Spot page");

const sw = await p.evaluate(() => document.documentElement.scrollWidth);
ok(sw <= 390 && errs.length === 0, `no horizontal overflow and no page errors (${sw} px${errs.length ? "; " + errs.join(" | ") : ""})`);
await b.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
