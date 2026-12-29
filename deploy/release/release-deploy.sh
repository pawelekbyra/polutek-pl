#!/usr/bin/env bash
# Activate a release built by release-build.sh (images already loaded here). Does NOT build anything.
# Docs: docs/operations/RELEASE-PROCESS.md. The old ./deploy.sh in $APP_DIR stays the emergency path.
#
# Usage (on the production server, as root):
#   release-deploy.sh <manifest.json>                       checks -> backup -> migrations -> app -> encoder/collector
#                                                           -> admin panel (when the manifest has it, see below)
#   release-deploy.sh <manifest.json> --check               only checks + list of pending migrations (changes nothing)
#   release-deploy.sh <manifest.json> --stop-before-migrate checks + backup + pending migrations, then stop
#   release-deploy.sh --rollback [<manifest.json>]          back to the previous release (or the given one); ALWAYS
#                                                           allowed: no proof needed, only the local images
#   release-deploy.sh --sync-env                            write .env image lines (APP, MIGRATOR, ENCODER, COLLECTOR,
#                                                           ADMIN) from the .current-* state files
#                                                           (run after any deploy made with the old deploy.sh;
#                                                           deploy and rollback below re-sync .env themselves, on
#                                                           success AND on failure)
# Rollback safety: if the new image (deploy) or the rollback target (--rollback) is not healthy, the app goes back to
#   the last healthy image from the state files (what ran before, then .current-image, .previous-image) and health is
#   checked again; the state files then stay unchanged. Manifest paths may be relative to the current directory.
# Options (env): RD_MIN_FREE_GB=5, RD_BACKUP=full|dump (full = /opt/serwerek/scripts/backup.sh + pre-deploy dump),
#   RD_DRAIN_ENCODER=1 (stop the encoder before migrations: video-schema migrations), HEALTH_TIMEOUT=150, KEEP_RELEASES=3,
#   RD_PUBLIC_URL=https://www.pawelperfect.com/api/health, RELEASE_FOREGROUND=1 (do not detach),
#   RD_ADMIN=auto|1|0, RD_ADMIN_SCRIPT (default $APP_DIR/deploy-admin.sh).
# Release pointers: $RB_HOME/.current-release / .previous-release name the manifests of the running / previous release.
#   --rollback moves them too: to the manifest it rolled back to, or, when no manifest is given and none matches the image
#   (image from the old deploy.sh), .current-release is removed. A second `--rollback` then goes back where it came from.
#   When the old deploy.sh ran since (.current-release no longer matches .current-image), the target is .previous-image.
# Services on rollback: a full manifest names its encoder / collector / panel. A web-only manifest names none, so the ones
#   that ran with it are used (services.env next to the manifest, written when a release stops running; without that file:
#   the images from before the release that is running now, or the current ones when that release is web-only too).
# Release proof (K06-P5): before anything changes (also with --check) the manifest must be recorded in the append-only
#   ledger $RB_HOME/ledger.jsonl (lib/ledger.mjs: whole hash chain intact, same manifest sha256, tag, commit, image IDs).
#   A successful deploy and every rollback add a line (best effort: a ledger problem never blocks a rollback).
# K06-P7: deploy and --check also compare the local chain with its off-server anchor in R2 (lib/common.sh:
#   ledger_anchor_check): a mismatch stops (nothing changed), R2 unreachable / no anchor is a warning. A manifest built
#   with RB_ALLOW_NO_CI=1 shows "OVERRIDE ..." and a warning. Every new ledger line is anchored in R2 (best effort).
# Admin panel (K06-P6): a manifest with an admin image (polutek-admin:<tag>) updates the panel after the app is healthy,
#   through deploy-admin.sh <tag> (lock inherited, no build: the image comes from the release; its own health check and
#   rollback to the previous panel image; state files .current-admin-image / .previous-admin-image, .env ADMIN_IMAGE).
#   A failing panel never fails the release (the site is already live): warning "panel", panel stays on its old image.
#   RD_ADMIN=auto (default: only when a panel is already deployed here, i.e. .current-admin-image exists), 1 (also start
#   a panel that is not deployed yet), 0 (never touch the panel). --rollback <manifest> takes the panel back to that
#   manifest's panel image when it is still on disk; --rollback without a manifest leaves the panel alone
#   (panel only: ./deploy-admin.sh x --rollback).
# Telemetry: a real deploy / rollback is the job "deploy"; `--check` (changes nothing) is the job "deploy-check", so the
#   admin panel does not count it as a deployment.
# Shares .deploy.lock with deploy.sh / deploy-admin.sh. State files (.current-image, .previous-image, ...) are the same
# ones deploy.sh uses, so `./deploy.sh <tag> --rollback` keeps working after a release and vice versa.
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/lib/common.sh"
LOG_TAG=release-deploy

arg1="${1:-}"; arg2="${2:-}"
job=deploy     # telemetry.job_run name of this run; a check-only run is not a deployment (see header)
[[ "$arg1" != --* && "$arg2" == --check ]] && job=deploy-check
[[ -n "$arg1" ]] || die "usage: $0 <manifest.json> [--check|--stop-before-migrate] | --rollback [<manifest.json>] | --sync-env"
# Manifest paths are resolved HERE, before the script detaches and before `cd $APP_DIR`: a relative path used to be
# resolved against $APP_DIR and the script ended with exit 1 and no message.
if [[ "$arg1" == --rollback ]]; then
  [[ -z "$arg2" ]] || arg2="$(abs_manifest "$arg2")" || die "no such manifest: ${2} (from $PWD)"
else
  [[ "$arg1" == --* ]] || arg1="$(abs_manifest "$arg1")" || die "no such manifest: ${1} (from $PWD)"
fi
set -- "$arg1" ${arg2:+"$arg2"}
detach_self "$RB_HOME/logs/deploy-$(date -u +%Y%m%dT%H%M%S).log" "$@"

HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-150}"
START_SETTLE="${START_SETTLE:-5}"
KEEP_RELEASES="${KEEP_RELEASES:-3}"
RD_MIN_FREE_GB="${RD_MIN_FREE_GB:-5}"
RD_BACKUP="${RD_BACKUP:-full}"
RD_PUBLIC_URL="${RD_PUBLIC_URL:-https://www.pawelperfect.com/api/health}"
BACKUP_KEEP="${BACKUP_KEEP:-10}"
RD_ADMIN="${RD_ADMIN:-auto}"
RD_ADMIN_SCRIPT="${RD_ADMIN_SCRIPT:-$APP_DIR/deploy-admin.sh}"
unset ADMIN_IMAGE   # set only by a manifest (eval of manifest.mjs env), never inherited from the caller
started=$(date +%s)
warnings=()
summary="?"
touched=0      # 1 once this run may have changed which containers run: .env is then re-synced on ANY exit
env_written=0

finish() {
  local rc=$?
  # Keep .env (APP_IMAGE=... lines for a manual `docker compose up -d`) in step with the state files, also after a
  # failure or an automatic rollback (sync-env is part of every deploy/rollback, not a separate step).
  if (( touched && !env_written )); then ( write_env ) || log "WARN: .env image lines not updated (run $0 --sync-env)"; fi
  if (( rc == 0 )); then record_job "$job" ok "$started" "release: $summary${warnings:+ WITH WARNINGS: ${warnings[*]}}"
  else record_job "$job" fail "$started" "release: $summary (exit $rc)"; fi
  write_rc "$rc"
  exit "$rc"
}
trap finish EXIT

cd "$APP_DIR"
exec 9>.deploy.lock
flock -n 9 || die "another deploy is running (lock $APP_DIR/.deploy.lock)"
for f in app.env docker-compose.yml; do [[ -f "$f" ]] || die "missing $APP_DIR/$f"; done

# ---------- helpers (same behaviour as deploy.sh) ----------
wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT)) cid status
  while (( SECONDS < deadline )); do
    cid="$(docker compose ps -q app 2>/dev/null || true)"
    if [[ -n "$cid" ]]; then
      status="$(docker inspect -f '{{if .State.Running}}{{.State.Health.Status}}{{else}}stopped{{end}}' "$cid" 2>/dev/null || echo unknown)"
      [[ "$status" == healthy ]] && { log "app healthy ($1)"; return 0; }
    fi
    sleep 3
  done
  return 1
}
start_app() { APP_IMAGE="$1" docker compose up -d --no-deps app; }
service_running() {
  local cid; sleep "$START_SETTLE"
  cid="$(docker compose ps -q "$1" 2>/dev/null || true)"
  [[ -n "$cid" && "$(docker inspect -f '{{.State.Status}}' "$cid" 2>/dev/null || true)" == running ]]
}
start_optional() { # $1 service (encoder|collector), $2 env var, $3 env file, $4 image; 0 ok, 1 failed, 2 not configured
  [[ -f "$3" ]] || { log "$3 missing, $1 not started"; return 2; }
  docker image inspect "$4" >/dev/null 2>&1 || { log "WARN: $1 image $4 missing"; return 1; }
  [[ "$1" == encoder ]] && { mkdir -p /opt/serwerek/data/video-work && chown 1000:1000 /opt/serwerek/data/video-work 2>/dev/null || true; }
  if env "$2=$4" docker compose up -d --no-deps "$1" && service_running "$1"; then log "$1 running on $4"; return 0; fi
  log "WARN: $1 failed to start on $4"; return 1
}
promote() { # $1 state suffix ("" | -worker | -collector), $2 new image
  local cur; cur="$(cat ".current$1-image" 2>/dev/null || true)"
  [[ "$cur" == "$2" ]] && return 0
  [[ -n "$cur" ]] && printf '%s' "$cur" > ".previous$1-image"
  printf '%s' "$2" > ".current$1-image"
}
readiness_check() {
  local token body svc cid code
  token="$(grep -E '^HEALTHCHECK_TOKEN=' app.env 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"\r' || true)"
  if [[ -n "$token" ]]; then
    body="$(printf 'header = "x-health-token: %s"\n' "$token" | curl -sS -m 10 -K - http://127.0.0.1:3000/api/health 2>/dev/null || true)"
    if grep -Eq '"database"[[:space:]]*:[[:space:]]*"ok"' <<<"$body"; then log "readiness: database ok"
    else log "WARN: readiness: database not confirmed"; warnings+=("readiness: database"); fi
  fi
  for svc in redis srh; do
    cid="$(docker compose ps -q "$svc" 2>/dev/null || true)"; [[ -z "$cid" ]] && continue
    [[ "$(docker inspect -f '{{.State.Status}}' "$cid" 2>/dev/null)" == running ]] && log "readiness: $svc running" \
      || { log "WARN: $svc not running"; warnings+=("$svc not running"); }
  done
  code="$(curl -s -o /dev/null -m 15 -w '%{http_code}' "$RD_PUBLIC_URL" || true)"
  if [[ "$code" == 200 ]]; then log "public check: $RD_PUBLIC_URL = 200"
  else log "WARN: public check $RD_PUBLIC_URL = $code"; warnings+=("public health $code"); fi
}
# .env holds SRH_TOKEN (secret): keep every other line, rewrite only our image lines. Values are never printed.
write_env() { # from the state files, so .env always matches what runs
  local tmp; tmp="$(mktemp "$APP_DIR/.env.XXXXXX")"; chmod 600 "$tmp"
  [[ -f .env ]] && grep -vE '^(APP_IMAGE|MIGRATOR_IMAGE|ENCODER_IMAGE|COLLECTOR_IMAGE|ADMIN_IMAGE|# release-deploy)' .env > "$tmp" || true
  {
    echo "# release-deploy: image lines below are written by deploy/release/release-deploy.sh (--sync-env)"
    local v
    v="$(cat .current-image 2>/dev/null || true)"; [[ -n "$v" ]] && echo "APP_IMAGE=$v"
    v="$(cat .current-migrator-image 2>/dev/null || true)"; [[ -n "$v" ]] && echo "MIGRATOR_IMAGE=$v"
    v="$(cat .current-worker-image 2>/dev/null || true)"; [[ -n "$v" ]] && echo "ENCODER_IMAGE=$v"
    v="$(cat .current-collector-image 2>/dev/null || true)"; [[ -n "$v" ]] && echo "COLLECTOR_IMAGE=$v"
    v="$(cat .current-admin-image 2>/dev/null || true)"; [[ -n "$v" ]] && echo "ADMIN_IMAGE=$v"
  } >> "$tmp"
  mv -f "$tmp" .env
  env_written=1
  log ".env image lines updated from state files"
}
# After a failed start of $1: bring back the last image known to be healthy, so the site is never left on a broken
# image. Candidates in order: $2 (what ran before this command), then .current-image and .previous-image (state files
# only ever name images that passed health). Sets `recovered`. 0 = some candidate is healthy again, 1 = none.
recovered=""
recover_app() { # $1 failed image, $2 image that ran before
  local failed="$1" cand seen=" $1 "
  for cand in "$2" "$(cat .current-image 2>/dev/null || true)" "$(cat .previous-image 2>/dev/null || true)"; do
    [[ -n "$cand" && "$seen" != *" $cand "* ]] || continue
    seen+="$cand "
    docker image inspect "$cand" >/dev/null 2>&1 || { log "recovery: $cand is not on this server, skipped"; continue; }
    log "recovery: $failed is not healthy, starting $cand"
    if start_app "$cand" && wait_healthy "$cand"; then recovered="$cand"; return 0; fi
    log "recovery: $cand is not healthy either"
  done
  return 1
}
# Image ref of kind $2 (app|worker|collector|admin) in manifest $1; prints nothing when there is none.
image_ref_of() { node -e 'try{process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1])).images?.[process.argv[2]]?.ref||"")}catch{}' "$1" "$2" 2>/dev/null || true; }
# Manifest (under $RB_HOME) of the release whose app image is $1; prints nothing when there is none (an image built
# by the old deploy.sh has no manifest).
manifest_for_image() {
  local m
  for m in "$RB_HOME"/*/manifest.json; do
    [[ -f "$m" ]] || continue
    [[ "$(image_ref_of "$m" app)" == "$1" ]] && { printf '%s' "$m"; return 0; }
  done
  return 0
}
# Manifest of the release that runs now: .current-release, but only while its app image is the one in .current-image (the
# old deploy.sh changes images without moving the pointer). Prints nothing otherwise.
running_release() {
  local m; m="$(cat "$RB_HOME/.current-release" 2>/dev/null || true)"
  [[ -n "$m" && -f "$m" && "$(image_ref_of "$m" app)" == "$(cat .current-image 2>/dev/null || true)" ]] && printf '%s' "$m"
  return 0
}
# Before the running release is replaced: note next to its manifest which encoder / collector / panel ran with it.
save_services() {
  local m kind var v out=""
  m="$(running_release)"; [[ -n "$m" ]] || return 0
  for kind in worker:ENCODER_IMAGE collector:COLLECTOR_IMAGE admin:ADMIN_IMAGE; do
    var="${kind#*:}"; v="$(cat ".current-${kind%:*}-image" 2>/dev/null || true)"
    [[ -z "$v" ]] || out+="$var=$v"$'\n'
  done
  printf '%s' "$out" > "$(dirname "$m")/services.env" || log "WARN: services of the running release not recorded"
  return 0
}
# Image of service $2 (worker|collector|admin, env name $3) for a rollback whose manifest does not name it.
# $1 = target manifest when it is web-only ("" otherwise), $4 = manifest of the running release ("" = unknown).
rollback_service() {
  local web_target="$1" kind="$2" var="$3" running="$4" v="" cur
  cur="$(cat ".current-$kind-image" 2>/dev/null || true)"
  [[ -z "$web_target" ]] || v="$(sed -n "s/^$var=//p" "$(dirname "$web_target")/services.env" 2>/dev/null | tail -n 1)"
  if [[ -n "$v" ]]; then :
  elif [[ -n "$running" && "$(manifest_mode "$running")" == web ]]; then v="$cur"   # a web release changed no service
  elif [[ -n "$running" && "$cur" != "$(image_ref_of "$running" "$kind")" ]]; then v="$cur"   # it never brought its own up
  else v="$(cat ".previous-$kind-image" 2>/dev/null || true)"; fi
  printf '%s' "$v"
}

# Point .current-release at manifest $1 ("" = the running image has no manifest: remove the pointer instead of leaving
# it on a release that no longer runs). The release that ran before becomes .previous-release.
point_release() {
  local cur; cur="$(cat "$RB_HOME/.current-release" 2>/dev/null || true)"
  [[ "$cur" == "$1" ]] && return 0
  [[ -n "$cur" ]] && printf '%s' "$cur" > "$RB_HOME/.previous-release"
  if [[ -n "$1" ]]; then printf '%s' "$1" > "$RB_HOME/.current-release"; else rm -f "$RB_HOME/.current-release"; fi
  return 0
}
manifest_mode() { node -e 'try{process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1])).mode||""))}catch{}' "$1" 2>/dev/null || true; }
release_of() { node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(m.tag)' "$1"; }

# Ledger line for what went live; best effort (never fails a deploy or a rollback that already happened).
ledger_note() { # $1 deploy|rollback, $2 manifest ("" = none), $3 app image
  local out
  if out="$(ledger append --type "$1" ${2:+--manifest "$2"} --image "$3" 2>&1)"; then log "ledger: $1 recorded $out"
  else log "WARN: ledger: $1 not recorded: $out"; warnings+=("ledger"); return 0; fi
  # Off-server anchor of the new head (K06-P7); R2 down is a warning only.
  if out="$(ledger_anchor_push 2>&1)"; then log "$out"; else log "WARN: $out"; warnings+=("ledger anchor"); fi
  return 0
}

# Panel from the release (see header). 0 = updated, already current or not to be touched; 1 = not updated (deploy-admin.sh
# put the previous panel image back, or could not run): the caller adds a warning, the release itself stays OK.
deploy_panel() { # $1 panel image ref from the manifest ("" = the release has no panel)
  local img="$1" tag cur
  [[ -n "$img" ]] || { log "panel: not part of this release (no admin image in the manifest), not touched"; return 0; }
  cur="$(cat .current-admin-image 2>/dev/null || true)"
  case "$RD_ADMIN" in
    0) log "panel: RD_ADMIN=0, not touched (running: ${cur:-none})"; return 0 ;;
    auto) [[ -n "$cur" ]] || { log "panel: not deployed on this server (no .current-admin-image), not started (RD_ADMIN=1 starts it)"; return 0; } ;;
    1) ;;
    *) log "WARN: panel: RD_ADMIN=$RD_ADMIN is not auto|1|0"; return 1 ;;
  esac
  [[ "$cur" == "$img" ]] && { log "panel: already on $img"; return 0; }
  tag="${img#polutek-admin:}"
  [[ "$tag" != "$img" && "$tag" =~ ^[A-Za-z0-9._-]+$ ]] || { log "WARN: panel: unexpected image ref $img"; return 1; }
  docker image inspect "$img" >/dev/null 2>&1 || { log "WARN: panel: $img is not on this server, panel stays on ${cur:-none}"; return 1; }
  [[ -x "$RD_ADMIN_SCRIPT" ]] || { log "WARN: panel: $RD_ADMIN_SCRIPT missing or not executable, panel stays on ${cur:-none}"; return 1; }
  log "panel: $RD_ADMIN_SCRIPT $tag (running now: ${cur:-none})"
  # fd 9 holds .deploy.lock: deploy-admin.sh inherits it (DEPLOY_LOCK_HELD=1). ADMIN_NO_BUILD=1: never build here.
  if DEPLOY_LOCK_HELD=1 ADMIN_NO_BUILD=1 "$RD_ADMIN_SCRIPT" "$tag" 2>&1 | sed 's/^/  panel: /'; then
    log "panel: $img is live"; return 0
  fi
  log "WARN: panel: $img not deployed; panel is on $(cat .current-admin-image 2>/dev/null || echo none) (deploy-admin.sh rolls back by itself)"
  return 1
}

# ---------- --sync-env ----------
if [[ "$arg1" == --sync-env ]]; then summary="sync-env"; write_env; exit 0; fi

# ---------- --rollback ----------
if [[ "$arg1" == --rollback ]]; then
  running="$(running_release)"
  target="${arg2:-$(cat "$RB_HOME/.previous-release" 2>/dev/null || true)}"
  # The old deploy.sh ran since (or the running image has no manifest): .previous-release is one step too old.
  if [[ -z "$arg2" && -z "$running" && -n "$target" ]]; then
    prev_img="$(cat .previous-image 2>/dev/null || true)"
    [[ -z "$prev_img" ]] || target="$(manifest_for_image "$prev_img")"
  fi
  if [[ -n "$target" && -f "$target" ]]; then
    eval "$(node "$RELEASE_LIB/manifest.mjs" env --manifest "$target" 2>/dev/null || true)"
    # A changed or missing manifest never blocks a rollback: fall back to the refs it names / to the state files.
    if [[ -z "${APP_IMAGE:-}" ]]; then
      log "WARN: manifest $target did not verify; using the image refs from it anyway"
      eval "$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1]));for(const [k,v] of Object.entries({APP_IMAGE:"app",ENCODER_IMAGE:"worker",COLLECTOR_IMAGE:"collector",MIGRATOR_IMAGE:"migrator",ADMIN_IMAGE:"admin"}))if(/^[a-z0-9._/-]+:[A-Za-z0-9._-]+$/.test(m.images?.[v]?.ref||""))console.log(k+"="+m.images[v].ref)' "$target")"
    fi
  fi
  APP_IMAGE="${APP_IMAGE:-$(cat .previous-image 2>/dev/null || true)}"
  web_target=""
  [[ -n "$target" && -f "$target" && "$(manifest_mode "$target")" == web ]] && web_target="$target"
  [[ -n "${ENCODER_IMAGE:-}" ]] || ENCODER_IMAGE="$(rollback_service "$web_target" worker ENCODER_IMAGE "$running")"
  [[ -n "${COLLECTOR_IMAGE:-}" ]] || COLLECTOR_IMAGE="$(rollback_service "$web_target" collector COLLECTOR_IMAGE "$running")"
  # Panel: without services.env and without a known running release there is nothing to go by, so it stays as it is.
  if [[ -n "$web_target" ]] && { [[ -n "$running" ]] || grep -q '^ADMIN_IMAGE=' "$(dirname "$web_target")/services.env" 2>/dev/null; }; then
    ADMIN_IMAGE="$(rollback_service "$web_target" admin ADMIN_IMAGE "$running")"
  fi
  [[ -n "$APP_IMAGE" ]] || die "nothing to roll back to (no previous release, no .previous-image)"
  docker image inspect "$APP_IMAGE" >/dev/null 2>&1 || die "image $APP_IMAGE is not on this server; emergency path: ./deploy.sh <tag> (builds here)"
  summary="rollback to $APP_IMAGE"
  running_before="$(cat .current-image 2>/dev/null || true)"
  log "ROLLBACK (code only, never the schema) to $APP_IMAGE (running now: ${running_before:-none})"
  save_services
  touched=1
  if ! { start_app "$APP_IMAGE" && wait_healthy "$APP_IMAGE"; }; then
    docker compose logs --tail 40 app >&2 || true
    # Never leave the site on the image that just failed: back to the last healthy one (state files unchanged).
    recover_app "$APP_IMAGE" "$running_before" \
      && die "rollback to $APP_IMAGE FAILED (not healthy); app is back on $recovered (healthy), state files unchanged"
    die "rollback to $APP_IMAGE FAILED and no healthy image could be restored: SITE DOWN; emergency path: ./deploy.sh <tag> (builds here)"
  fi
  promote "" "$APP_IMAGE"
  [[ -n "$ENCODER_IMAGE" ]] && { rc=0; start_optional encoder ENCODER_IMAGE worker.env "$ENCODER_IMAGE" || rc=$?; (( rc == 1 )) && warnings+=("encoder") || promote -worker "$ENCODER_IMAGE"; }
  [[ -n "$COLLECTOR_IMAGE" ]] && { rc=0; start_optional collector COLLECTOR_IMAGE collector.env "$COLLECTOR_IMAGE" || rc=$?; (( rc == 1 )) && warnings+=("collector") || promote -collector "$COLLECTOR_IMAGE"; }
  [[ -n "${MIGRATOR_IMAGE:-}" ]] && printf '%s' "$MIGRATOR_IMAGE" > .current-migrator-image
  if [[ -n "$target" && -f "$target" ]]; then deploy_panel "${ADMIN_IMAGE:-}" || warnings+=("panel")
  else log "panel: not touched (rollback without a manifest; panel only: ./deploy-admin.sh x --rollback)"; fi
  readiness_check; write_env
  if [[ -n "$target" && -f "$target" ]]; then point_release "$target"; else point_release "$(manifest_for_image "$APP_IMAGE")"; fi
  ledger_note rollback "$(cat "$RB_HOME/.current-release" 2>/dev/null || true)" "$APP_IMAGE"
  log "OK: rolled back to $APP_IMAGE${warnings:+ (warnings: ${warnings[*]})}"
  exit 0
fi

# ---------- deploy ----------
manifest="$(abs_manifest "$arg1")" || die "no such manifest: $arg1"
mode="${arg2:-deploy}"
case "$mode" in deploy|--check|--stop-before-migrate) ;; *) die "unknown option $mode" ;; esac

# 1. Disk.
free="$(free_gb /)"
(( free >= RD_MIN_FREE_GB )) || die "only ${free} GB free (need ${RD_MIN_FREE_GB}); nothing changed"
log "disk: ${free} GB free"

# 2. Manifest + images: checksum of the manifest, every image present with the recorded ID and revision label.
node "$RELEASE_LIB/manifest.mjs" verify --manifest "$manifest" >/dev/null || die "manifest/images do not verify; nothing changed"
# 2b. Release proof: the manifest is the one recorded in the ledger at build time, and the ledger chain is intact.
proof="$(ledger verify --manifest "$manifest")" \
  || die "release proof does not verify (ledger $RB_LEDGER); nothing changed. Docs: RELEASE-PROCESS.md, Dowód wydania"
log "ledger: $proof"
log "proof: $(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1]));const g=m.gates||{};process.stdout.write(m.schema.endsWith("/1")?"schema /1 (built before K06-P5): no artifacts list, builder gate ok="+(m.gate?.ok??"?"):(m.artifacts||[]).length+" artifacts with sha256, builder gate ok="+g.builder?.ok+", local CI "+(g.local_ci?"ok="+g.local_ci.ok+" ("+g.local_ci.results.length+" gates)"+(g.local_ci.source?" via "+g.local_ci.source+" "+((g.local_ci.run&&g.local_ci.run.url)||""):""):(m.override?"NONE (override)":"not recorded")))' "$manifest")"
# K06-P7: emergency build without local CI (RB_ALLOW_NO_CI=1): shown here and in --check, never silent.
override="$(jget "$proof" 'd.recorded&&d.recorded.override?("by "+(d.recorded.override.by||"?")+" at "+d.recorded.override.at+": "+d.recorded.override.reason):""')"
if [[ -n "$override" ]]; then log "WARN: OVERRIDE: built WITHOUT a valid local CI report ($override)"; warnings+=("built without local CI"); fi
# K06-P7: the local chain against its off-server anchor in R2. A mismatch (ledger rewritten, truncated or replaced) stops
# the release; R2 unreachable / no anchor yet is only a warning. Rollback never runs this check.
arc=0; anchor_msg="$(ledger_anchor_check)" || arc=$?
case "$arc" in
  0) log "$anchor_msg" ;;
  1) die "$anchor_msg; nothing changed. Docs: RELEASE-PROCESS.md, Kotwica ledgera" ;;
  *) log "WARN: $anchor_msg"; warnings+=("ledger anchor") ;;
esac
eval "$(node "$RELEASE_LIB/manifest.mjs" env --manifest "$manifest")"
rel_mode="$(manifest_mode "$manifest")"
[[ -n "${APP_IMAGE:-}" && ( -n "${MIGRATOR_IMAGE:-}" || "$rel_mode" == web ) ]] || die "manifest is not an app release (probe?)"
summary="$RELEASE_TAG ($RELEASE_REVISION)"
prev_image="$(cat .current-image 2>/dev/null || true)"
log "release $summary verified; running now: ${prev_image:-none}"
# Fast release path (deploy/release/lib/ci-github.mjs): the "no payments / access / data / encoder paths" rule was checked on the
# diff base..release. It only means something when base is what runs in production right now, so refuse otherwise.
ci_base="$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1]));const l=m.gates&&m.gates.local_ci;process.stdout.write(l&&l.source==="github-actions"?String(l.base||"?"):"")' "$manifest")"
# Image tags: release-build.sh "<sha8>-b<time>", the old deploy.sh "<sha>" (7-40 characters): the revision part must match.
prev_rev="${prev_image##*:}"; prev_rev="${prev_rev%%-b*}"
if [[ -n "$ci_base" && ! ( "$prev_rev" =~ ^[0-9a-f]{8,40}$ && "$ci_base" == "$prev_rev"* ) ]]; then
  die "CI verdict is from GitHub Actions for the diff ${ci_base:0:12}..${RELEASE_REVISION:0:12}, but production runs ${prev_image:-nothing}; rebuild with a report made against the running revision. Nothing changed. Docs: RELEASE-PROCESS.md, Szybka sciezka"
fi

# 3. Pending migrations (read-only).
if [[ "$rel_mode" == web ]]; then log "web-only release: no migrations (none in the diff); encoder, collector and panel keep running"
else
log "migration status:"
status_out="$(MIGRATOR_IMAGE="$MIGRATOR_IMAGE" docker compose --profile tools run --rm -T migrate npx prisma migrate status 2>&1 || true)"
sed 's/^/  /' <<<"$status_out" | grep -vE 'DATABASE_URL|postgres(ql)?://' | tail -n 25
fi
if [[ "$mode" == --check ]]; then summary="check $summary"; log "CHECK ONLY: nothing changed${warnings:+ (warnings: ${warnings[*]})}"; exit 0; fi

# 4. Backups: full nightly-style backup (offsite, encrypted) + quick local pre-deploy dump for this release.
if [[ "$RD_BACKUP" == full ]]; then
  log "backup.sh (full copy, offsite)"
  /opt/serwerek/scripts/backup.sh || die "backup.sh failed (see /var/log/serwerek/backup.log); nothing changed"
fi
backups="${BACKUP_DIR:-/opt/serwerek/backups}"
dump="$backups/pre-deploy-$RELEASE_TAG-$(date -u +%Y%m%dT%H%M%S).sql.gz"
( umask 077; mkdir -p "$backups"; docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > "$dump" && gzip -t "$dump" ) \
  || { rm -f "$dump"; die "pre-deploy dump failed; nothing changed"; }
ls -1t "$backups"/pre-deploy-*.sql.gz 2>/dev/null | tail -n +$((BACKUP_KEEP + 1)) | xargs -r rm -f --
log "pre-deploy dump: $dump ($(stat -c %s "$dump") bytes)"
if [[ "$mode" == --stop-before-migrate ]]; then summary="stopped before migrate $summary"; log "STOP before migrations (as asked). Continue: $0 $manifest"; exit 0; fi

# 5. Migrations: separate step, BEFORE the app. Optionally drain the encoder first (video-schema changes).
if [[ "${RD_DRAIN_ENCODER:-0}" == 1 ]]; then
  log "stopping encoder before migrations (running job goes back to the queue)"
  docker compose stop encoder || warnings+=("encoder stop failed")
fi
if [[ "$rel_mode" != web ]]; then
log "prisma migrate deploy ($MIGRATOR_IMAGE)"
MIGRATOR_IMAGE="$MIGRATOR_IMAGE" docker compose --profile tools run --rm -T migrate \
  || die "migration failed; app NOT restarted (still on ${prev_image:-none}); dump: $dump"
fi

# 6. App, health, automatic rollback (always allowed).
log "starting app on $APP_IMAGE"
save_services
touched=1
if ! { start_app "$APP_IMAGE" && wait_healthy "$APP_IMAGE"; }; then
  docker compose logs --tail 40 app >&2 || true
  log "rolling back (running before: ${prev_image:-none})"
  recover_app "$APP_IMAGE" "$prev_image" \
    && die "release $RELEASE_TAG FAILED, rolled back to $recovered (schema stays migrated)"
  die "release $RELEASE_TAG FAILED and no previous image is healthy: SITE DOWN; emergency path: ./deploy.sh <tag>"
fi
promote "" "$APP_IMAGE"
if [[ "$rel_mode" != web ]]; then
printf '%s' "$MIGRATOR_IMAGE" > .current-migrator-image
rc=0; start_optional encoder ENCODER_IMAGE worker.env "$ENCODER_IMAGE" || rc=$?
(( rc == 1 )) && warnings+=("encoder not running") || promote -worker "$ENCODER_IMAGE"
rc=0; start_optional collector COLLECTOR_IMAGE collector.env "$COLLECTOR_IMAGE" || rc=$?
(( rc == 1 )) && warnings+=("collector not running") || promote -collector "$COLLECTOR_IMAGE"
deploy_panel "${ADMIN_IMAGE:-}" || warnings+=("panel not updated")
fi
readiness_check
write_env
point_release "$manifest"
ledger_note deploy "$manifest" "$APP_IMAGE"

# 7. Cleanup: keep the last KEEP_RELEASES releases; never touch an image a state file points at.
protected=" "
for s in .current-image .previous-image .current-worker-image .previous-worker-image .current-collector-image \
  .previous-collector-image .current-migrator-image .current-admin-image .previous-admin-image; do protected+="$(cat "$s" 2>/dev/null || true) "; done
mapfile -t old < <(ls -1dt "$RB_HOME"/*/manifest.json 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)))
for m in "${old[@]}"; do
  [[ "$m" == "$manifest" || "$m" == "$(cat "$RB_HOME/.previous-release" 2>/dev/null)" ]] && continue
  t="$(release_of "$m" 2>/dev/null || true)"; [[ -n "$t" ]] || continue
  for repo in polutek-app polutek-migrator polutek-worker polutek-collector polutek-admin; do
    [[ "$protected" == *" $repo:$t "* ]] && continue
    docker rmi "$repo:$t" >/dev/null 2>&1 || true
  done
  rm -rf "$(dirname "$m")"; log "cleanup: removed release $t"
done
docker image prune -f >/dev/null 2>&1 || true
find "$RB_HOME/logs" -type f -mtime +30 -delete 2>/dev/null || true

if (( ${#warnings[@]} )); then log "OK (WITH WARNINGS): $APP_IMAGE is live: ${warnings[*]}"; else log "OK: $APP_IMAGE is live"; fi
