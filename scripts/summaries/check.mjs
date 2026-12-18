// scripts/summaries/check.mjs <facts.json> <summaries.json>: exits 1 on any problem.
import { readFileSync } from "node:fs";
const facts = JSON.parse(readFileSync(process.argv[2]));
const s = JSON.parse(readFileSync(process.argv[3]));
const bad = [];
if (!s.at || Number.isNaN(Date.parse(s.at))) bad.push("missing at");
for (const f of facts.spots) {
  const e = s.spots?.[f.id];
  if (!e || typeof e.text !== "string" || e.text.length < 40) { bad.push(`${f.id}: missing or short text`); continue; }
  if (e.text.split(/\s+/).length > 45) bad.push(`${f.id}: over 45 words`);
  // Live numbers belong in Current conditions only (Scott, 2026-12-17): no temps, wind speeds, visibility or inch amounts.
  if (/°|\bmph\b|\bvisibility\b|\d+(\.\d+)?\s*(in\b|inch|")|\b\d+\s*(mi|miles)\b/i.test(e.text)) bad.push(`${f.id}: restates a live number`);
  if (/[—–]| - /.test(e.text)) bad.push(`${f.id}: has a dash`);
  if (e.cam && !f.cams.some((c) => c.file)) bad.push(`${f.id}: cam true but no still was fetched`);
}
if (bad.length) { console.log(bad.join("\n")); process.exit(1); }
console.log("OK");
