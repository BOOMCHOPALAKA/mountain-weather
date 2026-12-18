#!/usr/bin/env bash
# scripts/summaries/run.sh: the scheduled summaries job (launchd on the Mac, or .github/workflows/summaries.yml; every 2 hours 5 AM to 9 PM PT).
# Runs in its own clone. Gathers facts, has Claude (claude -p, Scott's subscription) write summaries.json, checks it,
# commits only summaries.json and pushes to main.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH:/usr/bin:/bin"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
echo "== $(TZ=America/Los_Angeles date)"
git pull --rebase -q origin main
WORK="$(mktemp -d /tmp/mw-summaries.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT
node scripts/summaries/gather.mjs "$WORK"
PROMPT="$(sed "s|FACTS_PATH|$WORK/facts.json|" scripts/summaries/prompt.md)"
# One retry: the second pass gets the checker's violations.
for try in 1 2; do
  # GitHub Actions sets GEMINI_API_KEY and uses Gemini; the Mac's launchd job has no key and keeps using claude -p.
  if [ -n "${GEMINI_API_KEY:-}" ]; then
    printf '%s' "$PROMPT" > "$WORK/prompt.txt"
    node scripts/summaries/gemini.mjs "$WORK/facts.json" "$WORK/prompt.txt" "$WORK/raw.txt"
  else
    claude -p "$PROMPT" --allowedTools Read --add-dir "$WORK" --output-format text < /dev/null > "$WORK/raw.txt"
  fi
  node -e '
const fs=require("fs");const raw=fs.readFileSync(process.argv[1],"utf8");const m=raw.match(/\{[\s\S]*\}/);if(!m){console.error("no JSON in reply");process.exit(1)}
const o=JSON.parse(m[0]);o.at=new Date().toISOString();fs.writeFileSync(process.argv[2],JSON.stringify(o,null,1)+"\n")' "$WORK/raw.txt" "$WORK/summaries.json"
  if CHECK="$(node scripts/summaries/check.mjs "$WORK/facts.json" "$WORK/summaries.json")"; then echo "$CHECK"; break; fi
  echo "check failed (try $try): $CHECK"
  [ "$try" = 2 ] && exit 1
  PROMPT="$PROMPT

Your last answer failed these checks. Fix exactly these and answer again:
$CHECK"
done
# Skip the commit when the takeaways match what is live and that copy is under 5 hours old (the page drops a
# summary after 6), so a run every 30 minutes adds a commit only when the text changed.
if node -e '
const fs=require("fs");let a;try{a=JSON.parse(fs.readFileSync("summaries.json"))}catch{process.exit(1)}
const b=JSON.parse(fs.readFileSync(process.argv[1]));
process.exit(JSON.stringify(a.spots)===JSON.stringify(b.spots)&&Date.now()-Date.parse(a.at)<5*3600e3?0:1)' "$WORK/summaries.json"; then
  echo "no change"; exit 0
fi
cp "$WORK/summaries.json" summaries.json
git add summaries.json
if git diff --cached --quiet; then echo "no change"; exit 0; fi
[ "$(git diff --cached --name-only)" = "summaries.json" ] || { echo "refusing: other files staged"; exit 1; }
git commit -q -m "summaries: $(TZ=America/Los_Angeles date '+%Y-%m-%d %H:%M') PT"
git push -q origin HEAD:main || { git pull --rebase -q origin main && git push -q origin HEAD:main; }
echo "pushed summaries.json"
