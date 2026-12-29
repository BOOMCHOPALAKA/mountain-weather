// tests/run-all.mjs reports a suite with no counted checks as "not verified", never as a pass (Scott, 2026-12-29).
//   node tests/run-all-check.mjs
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { classify } from "./run-all.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };

ok(classify(0, "PASS a\nPASS b\n").state === "passed", "exit 0 with PASS lines is passed");
ok(classify(0, "light errors 0\ndark errors 0\n").state === "not verified", "exit 0 with no PASS or FAIL lines is not verified");
ok(classify(0, "PASS a\nFAIL b\n").state === "failed", "a FAIL line is failed even with exit 0");
ok(classify(1, "PASS a\n").state === "failed", "a non-zero exit is failed");
ok(classify(0, "  PASS indented\nnotPASS x\n").state === "not verified", "only lines that start with PASS count");

const dir = mkdtempSync(join(tmpdir(), "runall-"));
writeFileSync(join(dir, "good.mjs"), 'console.log("PASS one");');
writeFileSync(join(dir, "logonly.mjs"), 'console.log("errors 0");');
writeFileSync(join(dir, "bad.mjs"), 'console.log("PASS one"); console.log("FAIL two"); process.exit(1);');
const r = spawnSync(process.execPath, [new URL("./run-all.mjs", import.meta.url).pathname], { encoding: "utf8", env: { ...process.env, SUITES_DIR: dir } });
ok(r.status === 1, `the run fails when a suite is not verified or failed (exit ${r.status})`);
ok(/^NOT VERIFIED\s+logonly/m.test(r.stdout) && /^PASSED\s+good/m.test(r.stdout) && /^FAILED\s+bad/m.test(r.stdout), `each suite gets its state:\n${r.stdout}`);
ok(/1 of 3 suites passed; not passed: bad \(failed\), logonly \(not verified\)/.test(r.stdout), "the summary names the suites that did not pass");
const only = spawnSync(process.execPath, [new URL("./run-all.mjs", import.meta.url).pathname, "good"], { encoding: "utf8", env: { ...process.env, SUITES_DIR: dir } });
ok(only.status === 0 && /1 of 1 suites passed/.test(only.stdout), "a run of passing suites exits 0");
console.log(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
