// Runs every test suite and reports each one (Scott, 2026-12-29). A suite passes only with exit 0, no FAIL line and at
// least one PASS line. A suite with no counted checks is reported "not verified", never as a pass, and fails the run.
//   PW=/path/to/node_modules/playwright/index.mjs BASE=http://127.0.0.1:8797/ node tests/run-all.mjs [suite ...]
// SUITES_DIR picks another folder (the runner's own test uses it). Exit 1 when any suite failed or is not verified.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SKIP = new Set(["run-all.mjs", "om-fixtures.mjs"]);
// out: the suite's combined output. Returns { state: "passed" | "failed" | "not verified", pass, fail }.
export function classify(rc, out) {
  const pass = (out.match(/^PASS /gm) || []).length, fail = (out.match(/^FAIL /gm) || []).length;
  const state = rc !== 0 || fail ? "failed" : pass ? "passed" : "not verified";
  return { state, pass, fail };
}
export function runAll(dir, names = null) {
  const list = names?.length ? names : readdirSync(dir).filter((f) => f.endsWith(".mjs") && !SKIP.has(f)).sort();
  return list.map((f) => {
    const file = f.endsWith(".mjs") ? f : `${f}.mjs`;
    const r = spawnSync(process.execPath, [join(dir, file)], { encoding: "utf8", env: process.env, maxBuffer: 64 * 1024 * 1024 });
    return { suite: file.replace(/\.mjs$/, ""), ...classify(r.status ?? 1, `${r.stdout || ""}${r.stderr || ""}`) };
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const res = runAll(process.env.SUITES_DIR || dirname(fileURLToPath(import.meta.url)), process.argv.slice(2));
  for (const r of res) console.log(`${r.state.toUpperCase().padEnd(12)} ${r.suite.padEnd(16)} ${r.pass} pass, ${r.fail} fail`);
  const bad = res.filter((r) => r.state !== "passed");
  console.log(`\n${res.length - bad.length} of ${res.length} suites passed${bad.length ? `; not passed: ${bad.map((r) => `${r.suite} (${r.state})`).join(", ")}` : ""}`);
  process.exit(bad.length ? 1 : 0);
}
