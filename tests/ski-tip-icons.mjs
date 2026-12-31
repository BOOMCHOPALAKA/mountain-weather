// The tip icon (Scott, 2026-12-28): every element with a tap-to-explain tip shows one small circled "i" right after its
// label, rendered by the shared tip component (tips.js). At 390 px on Nearby (closed and open), Best, Favorites and a
// spot page: each tip has exactly one icon on the same line as its label, a 44 px tap area that adds no layout, pills
// stay on one line, nothing leaves its card or the screen, and tapping the icon opens the tip. Run from the repo root:
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-tip-icons.mjs
// SHOTS=/dir also saves icons-closed.png and icons-open.png.
import { existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
if (!existsSync("wx/index.json") || !readdirSync("wx").some((f) => f.startsWith("b_"))) execFileSync("node", ["scripts/wx/build.mjs", "wx"], { env: { ...process.env, OM_SYNTH: "1" } });
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"], serviceWorkers: "block" });
await useOpenMeteo(c);
const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card summary", { timeout: 40000 });
const ALP = '#st-cards details.st-card[data-id="res_alpental"]';
await p.waitForSelector(`${ALP} .al-avy`, { timeout: 20000 }); await p.waitForTimeout(1000);

// Every visible tip in scope, measured.
const audit = (scope) => p.evaluate((scope) => {
  const PILL = ".st-alert, .st-q, .st-ovr, .bt, .bavy, .sp-bd";
  const lines = (el) => { const r = document.createRange(); r.selectNodeContents(el); const tops = []; for (const x of r.getClientRects()) if (x.width > 0 && x.height > 0 && !tops.some((t) => Math.abs(t - x.top) < 4)) tops.push(x.top); return tops.length; };
  const box = (el) => el.closest("details.st-card, .card, .sp-band-c, #st-spot, section") || document.body;
  const els = [...document.querySelectorAll(`${scope} [data-tip]`)].filter((el) => el.checkVisibility() && el.getClientRects().length);
  const bad = [];
  for (const el of els) {
    const name = `${el.dataset.tip} "${el.textContent.trim().slice(0, 24)}"`;
    const icons = el.querySelectorAll(".tip-i");
    if (icons.length !== 1) { bad.push(`${name}: ${icons.length} icons`); continue; }
    const i = icons[0], r = i.getBoundingClientRect();
    if (r.width < 10 || r.width > 18 || r.height < 10 || r.height > 18) bad.push(`${name}: icon ${r.width}x${r.height}`);
    // Same line as the text right before it (the icon never drops to a line of its own).
    const prev = i.previousSibling;
    if (prev) { const rg = document.createRange(); rg.selectNodeContents(prev.nodeType === 3 ? prev.parentNode : prev); if (prev.nodeType === 3) { rg.setStart(prev, 0); rg.setEnd(prev, prev.length); }
      const last = [...rg.getClientRects()].filter((x) => x.width > 0).at(-1);
      if (last && (r.top + r.height / 2 < last.top || r.top + r.height / 2 > last.bottom)) bad.push(`${name}: icon on its own line`); }
    if (el.matches(PILL) && lines(el) > 1) bad.push(`${name}: wraps to ${lines(el)} lines`);
    const cr = box(el).getBoundingClientRect();
    if (r.right > Math.min(cr.right, innerWidth) + 0.5 || r.left < Math.max(cr.left, 0) - 0.5) bad.push(`${name}: icon outside its card`);
  }
  // No visual line in a snow line starts with "·" (Scott, 2026-12-27), now that icons make it longer.
  for (const pl of document.querySelectorAll(`${scope} p.st-past`)) {
    if (!pl.checkVisibility()) continue;
    const w = document.createTreeWalker(pl, NodeFilter.SHOW_TEXT), lines = [];
    for (let t; (t = w.nextNode());) for (let k = 0; k < t.data.length; k++) {
      if (!t.data[k].trim()) continue;
      const rg = document.createRange(); rg.setStart(t, k); rg.setEnd(t, k + 1); const q = rg.getBoundingClientRect(), cy = (q.top + q.bottom) / 2;
      const ln = lines.find((l) => cy >= l.top && cy <= l.bottom);
      if (!ln) lines.push({ top: q.top, bottom: q.bottom, left: q.left, ch: t.data[k] });
      else if (q.left < ln.left) Object.assign(ln, { left: q.left, ch: t.data[k] });
    }
    for (const l of lines) if (l.ch === "·") bad.push(`snow line "${pl.textContent.trim().slice(0, 40)}": a line starts with ·`);
  }
  return { n: els.length, keys: [...new Set(els.map((e) => e.dataset.tip))].join(","), bad, sw: document.documentElement.scrollWidth };
}, scope);
const check = (a, where) => {
  ok(a.n > 0 && a.bad.length === 0, `${where}: every tip (${a.n}: ${a.keys}) has one icon after its label, no wrap, inside its card${a.bad.length ? "; " + a.bad.slice(0, 6).join(" | ") : ""}`);
  ok(a.sw <= 390, `${where}: no horizontal overflow (${a.sw} px)`);
};
// Tap the icon, then points 18 px right, left, above and below it (inside the 44 px area). A trigger or button under the
// finger always wins ("trg"); on plain space the nearest icon within 22 px wins ("near"), as tips.js does.
async function iconTap(sel, where) {
  const i = p.locator(`${sel} .tip-i`).first();
  if (!(await i.count())) { ok(false, `${where}: ${sel} has an icon to tap`); return; }
  // Center the icon, so the taps 18 px around it stay inside the viewport (the NOW / LATER card is taller, 2026-12-31).
  await i.evaluate((x) => x.scrollIntoView({ block: "center" })); await p.waitForTimeout(100);
  const r = await i.boundingBox(), card0 = await i.evaluate((x) => x.closest("details")?.open ?? null), key = await i.evaluate((x) => x.closest("[data-tip]").dataset.tip);
  const res = [];
  for (const [dx, dy] of [[0, 0], [18, 0], [-18, 0], [0, -18], [0, 18]]) {
    const x = r.x + r.width / 2 + dx, y = r.y + r.height / 2 + dy;
    const other = await p.evaluate(([x, y, key]) => { const h = document.elementFromPoint(x, y), t = h?.closest("[data-tip]"), btn = h?.closest("a, button, input, [role=tab]");
      if (t && t.dataset.tip !== key) return `trg:${t.dataset.tip}`;
      if (btn) return "button";
      // Plain space: the nearest icon within 22 px takes the tap (same rule as tips.js), which may be a neighbor's.
      let best = null, bd = Infinity;
      for (const i of document.querySelectorAll(".tip-i")) { const r = i.getBoundingClientRect(); if (!r.width) continue; const dx = Math.abs(x - r.left - r.width / 2), dy = Math.abs(y - r.top - r.height / 2);
        if (dx <= 22 && dy <= 22 && dx + dy < bd) { bd = dx + dy; best = i.closest("[data-tip]").dataset.tip; } }
      return best && best !== key ? `near:${best}` : ""; }, [x, y, key]);
    if (other === "button") { res.push("trg"); continue; }   // a real button keeps its own tap
    await p.mouse.click(x, y); await p.waitForTimeout(100);
    const got = await p.evaluate(() => { const t = document.getElementById("ww-tip"); return !t || t.hidden ? "" : document.querySelector('[data-tip][aria-expanded="true"]')?.dataset.tip || "?"; });
    const want = other.split(":")[1];
    res.push(other ? (got === want ? other.split(":")[0] : `stolen:${got}`) : got === key ? "ok" : `miss:${got || "none"}`);
    await p.keyboard.press("Escape"); await p.waitForTimeout(60);
  }
  const card1 = await i.evaluate((x) => x.closest("details")?.open ?? null);
  // 44 px wide: the center and 18 px left and right open this tip unless a real trigger or button is under the finger.
  // Above and below, lines can sit 24 px apart, so there the nearer icon takes the tap ("near").
  ok(res[0] === "ok" && res.slice(1, 3).every((x) => x === "ok" || x === "trg") && res.slice(3).every((x) => x === "ok" || x === "trg" || x === "near") && card0 === card1,
    `${where}: ${sel}'s icon opens its tip from a tap on it or 18 px to either side, never steals a neighbor's tap, and leaves the card as it was (${res.join(" ")})`);
}

// Nearby, closed cards.
check(await audit("#st-cards"), "Nearby closed");
for (const s of [".st-ovr", ".al-avy", ".st-asof", ".st-sect-n .st-sh > b", ".st-sect-l .st-sh > b", ".st-rng", ".st-q"]) await iconTap(`${ALP} ${s}`, "Nearby closed");
// The Updated ticker rewrites the text every minute; the icon comes back.
const tick = await p.evaluate(async (alp) => { const u = document.querySelector(`${alp} .st-upd`); u.textContent = "Updated 13 min ago"; await new Promise((r) => setTimeout(r, 50)); return u.querySelectorAll(".tip-i").length; }, ALP);
ok(tick === 1, `the icon comes back after the Updated ticker rewrites the text (${tick})`);
if (process.env.SHOTS) { await p.evaluate((alp) => document.activeElement?.blur() || scrollBy(0, document.querySelector(alp).getBoundingClientRect().top - 190), ALP); await p.screenshot({ path: `${process.env.SHOTS}/icons-closed.png` }); }

// Nearby, open card.
await p.locator(`${ALP} summary .st-name`).click(); await p.waitForTimeout(1200);
check(await audit(ALP), "Nearby open");
await iconTap(`${ALP} .st-rates > .st-rate:nth-child(2)`, "Nearby open");
await iconTap(`${ALP} .st-fact:nth-child(1) .st-fk`, "Nearby open");
if (process.env.SHOTS) {
  await p.evaluate((alp) => scrollBy(0, document.querySelector(`${alp} .st-rates`).getBoundingClientRect().top - 200), ALP);
  const i = await p.locator(`${ALP} .st-rates > .st-rate:nth-child(2) .tip-i`).boundingBox();
  await p.mouse.click(i.x + i.width / 2, i.y + i.height / 2); await p.waitForTimeout(150);
  await p.screenshot({ path: `${process.env.SHOTS}/icons-open.png` }); await p.keyboard.press("Escape");
}

// Best.
await p.click("#st-nav [data-sec=best]"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 }); await p.waitForTimeout(1500);
check(await audit("#st-bestw"), "Best");
await iconTap("#st-bestw details.st-card:not([open]) .st-ovr", "Best");

// Favorites.
await p.click("#st-nav [data-sec=near]"); await p.waitForTimeout(800);
const star = p.locator(`${ALP} [data-fav]`);
if (await star.count()) { await star.first().click(); await p.waitForTimeout(500); }
await p.click("#st-nav [data-sec=favs]"); await p.waitForTimeout(1500);
check(await audit("#st-favs"), "Favorites");

// Spot page.
await p.click("#st-nav [data-sec=near]"); await p.waitForTimeout(800);
await p.evaluate((alp) => { document.querySelector(alp).open = true; }, ALP); await p.waitForTimeout(400);
await p.locator(`${ALP} [data-spot-page]`).click(); await p.waitForSelector("#st-spot:not([hidden]) .sp-bands .sp-bh", { timeout: 20000 }); await p.waitForTimeout(1200);
check(await audit("#st-spot"), "Spot page");
await iconTap("#st-spot .sp-bd", "Spot page");

ok(errs.length === 0, `no page errors${errs.length ? ": " + errs.join(" | ") : ""}`);
await b.close();
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
