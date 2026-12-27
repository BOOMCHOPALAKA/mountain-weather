// Favorites and the other lists share one source of truth (friend's report, 2026-12-27): "when you favorite something,
// it no longer appears in your Nearby. And when you un-favorite them, they don't drop off your fav list."
// Checks at 390 px on Open-Meteo fixtures: a starred Nearby spot stays in Nearby with a filled star; un-starring on
// Favorites removes the card from that tab (it used to move into Viewing right above); a Best card's star works for
// every spot (the star handler used to look only in some lists); every card shows the same star state; reload keeps it.
// Run: PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-favs.mjs
import { useOpenMeteo } from "./om-fixtures.mjs";
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/", SHOTS = process.env.SHOTS || "";
const b = await chromium.launch({ channel: "chrome" });
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"], serviceWorkers: "block" });
await useOpenMeteo(c);
const p = await c.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
const tab = async (t) => { await p.click(`#st-nav [data-sec=${t}]`); await p.waitForTimeout(t === "best" ? 2500 : 700); await p.evaluate(() => scrollTo(0, 0)); };
// Visible cards for one id: where they are and what their star says.
const cards = (id) => p.evaluate((id) => [...document.querySelectorAll(`details.st-card[data-id="${CSS.escape(id)}"]`)].filter((d) => d.offsetParent !== null)
  .map((d) => ({ in: d.parentElement.closest("[id]")?.id, star: d.querySelector(".st-x")?.getAttribute("aria-pressed") ?? "none" })), id);
const favCount = () => p.evaluate(() => (JSON.parse(localStorage.getItem("mw3:snow-favs") || "[]")).length);
const shot = async (n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };

await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card", { timeout: 40000 }); await p.waitForTimeout(2500);
const A = await p.locator("#st-cards details.st-card").first().getAttribute("data-id");
await shot("1-nearby");
await p.locator(`#st-cards details.st-card[data-id="${A}"] [data-fav]`).click(); await p.waitForTimeout(800);
await shot("2-nearby-after-star");
let at = await cards(A);
ok(at.some((x) => x.in === "st-cards" && x.star === "true"), `a starred Nearby spot stays in Nearby with a filled star (${A}: ${JSON.stringify(at)})`);
ok(await favCount() === 1, "the star saved one favorite");

await tab("favs"); at = await cards(A);
ok(at.length === 1 && at[0].in === "st-favs" && at[0].star === "true", `Favorites shows it once, starred (${JSON.stringify(at)})`);
await shot("3-favs");
await p.locator(`#st-favs details.st-card[data-id="${A}"] [data-unfav]`).click(); await p.waitForTimeout(800);
await shot("4-favs-after-unstar");
at = await cards(A);
ok(at.length === 0, `un-starring removes it from the Favorites tab, Viewing included (${JSON.stringify(at)})`);
ok(await favCount() === 0 && /^Favorites$/.test((await p.locator("#st-nav [data-sec=favs]").textContent()).trim()), "the favorite is gone from storage and the tab count");

await tab("near"); at = await cards(A);
ok(at.length === 1 && at[0].in === "st-cards" && at[0].star === "false", `back on Nearby it shows once with an empty star (${JSON.stringify(at)})`);

// Best: star every one of the 5 cards. Each must be saved and show filled on Best and on Favorites.
await tab("best"); await p.waitForSelector("#st-bestw details.st-card", { timeout: 40000 });
const ids = await p.locator("#st-bestw details.st-card").evaluateAll((ds) => ds.map((d) => d.dataset.id));
for (const id of ids) { const s = p.locator(`#st-bestw details.st-card[data-id="${id}"] [data-fav]`); if (await s.count()) { await s.click(); await p.waitForTimeout(500); } }
const bestStars = await p.locator("#st-bestw details.st-card .st-x").evaluateAll((xs) => xs.map((x) => x.getAttribute("aria-pressed")));
ok(await favCount() === ids.length && bestStars.every((s) => s === "true"), `every Best card's star saves it (${await favCount()} of ${ids.length} saved; stars ${bestStars.join(",")})`);
await tab("favs");
ok((await p.locator("#st-favs details.st-card").count()) === ids.length, "Favorites lists every starred Best spot");

// Viewing: a searched spot starred from its Viewing card shows a filled star there right away.
await tab("near"); await p.fill("#st-q", "Mission Ridge"); await p.waitForSelector("#st-res [data-pick]", { timeout: 20000 }); await p.locator("#st-res [data-pick]").first().click(); await p.waitForTimeout(1500);
const V = await p.locator("#st-view details.st-card").first().getAttribute("data-id");
await p.locator(`#st-view details.st-card[data-id="${V}"] [data-fav]`).click(); await p.waitForTimeout(800);
at = await cards(V);
ok(at.length >= 1 && at.every((x) => x.star === "true"), `a Viewing card starred from search shows a filled star everywhere it shows (${V}: ${JSON.stringify(at)})`);

// Reload: stored favorites still match every card on Nearby and Best.
await p.reload({ waitUntil: "load" }); await p.waitForTimeout(3000); await tab("near");
const mismatch = await p.evaluate(() => { const f = new Set(JSON.parse(localStorage.getItem("mw3:snow-favs") || "[]").map((s) => s.id));
  return [...document.querySelectorAll("details.st-card")].filter((d) => d.offsetParent !== null && d.querySelector(".st-x")).filter((d) => (d.querySelector(".st-x").getAttribute("aria-pressed") === "true") !== f.has(d.dataset.id)).map((d) => d.dataset.id); });
ok(mismatch.length === 0, `after reload every Nearby star matches the saved favorites (${JSON.stringify(mismatch)})`);
ok(errs.length === 0, `no page errors (${errs.join(" | ")})`);
console.log(`\n${passes} pass, ${fails} fail`);
await b.close(); process.exit(fails ? 1 : 0);
