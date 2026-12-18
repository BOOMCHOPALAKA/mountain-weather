// scripts/summaries/gather.mjs
// Builds the facts for the six default resorts with the page's own code (totals.js, extras.js) and saves each cam still.
//   node scripts/summaries/gather.mjs <outDir>     -> <outDir>/facts.json and <outDir>/cams/*.jpg
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { summarize, forecast, depth } from "../../totals.js";
import { CAMS, currentUrl, nowFacts, nwsText, avalanche } from "../../extras.js";

const out = process.argv[2];
if (!out) { console.error("usage: node gather.mjs <outDir>"); process.exit(2); }
mkdirSync(join(out, "cams"), { recursive: true });
const UA = { "User-Agent": "mountain-weather summaries (github.com/BOOMCHOPALAKA/mountain-weather)" };
const getJson = async (url) => { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`); return r.json(); };

const P = JSON.parse(readFileSync(new URL("../../places.json", import.meta.url)));
const spots = Object.keys(CAMS).map((id) => {
  const p = P.places.find((x) => x.id === id);
  const pt = p.points.find((x) => x.role === "Mid");
  return { id, name: p.title, lat: pt.lat, lon: pt.lon, elev_ft: pt.elev_ft, snotel: p.snotel?.[0] || null,
    avy: { center: p.avalanche.center, zone: p.avalanche.zone } };
});
const fc = await forecast(spots);
const cur = await getJson(currentUrl(spots)).then((d) => (Array.isArray(d) ? d : [d]));
const facts = [];
for (const [i, s] of spots.entries()) {
  const sum = summarize(fc[i]);
  const cams = [];
  for (const [k, c] of CAMS[s.id].stills.entries()) {
    try {
      const r = await fetch(c.url, { headers: UA });
      if (!r.ok || !(r.headers.get("content-type") || "").startsWith("image/")) throw new Error(`HTTP ${r.status}`);
      const file = join(out, "cams", `${s.id}-${k}.jpg`);
      writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      cams.push({ name: c.name, file, fetchedAt: new Date().toISOString(), lastModified: r.headers.get("last-modified") });
    } catch (e) { cams.push({ name: c.name, error: String(e.message || e) }); }
  }
  const safe = (p) => p.catch((e) => ({ error: String(e.message || e) }));
  facts.push({
    id: s.id, name: s.name, mid_elev_ft: s.elev_ft,
    now: nowFacts(cur[i]?.current),
    nws_today_tonight: await safe(nwsText(s, getJson)),
    snow_next: { h24: sum.h24.range, d5: sum.d5.range, d10: sum.d10.range, daily: sum.next.map((d) => ({ day: d.day, mean: d.range?.mid ?? null, hi: d.range?.hi ?? null })) },
    snow_level_next24_ft: sum.snowLevel, freezing_level_now_ft: sum.frzNow,
    past_3_days: sum.days,
    snotel: await safe(depth(s)),
    avalanche: await safe(avalanche(s, getJson)),
    cams,
  });
}
writeFileSync(join(out, "facts.json"), JSON.stringify({ at: new Date().toISOString(), units: "inches, ft, °F, mph", spots: facts }, null, 1));
console.log(`gather: ${facts.length} spots, ${facts.flatMap((f) => f.cams).filter((c) => c.file).length} cam stills`);
