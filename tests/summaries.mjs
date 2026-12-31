// scripts/summaries/write.mjs, with no network and no AI: hand-made forecast files go in, exact sentences come out.
// Also checks that no workflow calls Gemini or needs its key (Scott, 2026-12-25: "do no ai").
// Run: node tests/summaries.mjs
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { summaryText, writeAll } from "../scripts/summaries/write.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const eq = (got, want, m) => ok(got === want, `${m}${got === want ? "" : `\n  got:  ${got}\n  want: ${want}`}`);

// A spot in Pacific time (UTC-8). "Now" is Thu 2026-12-24 08:30 local; the file holds Mon 12-21 00:00 to Mon 12-28.
const MODELS = ["ecmwf_ifs", "gfs_seamless", "icon_seamless", "gem_seamless"];
const OFF = -8 * 3600, NOW = Date.parse("2026-12-24T16:30:00Z");
const times = [...Array(8 * 24).keys()].map((i) => new Date(Date.parse("2026-12-21T00:00:00Z") + i * 3600000).toISOString().slice(0, 16));
const idx = (t) => times.indexOf(t);
// snow(t, i) -> inches for model i at local time t; temp(t) and frz(t) are the same for every model.
function file({ snow = () => 0, temp = () => 25, frz = () => 1500, wind = () => 10, gust = () => 15, cloud = () => 50, vis = () => 16000 } = {}) {
  const hourly = { time: times };
  MODELS.forEach((m, i) => {
    hourly[`snowfall_${m}`] = times.map((t) => snow(t, i));
    hourly[`temperature_2m_${m}`] = times.map((t) => temp(t));
    hourly[`freezing_level_height_${m}`] = times.map((t) => frz(t));
  });
  const aux = { utc_offset_seconds: OFF, hourly: { time: times, wind_speed_10m: times.map(wind), wind_gusts_10m: times.map(gust), cloud_cover: times.map(cloud), visibility: times.map(vis) } };
  return { at: new Date(NOW).toISOString(), id: "fixture", fc: { utc_offset_seconds: OFF, hourly }, aux };
}
const inWin = (t, a, b) => t >= a && t < b;

// 1. A storm: 0.5 to 1 in an hour across models Thu night (12-24 18:00 to 12-25 06:00), cold, windy afternoons.
const storm = file({
  snow: (t, i) => (inWin(t, "2026-12-24T18:00", "2026-12-25T06:00") ? [0.5, 0.75, 1, 0.75][i] : 0),
  temp: (t) => (+t.slice(11, 13) >= 12 && +t.slice(11, 13) < 16 ? 28 : 20),
  frz: () => 900,   // ft, so the snow level sits far below mid mountain
  wind: (t) => (+t.slice(11, 13) >= 12 ? 30 : 12), gust: (t) => (+t.slice(11, 13) >= 12 ? 45 : 20),
  cloud: (t) => (t.startsWith("2026-12-26") ? 10 : 90),
});
// Cold snow (20 to 28°F) reads about twice Open-Meteo's fixed 7:1 depth since ratio.js (Scott, 2026-12-31).
eq(summaryText(storm, 5000, NOW),
  "13 to 26 inches in the next 24 hours, most of it tonight. Snow quality estimate: powder. Best weather window: Saturday morning, good weather. Next 24 hours: 20 to 28°F at mid mountain, wind up to 30 mph, gusts 45.",
  "storm: snow range across models, timing (3 day total left out when it equals the 24 h), quality, window, temp and wind");

// 2. Warm and wet: the same snow, but the freezing level is above the spot, so the estimate says rain.
const rain = file({ snow: (t) => (inWin(t, "2026-12-24T12:00", "2026-12-24T18:00") || inWin(t, "2026-12-26T00:00", "2026-12-26T04:00") ? 0.5 : 0), temp: () => 34, frz: () => 7000,
  cloud: (t) => (+t.slice(11, 13) >= 12 ? 20 : 60) });
eq(summaryText(rain, 4000, NOW),
  "3 inches in the next 24 hours, 5 over 3 days, most of it this afternoon. Snow quality estimate: rain at mid mountain. Best weather window: this afternoon, good weather. Next 24 hours: near 34°F at mid mountain, wind up to 10 mph, gusts 15.",
  "rain: 24 h and 3 day amounts, timing, rain estimate, the clearer half day");

// 3. Dry ahead after a storm in the last 3 days.
const dry = file({ snow: (t) => (t.startsWith("2026-12-22") ? 0.5 : 0), cloud: () => 5 });
eq(summaryText(dry, 5000, NOW),
  "No new snow in the next 3 days. The last 3 days brought 24 inches. Snow quality estimate: settling recent snow. Best weather window: this morning, good weather. Next 24 hours: near 25°F at mid mountain, wind up to 10 mph, gusts 15.",
  "dry: no snow ahead, what the last 3 days brought, settling snow");

// 3b. The same storm at 30°F while it snows reads dense new snow (Scott, 2026-12-29: temperature at elevation).
const dense = file({ snow: (t, i) => (inWin(t, "2026-12-24T18:00", "2026-12-25T06:00") ? [0.5, 0.75, 1, 0.75][i] : 0), temp: () => 30, frz: () => 3000 });
ok(/Snow quality estimate: dense new snow\./.test(summaryText(dense, 5000, NOW) || ""), `30°F snow reads dense new snow (${summaryText(dense, 5000, NOW)?.match(/Snow quality[^.]*/)?.[0]})`);

// 4. The afternoon is past: at 4:30 PM, "this afternoon" is not offered.
const late = Date.parse("2026-12-25T00:30:00Z");
ok(!/this (morning|afternoon)/.test(summaryText(dry, 5000, late)), `after 4 PM the window skips today (${summaryText(dry, 5000, late).match(/Best weather window: [^.]*/)?.[0]})`);
ok(summaryText({ fc: null }, 5000, NOW) === null, "a file with no forecast gives no summary");
ok(summaryText(storm, 5000, NOW) === summaryText(storm, 5000, NOW), "the same input gives the same text");

// writeAll and check.mjs over a folder: one entry per spot id, the shape totals.js reads.
const dir = mkdtempSync(join(tmpdir(), "sum-")), wx = join(dir, "wx");
mkdirSync(wx);
writeFileSync(join(wx, "47.4000_-121.4000_4500.json"), JSON.stringify({ ...storm, id: "alpental" }));
writeFileSync(join(wx, "44.0000_-121.7000_7000.json"), JSON.stringify({ ...dry, id: "osm:Mt. Bachelor|OR" }));
writeFileSync(join(wx, "index.json"), "{}");
writeFileSync(join(wx, "b_alpental.json"), "{}");
const all = writeAll(wx, NOW);
ok(Object.keys(all).join(",") === "at,spots" && all.at === new Date(NOW).toISOString(), "output keeps the { at, spots } shape");
ok(Object.keys(all.spots).sort().join(",") === "alpental,osm:Mt. Bachelor|OR" && Object.values(all.spots).every((e) => typeof e.text === "string" && e.cam === false), "one { text, cam: false } per spot id; index and band files are skipped");
const out = join(dir, "summaries.json");
// The CLI runs get the same pinned clock, so the result does not depend on the day the suite runs.
const NOW_ISO = new Date(NOW).toISOString();
execFileSync("node", ["scripts/summaries/write.mjs", wx, out, NOW_ISO]);
ok(execFileSync("node", ["scripts/summaries/check.mjs", wx, out, NOW_ISO], { encoding: "utf8" }).startsWith("OK: 2 spots"), "check.mjs passes the written file");
writeFileSync(out, JSON.stringify({ at: NOW_ISO, spots: { alpental: { text: "Snow is coming — a lot of it, more than forty characters.", cam: false } } }));
let failed = false; try { execFileSync("node", ["scripts/summaries/check.mjs", wx, out, NOW_ISO], { encoding: "utf8" }); } catch (e) { failed = /has a dash/.test(e.stdout) && /Bachelor.*missing/.test(e.stdout); }
ok(failed, "check.mjs fails a missing spot and a dash");

// No AI in any workflow or in the summaries scripts.
// Comment lines are left out: they may say what was removed. Steps, env and secrets are what run.
const code = (t) => t.split("\n").filter((l) => !/^\s*(#|\/\/)/.test(l)).join("\n");
const wf = readdirSync(".github/workflows").map((f) => [f, code(readFileSync(join(".github/workflows", f), "utf8"))]);
ok(wf.every(([, t]) => !/gemini|GEMINI_API_KEY|claude -p|anthropic|openai/i.test(t)), `no workflow calls Gemini or another model (${wf.map(([f]) => f).join(", ")})`);
ok(readdirSync("scripts/summaries").every((f) => !/gemini|prompt/i.test(f)) && readdirSync("scripts/summaries").every((f) => !/gemini|claude -p|GEMINI_API_KEY|fetch\(/i.test(code(readFileSync(join("scripts/summaries", f), "utf8")))), "scripts/summaries has no Gemini or model call");
const pages = Object.fromEntries(wf)["pages.yml"];
ok(/node scripts\/summaries\/write\.mjs wx summaries\.json/.test(pages) && pages.indexOf("summaries/write.mjs") > pages.indexOf("wx/build.mjs") && pages.indexOf("summaries/write.mjs") < pages.indexOf("upload-pages-artifact"), "pages.yml writes summaries.json after the forecast files and before the upload");
console.log(`\n${passes} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
