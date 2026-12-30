// Smoke test for scripts/shot.mjs (Scott, 2026-12-30): one run against the local server shoots the first Nearby card,
// writes the PNG, prints a JSON report with the card's text, and counts 0 Open-Meteo requests and 0 console errors.
// A second run with an unknown --spot must fail (exit 1) and say why. Open-Meteo is blocked inside shot.mjs.
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/shot-check.mjs
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "../scripts/shot.mjs";

const BASE = process.env.BASE || "http://127.0.0.1:8797/";
const SHOT = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "shot.mjs");
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) fails++; };
const run = (args) => {
  const r = spawnSync(process.execPath, [SHOT, "--url", BASE, ...args], { encoding: "utf8", env: process.env, maxBuffer: 16 * 1024 * 1024 });
  let j = null; try { j = JSON.parse(r.stdout); } catch {}
  return { rc: r.status, j, err: r.stderr };
};

const a = parseArgs(["--details", "--spot", "Hood", "--theme", "dark", "--url", "live"]);
ok(a.details === true && a.spot === "Hood" && a.theme === "dark" && a.width === 390 && a.list === "near", `flags parse with defaults (${JSON.stringify({ details: a.details, spot: a.spot, theme: a.theme, width: a.width, list: a.list })})`);
ok(/^https:\/\/boomchopalaka\.github\.io\/mountain-weather\/\?v=\d+$/.test(a.url), `--url live is the Pages site with a cache-busting query (${a.url})`);

const out = mkdtempSync(join(tmpdir(), "ww-shot-"));
const r = run(["--out", out]);
ok(r.rc === 0 && r.j?.ok === true, `a plain run exits 0 with ok true (rc ${r.rc}${r.j ? "" : `, no JSON: ${r.err.slice(0, 200)}`})`);
const png = join(out, "near-card.png");
ok(existsSync(png) && statSync(png).size > 5000 && r.j?.shots?.[0] === png, `the card shot is written where the report says (${r.j?.shots?.[0]})`);
ok(typeof r.j?.text === "string" && r.j.text.length > 20, `the report has the card's text (${(r.j?.text || "").slice(0, 80)})`);
ok(r.j?.openMeteo?.length === 0 && r.j?.consoleErrors?.length === 0 && r.j?.pageErrors?.length === 0 && r.j?.sideways === false && r.j?.headClear === true, `0 Open-Meteo requests, 0 console and page errors, no sideways scroll, card head clear of the sticky header (${JSON.stringify({ om: r.j?.openMeteo?.length, console: r.j?.consoleErrors, page: r.j?.pageErrors, sideways: r.j?.sideways, headClear: r.j?.headClear })})`);

const bad = run(["--out", out, "--spot", "No Such Spot zzz"]);
ok(bad.rc === 1 && bad.j?.ok === false && bad.j.pageErrors.some((e) => /no card containing "No Such Spot zzz"/.test(e)), `an unknown --spot exits 1 and names the missing card (rc ${bad.rc}, ${JSON.stringify(bad.j?.pageErrors)})`);
process.exit(fails ? 1 : 0);
