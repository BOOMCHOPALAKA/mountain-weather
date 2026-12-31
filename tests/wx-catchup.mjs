// Refresh reliability (Scott, 2026-12-31; docs/opensnow-compare.md rank 1): the catch-up decision, and the schedules
// that keep the forecast files fresh without an outside service. Run: node tests/wx-catchup.mjs
import { readFileSync } from "node:fs";
import { decide, MAX_AGE_MS } from "../scripts/wx/catchup.mjs";
let fails = 0, passes = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); c ? passes++ : fails++; };
const now = Date.parse("2026-12-31T07:10:00Z");
ok(MAX_AGE_MS === 2 * 3600000, "the catch-up threshold is 2 hours");
ok(decide("2026-12-31T00:59:50Z", now, 0) === "run", `files from 4:59 PM checked at 11:10 PM PST start a run (${decide("2026-12-31T00:59:50Z", now, 0)})`);
ok(/^skip: 70 min old|^skip: files are 70 min old/.test(decide("2026-12-31T06:00:00Z", now, 0)), `files 70 minutes old do not (${decide("2026-12-31T06:00:00Z", now, 0)})`);
ok(/^skip: 1 Pages run/.test(decide("2026-12-31T00:59:50Z", now, 1)), `a queued or running Pages run is never doubled (${decide("2026-12-31T00:59:50Z", now, 1)})`);
ok(decide(null, now, 0) === "run", "an unreadable index starts a run");
const pages = readFileSync(".github/workflows/pages.yml", "utf8"), cu = readFileSync(".github/workflows/wx-catchup.yml", "utf8");
const crons = (y) => [...y.matchAll(/cron: "([^"]+)"/g)].map((m) => m[1]);
const minutes = (y) => crons(y).flatMap((c) => c.split(" ")[0].split(",").map(Number));
ok(minutes(pages).length >= 2 && minutes(pages).every((m) => m >= 5 && m <= 55), `Pages runs at least twice an hour, away from the top of the hour (${crons(pages).join(" / ")})`);
ok(minutes(cu).length >= 3 && minutes(cu).every((m) => m >= 5 && m <= 55), `the catch-up checks at least 3 times an hour, away from the top of the hour (${crons(cu).join(" / ")})`);
ok(/actions: write/.test(cu) && /gh workflow run pages\.yml/.test(cu) && /github\.token/.test(cu) && !/secrets\./.test(cu), "the catch-up dispatches pages.yml with the repository's own GITHUB_TOKEN and no added secret");
console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
