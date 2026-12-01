#!/usr/bin/env bash
# Deploy ONLY the admin panel (apps/admin) on serwerek: build image -> start container (profile "admin") ->
# wait for health -> roll back to the previous panel image on failure. The public app is never touched.
# Runs ON THE SERVER in /opt/serwerek/apps/polutek next to docker-compose.yml. Runbook: docs/operations/ADMIN-PANEL.md.
#
# Usage:  ./deploy-admin.sh <tag> [--rollback | --stop]
#   <tag>        image tag, normally the short git sha; sources in ./src (git archive of that commit)
#   --rollback   start the previously deployed panel image
#   --stop       stop and remove the panel container (the site keeps running)
# Order: the panel's tables come from the normal Prisma migrations, so run ./deploy.sh <tag> for the same
# commit first (it applies migrations); this script never migrates.
# Needs admin.env (root, 600): DATABASE_URL, ADMIN_AUTH_SECRET, ADMIN_APP_URL, CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD ...
# Sign-in: ADMIN_AUTH_MODE=access (default; Cloudflare Access e-mail code, no enrollment) or passkey (legacy, needs admin-enroll).
# Lock: .deploy.lock (flock), shared with deploy.sh; a second deploy exits 75 at once (DEPLOY_LOCK_HELD=1: lock inherited on fd 9).
# Release process (K06-P6): deploy/release/release-deploy.sh calls this script with the panel image of the release
# already loaded (DEPLOY_LOCK_HELD=1, ADMIN_NO_BUILD=1: a missing image is an error, never a build on this server).
# Env: ADMIN_NO_BUILD=1, HOST_STATUS_DIR (default /var/lib/serwerek/host-status), HEALTH_TIMEOUT=120, KEEP_IMAGES=3.
# State: .current-admin-image / .previous-admin-image; after every change of the running panel image the ADMIN_IMAGE line
# of .env follows (sync_env_admin_image), so a manual `docker compose --profile admin up -d` starts the same panel.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-120}"
KEEP_IMAGES="${KEEP_IMAGES:-3}"
log() { printf '[deploy-admin %s] %s\n' "$(date -u +%H:%M:%S)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }
if [[ "${DEPLOY_LOCK_HELD:-}" != "1" ]]; then
  exec 9>.deploy.lock
  flock -n 9 || { log "another deploy is already running (lock $PWD/.deploy.lock); try again when it finishes" >&2; exit 75; }
fi

tag="${1:-}"; [[ -n "$tag" ]] || die "usage: $0 <tag> [--rollback|--stop]"
mode="${2:-deploy}"
[[ "$tag" =~ ^[A-Za-z0-9._-]+$ ]] || die "bad tag '$tag'"
[[ -f docker-compose.yml ]] || die "missing docker-compose.yml"
compose() { docker compose --profile admin "$@"; }

if [[ "$mode" == "--stop" ]]; then
  compose stop admin || true
  compose rm -f admin || true
  log "panel stopped"
  exit 0
fi

[[ -f admin.env ]] || die "missing admin.env (see docs/operations/ADMIN-PANEL.md)"
[[ "$(stat -c %a admin.env)" == "600" ]] || die "admin.env must be chmod 600"
mkdir -p "${HOST_STATUS_DIR:-/var/lib/serwerek/host-status}"

new_image="polutek-admin:$tag"
prev_image="$(cat .current-admin-image 2>/dev/null || true)"

wait_healthy() {
  local deadline=$((SECONDS + HEALTH_TIMEOUT)) cid status
  while (( SECONDS < deadline )); do
    cid="$(compose ps -q admin 2>/dev/null || true)"
    if [[ -n "$cid" ]]; then
      status="$(docker inspect -f '{{if .State.Running}}{{.State.Health.Status}}{{else}}stopped{{end}}' "$cid" 2>/dev/null || echo unknown)"
      [[ "$status" == "healthy" ]] && { log "panel healthy ($1)"; return 0; }
    fi
    sleep 3
  done
  return 1
}
start_admin() { ADMIN_IMAGE="$1" compose up -d --no-deps admin; }

# >>> sync_env_admin_image (keep this marker pair: deploy/serwerek/test/deploy-env-sync.test.mjs runs the function between them)
# Only the ADMIN_IMAGE line of .env is rewritten from .current-admin-image (same line as deploy.sh sync_env_images and
# release-deploy.sh --sync-env write); every other line (SRH_TOKEN ...) is kept, values are never printed, mode 600,
# replaced atomically. Best effort: a failure is a warning, never a failed panel deploy.
sync_env_admin_image() {
  local tmp v
  v="$(cat .current-admin-image 2>/dev/null || true)"
  [[ -n "$v" || -f .env ]] || return 0
  tmp="$(mktemp .env.XXXXXX)" || return 1
  chmod 600 "$tmp"
  if [[ -f .env ]]; then grep -vE '^ADMIN_IMAGE=' .env > "$tmp" || true; fi
  [[ -z "$v" ]] || echo "ADMIN_IMAGE=$v" >> "$tmp" || { rm -f "$tmp"; return 1; }
  mv -f "$tmp" .env || { rm -f "$tmp"; return 1; }
  log ".env ADMIN_IMAGE updated from .current-admin-image"
}
# <<< sync_env_admin_image

if [[ "$mode" == "--rollback" ]]; then
  prev="$(cat .previous-admin-image 2>/dev/null || true)"; [[ -n "$prev" ]] || die "no previous panel image recorded"
  log "rollback to $prev"
  { start_admin "$prev" && wait_healthy "$prev"; } || die "previous panel image is not healthy either"
  printf '%s' "$prev" > .current-admin-image
  sync_env_admin_image || log "WARN: .env ADMIN_IMAGE not updated (run deploy/release/release-deploy.sh --sync-env)"
  exit 0
fi

if docker image inspect "$new_image" >/dev/null 2>&1; then
  log "image $new_image already built"
else
  [[ "${ADMIN_NO_BUILD:-0}" != "1" ]] || die "image $new_image is not on this server and ADMIN_NO_BUILD=1: not building here (panel unchanged)"
  [[ -d src ]] || die "missing ./src (git archive of the commit to deploy)"
  log "building $new_image"
  # nice: a second Next.js build on a 2-vCPU server must not starve the running site.
  nice -n 10 docker build -f src/deploy/serwerek/Dockerfile.admin --target admin -t "$new_image" src
fi

log "starting panel on $new_image"
# A failing "compose up" itself must reach the rollback below, so it is part of the condition.
if start_admin "$new_image" && wait_healthy "$new_image"; then
  if [[ "$prev_image" != "$new_image" ]]; then
    [[ -n "$prev_image" ]] && printf '%s' "$prev_image" > .previous-admin-image
    printf '%s' "$new_image" > .current-admin-image
  fi
  sync_env_admin_image || log "WARN: .env ADMIN_IMAGE not updated (run deploy/release/release-deploy.sh --sync-env)"
  docker images polutek-admin --format '{{.Tag}}' | grep -v '^current$' | tail -n +$((KEEP_IMAGES + 1)) | while read -r t; do
    [[ "polutek-admin:$t" == "$new_image" || "polutek-admin:$t" == "$prev_image" ]] && continue
    docker rmi "polutek-admin:$t" >/dev/null 2>&1 || true
  done
  log "OK: $new_image is live on 127.0.0.1:3100"
  log "next: open https://admin.pawelperfect.com, enter the owner e-mail, type the code Cloudflare mails you (no enrollment; ADMIN_AUTH_MODE=passkey needs admin-enroll, see docs/operations/ADMIN-PANEL.md 1b)"
  exit 0
fi

log "panel failed to start or did not become healthy in ${HEALTH_TIMEOUT}s; last logs:"
compose logs --tail 40 admin >&2 || true
if [[ -n "$prev_image" ]] && docker image inspect "$prev_image" >/dev/null 2>&1; then
  log "rolling back to $prev_image"
  if start_admin "$prev_image" && wait_healthy "$prev_image"; then die "panel deploy of $tag FAILED, rolled back to $prev_image"; fi
  die "panel deploy FAILED and rollback is NOT healthy"
fi
compose stop admin || true
die "panel deploy of $tag FAILED and there is no previous image; panel stopped (the site is not affected)"
