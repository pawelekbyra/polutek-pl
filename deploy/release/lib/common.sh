# Shared helpers for deploy/release/*.sh (sourced, not executed). Docs: docs/operations/RELEASE-PROCESS.md.
# shellcheck shell=bash

RELEASE_LIB="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
RB_HOME="${RB_HOME:-/opt/serwerek/releases}"            # manifests, logs, cost log, bare repo
APP_DIR="${APP_DIR:-/opt/serwerek/apps/polutek}"         # production compose project (deploy.sh, state files, .deploy.lock)
RB_TOKEN_FILE="${RB_TOKEN_FILE:-/root/.ai-secrets/secrets.env}"
RB_TOKEN_VAR="${RB_TOKEN_VAR:-HETZNER_API_TOKEN}"

log() { printf '[%s %s] %s\n' "${LOG_TAG:-release}" "$(date -u +%H:%M:%S)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

# Hetzner API token: read from the secrets file into the environment of ONE node process. Never printed, never
# on a command line (it would show in `ps`).
hc() {
  local tok
  tok="$(sed -n -E "s/^(export[[:space:]]+)?${RB_TOKEN_VAR}=//p" "$RB_TOKEN_FILE" 2>/dev/null | tail -n 1 | tr -d "\"'\r")"
  [[ -n "$tok" ]] || { log "ERROR: ${RB_TOKEN_VAR} not found in ${RB_TOKEN_FILE}" >&2; return 1; }
  HCLOUD_TOKEN="$tok" RB_PROD_IP="${RB_PROD_IP:-}" node "$RELEASE_LIB/hcloud.mjs" "$@"
}

# jget <json> <js expression on `d`>: tiny JSON reader (no jq on the server).
jget() { node -e 'const d=JSON.parse(process.argv[1]); const v=(new Function("d","return ("+process.argv[2]+")"))(d); process.stdout.write(v===undefined||v===null?"":(typeof v==="object"?JSON.stringify(v):String(v)))' "$1" "$2"; }

# Release ledger (lib/ledger.mjs): append-only, hash-chained proof of every manifest and deployment. One lock for all
# writers (release-build.sh holds .build.lock, release-deploy.sh .deploy.lock: different locks, same ledger).
#   ledger append --type build --manifest F | ledger verify [--manifest F]
RB_LEDGER="${RB_LEDGER:-$RB_HOME/ledger.jsonl}"
ledger() {
  local cmd="$1"; shift
  mkdir -p "$(dirname "$RB_LEDGER")"
  flock -w 60 "$RB_LEDGER.lock" node "$RELEASE_LIB/ledger.mjs" "$cmd" --ledger "$RB_LEDGER" "$@"
}

# Off-server anchor of the ledger head (K06-P7, lib/ledger.mjs: head / anchor-check). After every ledger line the head
# (epoch, seq, hash) goes to R2 as its own object $RB_ANCHOR_REMOTE/e<epoch>-<seq>-<hash>.json: bucket serwerek-backups,
# 14-day object lock, lifecycle 30 days. Same credentials and rclone setup as backup.sh (/etc/serwerek/backup.env:
# R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT); no new secret. Nothing here ever blocks a rollback.
#   ledger_anchor_push    0 = stored or already there, 1 = not stored (caller warns)
#   ledger_anchor_check   0 = local head = anchor, 2 = warning (R2 unreachable, no anchor, newer entries), 1 = MISMATCH
RB_ANCHOR="${RB_ANCHOR:-1}"                                    # 0 = off
RB_ANCHOR_ENV="${RB_ANCHOR_ENV:-/etc/serwerek/backup.env}"
RB_ANCHOR_REMOTE="${RB_ANCHOR_REMOTE:-R2:serwerek-backups/ledger-anchor}"

# rclone with the R2 remote from environment variables, exactly as backup.sh: the keys are read from RB_ANCHOR_ENV and
# exported in a subshell for ONE rclone run (never printed, never on a command line). rclone's own error text (it can
# name the endpoint) is not passed on; the exit code is (3 = "directory not found": no anchor written yet).
anchor_rclone() (
  local k v
  [[ -r "$RB_ANCHOR_ENV" ]] || { echo "cannot read $RB_ANCHOR_ENV" >&2; exit 90; }
  command -v rclone >/dev/null || { echo "rclone not installed" >&2; exit 91; }
  for k in R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_ENDPOINT; do
    v="$(sed -n -E "s/^(export[[:space:]]+)?${k}=//p" "$RB_ANCHOR_ENV" | tail -n 1 | tr -d "\"'\r")"
    [[ -n "$v" ]] || { echo "$k missing in $RB_ANCHOR_ENV" >&2; exit 92; }
    export "RCLONE_CONFIG_R2_${k#R2_}=$v"
  done
  export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_REGION=auto \
    RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
  timeout "${RB_ANCHOR_TIMEOUT:-30}" rclone "$@" --retries 2 --low-level-retries 3 -q 2>/dev/null
)

ledger_anchor_push() {
  [[ "$RB_ANCHOR" == 1 ]] || { echo "anchor: off (RB_ANCHOR=$RB_ANCHOR)"; return 0; }
  local h name tmp rc=0
  h="$(node "$RELEASE_LIB/ledger.mjs" head --ledger "$RB_LEDGER" 2>&1)" || { echo "anchor: ledger head not readable: $h"; return 1; }
  name="$(jget "$h" 'd.name')"
  [[ -n "$name" ]] || { echo "anchor: empty ledger, nothing to anchor"; return 0; }
  # Already there (the object lock refuses an overwrite anyway): done.
  if anchor_rclone lsf "$RB_ANCHOR_REMOTE/" --include "$name" 2>/dev/null | grep -qxF "$name"; then
    echo "anchor: $name already in R2"; return 0
  fi
  tmp="$(mktemp -d)"
  printf '{"schema":"polutek-ledger-anchor/1","epoch":%s,"seq":%s,"hash":"%s","ts":"%s","host":"%s"}\n' \
    "$(jget "$h" 'd.epoch')" "$(jget "$h" 'd.entries')" "$(jget "$h" 'd.head')" "$(date -u +%FT%TZ)" "$(hostname)" > "$tmp/$name"
  anchor_rclone copyto "$tmp/$name" "$RB_ANCHOR_REMOTE/$name" || rc=$?
  rm -rf "$tmp"
  if (( rc != 0 )); then echo "anchor: $name NOT stored in R2 (rclone exit $rc)"; return 1; fi
  echo "anchor: $name stored in R2"
  return 0
}

ledger_anchor_check() {
  [[ "$RB_ANCHOR" == 1 ]] || { echo "anchor: off (RB_ANCHOR=$RB_ANCHOR), not compared"; return 2; }
  local tmp out rc=0 status
  tmp="$(mktemp)"
  anchor_rclone lsf "$RB_ANCHOR_REMOTE/" > "$tmp" || rc=$?
  if (( rc == 3 )); then : > "$tmp"   # prefix does not exist yet: no anchor
  elif (( rc != 0 )); then rm -f "$tmp"; echo "anchor: R2 not reachable (exit $rc), local chain NOT compared with the off-server copy"; return 2; fi
  out="$(node "$RELEASE_LIB/ledger.mjs" anchor-check --ledger "$RB_LEDGER" --listing "$tmp" 2>&1)" || rc=$?
  rm -f "$tmp"
  status="$(jget "$out" 'd.status' 2>/dev/null || true)"
  case "$status" in
    ok) echo "anchor: $(jget "$out" 'd.message')"; return 0 ;;
    behind|none) echo "anchor: $(jget "$out" 'd.message')"; return 2 ;;
    mismatch) echo "anchor: MISMATCH: $(jget "$out" 'd.message')"; return 1 ;;
    *) echo "anchor: not compared: $out"; return 2 ;;
  esac
}

free_gb() { df -BG --output=avail "${1:-/}" | tail -n 1 | tr -dc '0-9'; }

# Absolute path of an existing file (relative paths resolve against the CURRENT directory); prints nothing and
# returns 1 when the file does not exist.
abs_manifest() { local p; p="$(readlink -f -- "$1" 2>/dev/null)" && [[ -f "$p" ]] && printf '%s' "$p"; }

# Work directories of release-build.sh (/run/release-build.XXXXXX: one-time SSH keys, build args). The build's trap
# removes its own; after kill -9 or a crash they stay. Removed here when the build that owns one is gone:
# its "pid" file names a process that no longer runs, or there is no pid file and the directory is older than 3 h.
#   clean_stale_workdirs [--dry-run]   prints one line per removed (or, with --dry-run, removable) directory
RB_WORK_ROOT="${RB_WORK_ROOT:-/run}"
clean_stale_workdirs() {
  local d pid dry="${1:-}"
  for d in "$RB_WORK_ROOT"/release-build.*; do
    [[ -d "$d" && ! -L "$d" ]] || continue
    pid="$(cat "$d/pid" 2>/dev/null || true)"
    if [[ "$pid" =~ ^[0-9]+$ ]]; then
      kill -0 "$pid" 2>/dev/null && continue   # owner still running (a reused pid only delays the cleanup)
    elif [[ -n "$(find "$d" -maxdepth 0 -mmin -180 2>/dev/null)" ]]; then
      continue
    fi
    if [[ "$dry" == --dry-run ]]; then echo "stale work dir: $d"; else rm -rf -- "$d" && echo "removed stale work dir: $d"; fi
  done
  return 0
}

# Run the calling script detached from the terminal (survives a dropped SSH session) with a log file, and follow
# the log. Ctrl+C stops only the follow, not the job. The job writes its exit code to "<log>.rc".
#   detach_self <logfile> "$@"   (no-op when already detached or RELEASE_FOREGROUND=1)
detach_self() {
  local logfile="$1"; shift
  [[ "${RELEASE_DETACHED:-}" == "1" || "${RELEASE_FOREGROUND:-}" == "1" ]] && return 0
  mkdir -p "$(dirname "$logfile")"
  : > "$logfile"; rm -f "$logfile.rc"
  RELEASE_DETACHED=1 RELEASE_LOG="$logfile" setsid nohup "$(readlink -f "$0")" "$@" >>"$logfile" 2>&1 </dev/null &
  local pid=$!
  printf 'running in background (pid %s), log: %s\n(Ctrl+C stops only this view; the job keeps running)\n' "$pid" "$logfile"
  tail --pid="$pid" -n +1 -f "$logfile" 2>/dev/null || true
  local rc; rc="$(cat "$logfile.rc" 2>/dev/null || echo 1)"
  exit "$rc"
}

# Called from the EXIT trap of a detached job.
write_rc() { [[ -n "${RELEASE_LOG:-}" ]] && printf '%s\n' "$1" > "$RELEASE_LOG.rc"; return 0; }

# Same telemetry row as deploy.sh (telemetry.job_run), best effort.
record_job() { # $1 job, $2 ok|fail, $3 started epoch, $4 detail
  local common="${SERWEREK_COMMON:-/opt/serwerek/scripts/common.sh}"
  if [[ -r "$common" ]]; then
    # shellcheck disable=SC1090
    ( . "$common" && job_run "$1" "$2" "$3" "$4" ) || true
  fi
  return 0
}
