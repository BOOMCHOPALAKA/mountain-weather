// scripts/summaries/check.mjs <wxDir> <summaries.json> [nowISO]: exits 1 on any problem. Runs in the Pages job after write.mjs.
// Every spot file in wxDir needs a summary; each summary is plain text the page can show as is.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const [wxDir, sumFile, nowIso] = process.argv.slice(2);   // nowIso: tests pin the clock; Pages omits it
const now = nowIso ? Date.parse(nowIso) : Date.now();
const s = JSON.parse(readFileSync(sumFile, "utf8"));
const bad = [];
if (!s.at || Number.isNaN(Date.parse(s.at)) || now - Date.parse(s.at) > 3600000) bad.push("missing or old at");
const ids = readdirSync(wxDir).filter((f) => f.endsWith(".json") && f !== "index.json" && !f.startsWith("b_"))
  .map((f) => { try { return JSON.parse(readFileSync(join(wxDir, f), "utf8")); } catch { return null; } }).filter((d) => d?.id && d.fc).map((d) => d.id).filter((id, i, all) => all.indexOf(id) === i);   // two Stratton files share one id
for (const id of ids) {
  const e = s.spots?.[id];
  if (!e || typeof e.text !== "string" || e.text.length < 40) { bad.push(`${id}: missing or short text`); continue; }
  if (e.text.split(/\s+/).length > 60) bad.push(`${id}: over 60 words`);
  if (/[—–]| - /.test(e.text)) bad.push(`${id}: has a dash`);
  if (/NaN|undefined|null/.test(e.text)) bad.push(`${id}: has a missing value`);
  if (e.cam !== false) bad.push(`${id}: cam must be false (no cam read without a model)`);
}
if (bad.length) { console.log(bad.slice(0, 40).join("\n")); process.exit(1); }
console.log(`OK: ${ids.length} spots`);
