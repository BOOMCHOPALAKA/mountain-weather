// scripts/wx/build.mjs failure handling, with no network: fetch is replaced by a stub that serves synthetic data and
// fails on cue. Checks: a network error ("fetch failed") is retried and the batch still lands; a batch that keeps
// failing is listed in the job summary and in index.json's missing list. Run: node tests/wx-build.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const dir = mkdtempSync(join(tmpdir(), "wxb-"));
const stub = join(dir, "stub.mjs");
// FAIL_PLAN: "n:m" fails the n-th request (1-based) m times in a row with a socket error, like undici's "fetch failed".
writeFileSync(stub, `
const { synthFor } = await import(${JSON.stringify(new URL("./om-fixtures.mjs", import.meta.url).href)});
const [n, m] = (process.env.FAIL_PLAN || "0:0").split(":").map(Number);
let calls = 0, req = 0, left = m;
globalThis.fetch = async (url) => {
  calls++;
  if (calls === n || (calls > n && left > 0 && calls <= n + m)) { left--; if (left >= 0) throw new TypeError("fetch failed", { cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }) }); }
  return new Response(JSON.stringify(synthFor(String(url))), { status: 200 });
};`);
const run = (plan, out) => execFileSync("node", ["--import", stub, "scripts/wx/build.mjs", out], { encoding: "utf8",
  env: { ...process.env, FAIL_PLAN: plan, WX_BACKOFF_SCALE: "0.001", GITHUB_STEP_SUMMARY: join(out + ".md") } });
let out = join(dir, "a"); let log = run("3:1", out);
ok(/try 1 failed \(fetch failed · UND_ERR_SOCKET · other side closed\)/.test(log) && /0 failed, 0 missing/.test(log), `one socket error is retried with its cause logged and nothing is missing (${log.trim().split("\n").pop()})`);
// Requests 1-4 are the 30 places (chunks of 25 and 5; places and areas never share a chunk); 5 is the first areas chunk.
out = join(dir, "b"); log = run("5:4", out);
const idx = JSON.parse(readFileSync(join(out, "index.json"), "utf8")), sum = readFileSync(out + ".md", "utf8");
ok(idx.missing.length === 25 && idx.failed === 25, `a batch that fails 4 times is reported missing (${idx.missing.length} missing, ${idx.failed} failed)`);
ok(/### Failed batches\n- chunk 3 \(25 spots\): fetch failed · UND_ERR_SOCKET/.test(sum) && /### Missing spots/.test(sum) && sum.split("\n").filter((l) => l.startsWith("- ") && l.includes("(")).length >= 26, "the job summary lists the failed batch with its cause and every missing spot");
rmSync(dir, { recursive: true, force: true });
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
