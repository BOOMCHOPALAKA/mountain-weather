// Catch-up for the forecast files (Scott, 2026-12-31; docs/opensnow-compare.md rank 1). GitHub fired the hourly Pages
// schedule only 19 times in about 121 hours (12/26 to 12/31), so cards went 6 to 8 hours stale with no failed run.
// .github/workflows/wx-catchup.yml runs this on its own schedule: when the live wx/index.json is older than MAX_AGE_MS
// and no Pages run is queued or running, it prints "run" and the workflow dispatches pages.yml with the repository's
// GITHUB_TOKEN (workflow_dispatch events from GITHUB_TOKEN do start runs). No outside service, no added token.
//   node scripts/wx/catchup.mjs <index.json URL> <busy Pages runs>   ->  "run" or "skip: <why>"
export const MAX_AGE_MS = 2 * 3600000;
// at: index.json's "at" (ISO) or null when it could not be read; busy: Pages runs not yet completed.
export function decide(at, nowMs, busy, maxAge = MAX_AGE_MS) {
  if (busy > 0) return `skip: ${busy} Pages run(s) already queued or running`;
  const t = Date.parse(at ?? "");
  if (!Number.isFinite(t)) return "run";   // no readable index: rebuild
  const age = nowMs - t;
  return age > maxAge ? "run" : `skip: files are ${Math.round(age / 60000)} min old`;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const [url, busy = "0"] = process.argv.slice(2);
  let at = null;
  try { const r = await fetch(`${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`, { cache: "no-store" }); if (r.ok) at = (await r.json()).at; } catch { /* unreadable: decide() rebuilds */ }
  console.log(decide(at, Date.now(), Number(busy)));
}
