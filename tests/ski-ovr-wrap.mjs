// The closed card's Overall and its reason stay together (Scott, 2026-12-27): at 390 px no line in a card header starts
// with "·", in Nearby and Best, light and dark. Run from the repo root:
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/ski-ovr-wrap.mjs
import { existsSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { useOpenMeteo } from "./om-fixtures.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
if (!existsSync("wx/index.json") || !readdirSync("wx").some((f) => f.startsWith("b_"))) execFileSync("node", ["scripts/wx/build.mjs", "wx"], { env: { ...process.env, OM_SYNTH: "1" } });
const { chromium } = await import(process.env.PW || "playwright");
const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const b = await chromium.launch({ channel: "chrome" });
// Every rendered line in each visible card header, as text, by grouping characters on their line box top.
const headLines = (p, list) => p.evaluate((list) => [...document.querySelectorAll(`${list} details.st-card`)].filter((d) => d.offsetParent).map((d) => {
  const head = d.querySelector("summary"), lines = new Map();
  const w = document.createTreeWalker(head, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) for (let i = 0; i < n.length; i++) {
    const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const box = r.getClientRects()[0];
    if (!box || box.width === 0) continue;
    const key = [...lines.keys()].find((t) => Math.abs(t - box.top) < 6) ?? box.top;
    lines.set(key, (lines.get(key) || []).concat([[box.left, n.data[i]]]));
  }
  return { id: d.dataset.id, lines: [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, cs]) => cs.sort((a, b) => a[0] - b[0]).map((c) => c[1]).join("").replace(/\s+/g, " ").trim()) };
}), list);
for (const cs of ["light", "dark"]) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: cs, geolocation: { latitude: 47.6062, longitude: -122.3321 }, permissions: ["geolocation"], serviceWorkers: "block" });
  await useOpenMeteo(c);
  const p = await c.newPage();
  await p.goto(BASE + "#ski", { waitUntil: "load" }); await p.waitForSelector("#st-cards details.st-card .st-ovr", { timeout: 40000 }); await p.waitForTimeout(2500);
  for (const [tab, list] of [["near", "#st-cards"], ["best", "#st-bestw"]]) {
    await p.click(`#st-nav [data-sec=${tab}]`); await p.waitForTimeout(tab === "best" ? 2500 : 800);
    const cards = await headLines(p, list);
    const bad = cards.flatMap((x) => x.lines.filter((l) => l.startsWith("·")).map((l) => `${x.id}: "${l}"`));
    const withOvr = cards.filter((x) => x.lines.some((l) => /Overall/.test(l)));
    ok(withOvr.length > 0 && bad.length === 0, `${cs} ${tab}: no card header line starts with "·" (${withOvr.length} cards; ${bad.slice(0, 3).join(" | ") || withOvr[0]?.lines.find((l) => /Overall/.test(l))})`);
    // The reason is one whole line right under the pill, not cut short and not in another column's way.
    const units = await p.evaluate((list) => [...document.querySelectorAll(`${list} details.st-card .st-ovl`)].filter((u) => u.offsetParent).map((u) => {
      const pill = u.querySelector(".st-ovr").getBoundingClientRect(), why = u.querySelector(".st-ovw"), w = why.getBoundingClientRect();
      const col = u.closest(".st-hmain").getBoundingClientRect();
      return { text: why.textContent, under: w.top >= pill.bottom - 1 && w.top - pill.bottom < 8, whole: why.scrollWidth <= why.clientWidth + 1, inside: w.right <= col.right + 0.5 && pill.right <= col.right + 0.5 };
    }), list);
    ok(units.length > 0 && units.every((u) => u.under && u.whole && u.inside && u.text.split(/[\s,]+/).filter(Boolean).length >= 2),
      `${cs} ${tab}: each Overall's reason sits whole right under it, inside the name column (${JSON.stringify(units.filter((u) => !(u.under && u.whole && u.inside)).slice(0, 2)) || ""} ${units[0]?.text})`);
  }
  await c.close();
}
await b.close();
console.log(`\n${passes} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
