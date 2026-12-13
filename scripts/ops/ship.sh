#!/usr/bin/env bash
# One command from an open PR to production on the fast path (look / text / frontend changes).
#   scripts/ops/ship.sh <PR number>
# Merges the PR, waits for CI on main (the only test run), writes the CI report, builds and deploys.
# Refuses (nothing deployed) when CI is red or the diff needs the full path (docs/operations/RELEASE-PROCESS.md).
set -euo pipefail
PR="${1:?usage: $0 <PR number>}"
HOST="${SHIP_HOST:-serwerek}"
cd "$(git rev-parse --show-toplevel)"
t0=$(date +%s)
say() { echo "[ship +$(( $(date +%s) - t0 ))s] $*"; }

gh pr merge "$PR" --squash --delete-branch >/dev/null 2>&1 || [[ "$(gh pr view "$PR" --json state -q .state)" == MERGED ]] \
  || { echo "cannot merge PR $PR"; exit 1; }
sha="$(gh pr view "$PR" --json mergeCommit -q .mergeCommit.oid)"
base="$(ssh "$HOST" 'docker inspect polutek-app-1 --format "{{.Config.Image}}"' | sed 's/.*://; s/-b.*//')"
git fetch -q origin main
git cat-file -e "$base^{commit}" 2>/dev/null || git fetch -q --unshallow origin
say "merged $sha, production runs $base; waiting for CI on main"

run=""
for _ in $(seq 1 30); do
  run="$(gh run list --workflow CI --commit "$sha" --event push --json databaseId -q '.[0].databaseId')"
  [[ -n "$run" ]] && break; sleep 5
done
[[ -n "$run" ]] || { echo "no CI run for $sha"; exit 1; }
gh run watch "$run" --exit-status --interval 15 >/dev/null 2>&1 || { echo "CI FAILED (run $run): nothing deployed, main has the commit, fix or revert it"; exit 1; }
say "CI green"

out="$(node scripts/ops/ci-report-from-github.mjs --sha "$sha" --base "$base")" || { echo "$out"; exit 1; }
report="$(sed -n 's/^OK: //p' <<<"$out")"
tree="$(git rev-parse "$sha^{tree}")"
scp -q "$report" "$HOST:/opt/serwerek/releases/ci-reports/$tree.json"
say "building and deploying"

result="$(ssh -o ServerAliveInterval=30 "$HOST" "SHA=$sha bash -s" <<'REMOTE'
set -euo pipefail
# This script arrives on stdin: a command that reads stdin would swallow the rest of it and still exit 0.
main() {
cd /opt/serwerek/releases/tools
out=$(deploy/release/release-build.sh "$SHA")
pid=$(sed -n 's/.*pid \([0-9]*\)).*/\1/p' <<<"$out")
log=$(sed -n 's/.*log: \(.*\)$/\1/p' <<<"$out")
while kill -0 "$pid" 2>/dev/null; do sleep 10; done
M=$(grep -o '/opt/serwerek/releases/[^ ]*/manifest.json' "$log" | tail -1 || true)
[[ -n "$M" && -f "$M" ]] || { grep -v "gate:" "$log" | tail -20; exit 1; }
grep -E "web-only|timings" "$log" || true
RELEASE_FOREGROUND=1 deploy/release/release-deploy.sh "$M" > /tmp/ship-deploy.log 2>&1 || { tail -30 /tmp/ship-deploy.log; exit 1; }
tail -n 4 /tmp/ship-deploy.log
curl -s https://www.pawelperfect.com/api/health; echo
echo SHIPPED
}
main < /dev/null
REMOTE
)" || { echo "$result"; say "FAILED: not deployed"; exit 1; }
echo "$result"
[[ "$result" == *SHIPPED* ]] || { say "FAILED: the server script did not finish, check production"; exit 1; }
say "done"
