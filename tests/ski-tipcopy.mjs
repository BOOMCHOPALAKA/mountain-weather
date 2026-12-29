// Snow quality tip copy (Scott, 2026-12-29): every snow quality and surface tag has its own tip, 2 sentences at most
// and 170 characters at most, that says what the tag means and then "We estimate" or "Based on" how we get it, never
// "it types" or "it reads". Powder day needs POW_IN (6) inches or more at 28°F or colder, and its tip says so.
//   node tests/ski-tipcopy.mjs
import { readFileSync } from "node:fs";
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const B = await import("../best.js");
const { TIPS, QUALITY_TIP = {} } = await import("../tips.js");
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const MAX = 170;
const sentences = (s) => (s.match(/[.!?](?=\s|$)/g) || []).length;
const tip = (key, q) => (typeof TIPS[key] === "function" ? TIPS[key]({ dataset: { q } }) : TIPS[key]);

// Every tag key the code can show: Q_LABEL (totals.js), surfaceNow() labels and COND (best.js), plus "light".
const src = readFileSync(new URL("../best.js", import.meta.url), "utf8") + readFileSync(new URL("../totals.js", import.meta.url), "utf8");
const keys = (re) => [...(src.match(re)?.[1] || "").matchAll(/(\w+):/g)].map((m) => m[1]);
const all = new Set(["light", ...keys(/const Q_LABEL = \{([^}]*)\}/), ...keys(/const COND = \{([\s\S]*?)\};/), ...keys(/const SURF_COND = \{([^}]*)\}/),
  ...[...(src.match(/export function surfaceNow[\s\S]*?\n\}/)?.[0] || "").matchAll(/\["(\w+)", "/g)].map((m) => m[1])]);
ok(all.size >= 20, `found the tag keys (${[...all].join(" ")})`);
for (const k of all) for (const key of ["quality", "condtag"]) {
  const s = tip(key, k) || "";
  ok(QUALITY_TIP[k] && s.length <= MAX && sentences(s) >= 1 && sentences(s) <= 2 && /\b(We estimate|Based on)\b/.test(s) && !/it (types|reads)/i.test(s) && !/[—–]| - /.test(s),
    `${key} tip for "${k}": its own copy, ${s.length} chars, ${sentences(s)} sentences, says how we estimate it`);
}
for (const key of ["quality", "condtag", "cond"]) { const s = tip(key, "nope"); ok(s.length <= MAX && sentences(s) <= 2 && !/it (types|reads)/i.test(s), `${key} general tip is short (${s.length} chars)`); }

// The powder threshold, in code and in the copy.
ok(B.POW_IN === 6, `POW_IN is 6 (${B.POW_IN})`);
ok(B.snowKind(5.9, 4000, 25) === "fresh" && B.snowKind(6, 4000, 25) === "pow" && B.snowKind(6, 4000, 28) === "pow", "6 in or more at 28°F or colder is a powder day, 5.9 in is not");
ok(B.snowKind(10, 4000, 29) === "dense" && B.snowKind(1, 4000, 20) === "fresh", "warmer than 28°F is never a powder day, and 1 in is only fresh snow");
const pow = tip("quality", "pow");
ok(/^6″ or more/.test(pow) && /next 24 hrs/.test(pow) && /cold, dry/.test(pow) && /28°F or colder/.test(pow) && !/1″/.test(pow), `Powder day tip leads with 6″ or more in the next 24 hrs, cold and dry (${pow})`);
ok(/on the day shown/.test(tip("condtag", "pow")), "the Best card's Powder tip names the day shown");
const doc = readFileSync(new URL("../docs/snow-quality.md", import.meta.url), "utf8");
ok(/no official standard/i.test(doc) && /support\.opensnow\.com\/faq\/how-to-read-the-10-day-weather-chart/.test(doc), "docs/snow-quality.md says there is no official standard and cites OpenSnow's 6 in powder alert");

console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
