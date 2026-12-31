// scripts/wx/build.mjs failure handling, with no network: fetch is replaced by a stub that serves synthetic data and
// fails on cue. Checks: a network error ("fetch failed") is retried and the batch still lands; a batch that keeps
// failing is listed in the job summary and in index.json's missing list. Since 2026-12-31: a failed batch gets one more
// try at the end (backfill), and requests are paced under the per-minute limit. Run: node tests/wx-build.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const dir = mkdtempSync(join(tmpdir(), "wxb-"));
const stub = join(dir, "stub.mjs");
// FAIL_PLAN: "n:m[,n:m]" fails requests n to n+m-1 (1-based) with a socket error, like undici's "fetch failed".
writeFileSync(stub, `
const { synthFor } = await import(${JSON.stringify(new URL("./om-fixtures.mjs", import.meta.url).href)});
const plan = (process.env.FAIL_PLAN || "0:0").split(",").map((x) => x.split(":").map(Number));
let calls = 0;
globalThis.fetch = async (url) => {
  calls++;
  if (plan.some(([n, m]) => calls >= n && calls < n + m)) throw new TypeError("fetch failed", { cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }) });
  return new Response(JSON.stringify(synthFor(String(url))), { status: 200 });
};`);
const run = (plan, out, extra = {}) => execFileSync("node", ["--import", stub, "scripts/wx/build.mjs", out], { encoding: "utf8",
  env: { ...process.env, FAIL_PLAN: plan, WX_BACKOFF_SCALE: "0.001", GITHUB_STEP_SUMMARY: join(out + ".md"), ...extra } });
let out = join(dir, "a"); let log = run("3:1", out);
ok(/try 1 failed \(fetch failed · UND_ERR_SOCKET · other side closed\)/.test(log) && /0 failed, 0 missing/.test(log), `one socket error is retried with its cause logged and nothing is missing (${log.trim().split("\n").pop()})`);
// Requests 1-4 are the 30 places (chunks of 25 and 5; places and areas never share a chunk); 5 is the first areas chunk.
// It fails 4 tries (5-8); the other 10 area chunks are requests 9-28; the backfill retries it as requests 29 onward.
out = join(dir, "c"); log = run("5:4", out);
let ix = JSON.parse(readFileSync(join(out, "index.json"), "utf8"));
ok(/chunk 3 failed \(fetch failed.*tried again at the end/.test(log) && /backfill chunk 3: 25 spots written/.test(log) && ix.missing.length === 0 && ix.failed === 0 && ix.backfilled === 25,
  `a batch that fails 4 times is written on the backfill pass (${ix.backfilled} backfilled, ${ix.failed} failed, ${ix.missing.length} missing)`);
out = join(dir, "b"); log = run("5:4,29:4", out);
const idx = JSON.parse(readFileSync(join(out, "index.json"), "utf8")), sum = readFileSync(out + ".md", "utf8");
ok(idx.missing.length === 25 && idx.failed === 25, `a batch that fails 4 times is reported missing (${idx.missing.length} missing, ${idx.failed} failed)`);
ok(/### Failed batches\n- chunk 3 \(25 spots\): fetch failed · UND_ERR_SOCKET/.test(sum) && /### Missing spots/.test(sum) && sum.split("\n").filter((l) => l.startsWith("- ") && l.includes("(")).length >= 26, "the job summary lists the failed batch with its cause and every missing spot");
// Pacing: with a 60-call minute, the 4 places requests (25 + 5 spots, about 62 and 12 weighted calls) cannot all go at once.
out = join(dir, "d"); log = run("0:0", out, { WX_PER_MIN: "60" });
ix = JSON.parse(readFileSync(join(out, "index.json"), "utf8"));
ok(/pacing: \d+ weighted calls in the last minute; waiting \d+ s/.test(log) && ix.failed === 0 && ix.missing.length === 0, `requests wait for room under the per-minute limit and every spot still lands (${(log.match(/pacing:/g) || []).length} waits)`);
out = join(dir, "e"); log = run("0:0", out);
const w = +(log.match(/weighted calls ([\d.]+)/) || [])[1];
ok(w > 450 && /pacing:/.test(log) && !/HTTP 429/.test(log), `a full run (${w} weighted calls) is spread past one minute under the default 450 a minute`);
rmSync(dir, { recursive: true, force: true });
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
