#!/usr/bin/env bash
# One command from an open PR to production, for every release. Target: under 10 minutes for a change of the web app.
#   scripts/ops/ship.sh <PR number> [--sensitive-reviewed] [--owner-approved-deps] [--redeploy]
# Tests run once, on GitHub, on the PR (usually already green while the owner looks at the preview). Then: merge, check that
# main has exactly the tested content, CI report, build, backup + deploy, health.
# Every question is asked BEFORE the merge: payments / sign-in / access / database / video / infra need --sensitive-reviewed,
# package-lock.json needs --owner-approved-deps (deploy/release/lib/ci-github.mjs). Tests, docs and tooling never block.
# --redeploy: release even if nothing that runs in production changed. Docs: docs/operations/RELEASE-PROCESS.md.
set -euo pipefail
PR="${1:?usage: $0 <PR number> [--sensitive-reviewed] [--owner-approved-deps] [--redeploy]}"; shift
flags=(); redeploy=0
for a in "$@"; do case "$a" in
  --sensitive-reviewed|--owner-approved-deps) flags+=("$a") ;;
  --redeploy) redeploy=1 ;;
  *) echo "unknown option $a"; exit 2 ;;
esac; done
HOST="${SHIP_HOST:-serwerek}"
cd "$(git rev-parse --show-toplevel)"
t0=$(date +%s)
say() { echo "[ship +$(( $(date +%s) - t0 ))s] $*"; }
retry() { local i; for i in 1 2 3; do "$@" && return 0; sleep 5; done; return 1; }
remote() { ssh -o ConnectTimeout=15 "$HOST" "$@" < /dev/null; }
pr() { gh pr view "$PR" --json "$1" -q ".$1"; }
fetch() { git fetch -q origin main "+refs/pull/$PR/head:refs/ship/$PR"; head="$(git rev-parse "refs/ship/$PR")"; }
report() { node scripts/ops/ci-report-from-github.mjs --base "$base" ${flags[@]+"${flags[@]}"} "$@"; }
# Waits for the CI run of a commit; fails when it is red or never appears.
wait_ci() { # $1 commit, $2 event
  local run="" i
  for i in $(seq 1 30); do
    run="$(gh run list --workflow CI --commit "$1" --event "$2" --json databaseId -q '.[0].databaseId')"
    [[ -n "$run" ]] && break; sleep 5
  done
  [[ -n "$run" ]] || { echo "no CI run for $1"; return 1; }
  gh run watch "$run" --interval 10 >/dev/null 2>&1 || true
  [[ "$(gh run view "$run" --json conclusion -q .conclusion)" == success ]] || { echo "CI NOT GREEN (run $run)"; return 1; }
}

image="$(retry remote 'docker inspect polutek-app-1 --format "{{.Config.Image}}"')" || { echo "cannot reach $HOST: nothing done"; exit 1; }
base="$(sed 's/.*://; s/-b.*//' <<<"$image")"
fetch
state="$(pr state)"
if [[ "$state" == OPEN ]]; then
  if ! git merge-base --is-ancestor origin/main "$head"; then
    say "branch is behind main: updating it (CI runs again)"
    old="$head"; gh pr update-branch "$PR" >/dev/null || { echo "cannot update the branch (conflict?): nothing merged"; exit 1; }
    for _ in $(seq 1 12); do fetch; [[ "$head" != "$old" ]] && break; sleep 5; done
    [[ "$head" != "$old" ]] || { echo "GitHub did not update the branch: nothing merged"; exit 1; }
  fi
  rc=0; plan="$(report --sha "$head" --plan 2>&1)" || rc=$?
  say "production runs $base: $plan"
  if (( rc == 3 && !redeploy )); then
    # A docs-only PR has no CI run (paths-ignore in ci.yml).
    if git diff --name-only "origin/main...$head" | grep -qvE '^docs/|\.md$'; then wait_ci "$head" pull_request || exit 1; fi
    gh pr merge "$PR" --squash --match-head-commit "$head" >/dev/null; say "merged, no release needed"; exit 0
  fi
  (( rc == 0 || rc == 3 )) || { echo "nothing merged, nothing deployed"; exit 1; }
  wait_ci "$head" pull_request || { echo "nothing merged, nothing deployed"; exit 1; }
  say "CI green on the PR"
  gh pr merge "$PR" --squash --match-head-commit "$head" >/dev/null || [[ "$(pr state)" == MERGED ]] || { echo "cannot merge PR $PR"; exit 1; }
elif [[ "$state" != MERGED ]]; then echo "PR $PR is $state"; exit 1; fi

sha="$(gh pr view "$PR" --json mergeCommit -q .mergeCommit.oid)"
fetch
tree="$(git rev-parse "$sha^{tree}")"
if [[ "$(git rev-parse "$head^{tree}")" == "$tree" ]]; then src=(--pr-head "$head"); say "merged $sha: exactly what CI tested"
else say "main moved meanwhile: waiting for CI on main"; wait_ci "$sha" push || { echo "main has the commit, nothing deployed: fix or revert it"; exit 1; }; src=(); fi

out="$(report --sha "$sha" ${src[@]+"${src[@]}"})" || { echo "$out"; exit 1; }
file="$(sed -n 's/^OK: //p' <<<"$out")"
retry scp -q -o ConnectTimeout=15 "$file" "$HOST:/opt/serwerek/releases/ci-reports/$tree.json"
say "building and deploying"

result="$(ssh -o ConnectTimeout=15 -o ServerAliveInterval=30 "$HOST" "SHA=$sha bash -s" <<'REMOTE'
set -euo pipefail
# This script arrives on stdin: a command that reads stdin would swallow the rest of it and still exit 0.
main() {
cd /opt/serwerek/releases/tools
# A failed build prints its reason here: under `set -e` the captured output would otherwise be lost.
out=$(deploy/release/release-build.sh "$SHA") || { grep -v "gate:" <<<"$out" | tail -30; exit 1; }
pid=$(sed -n 's/.*pid \([0-9]*\)).*/\1/p' <<<"$out")
log=$(sed -n 's/.*log: \(.*\)$/\1/p' <<<"$out")
while kill -0 "$pid" 2>/dev/null; do sleep 2; done
M=$(grep -o '/opt/serwerek/releases/[^ ]*/manifest.json' "$log" | tail -1 || true)
[[ -n "$M" && -f "$M" ]] || { grep -v "gate:" "$log" | tail -20; exit 1; }
grep -E "web-only|timings" "$log" || true
RELEASE_FOREGROUND=1 deploy/release/release-deploy.sh "$M" > /tmp/ship-deploy.log 2>&1 || { tail -30 /tmp/ship-deploy.log; exit 1; }
tail -n 4 /tmp/ship-deploy.log
curl -fsS https://www.pawelperfect.com/api/health; echo
echo SHIPPED
}
main < /dev/null
REMOTE
)" || { echo "$result"; say "FAILED: check production (release-deploy.sh rolls back by itself when health fails)"; exit 1; }
echo "$result"
[[ "$result" == *SHIPPED* ]] || { say "FAILED: the server script did not finish, check production"; exit 1; }
say "done"
