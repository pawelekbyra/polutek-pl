#!/bin/bash
# Hourly backup of the production database (systemd serwerek-backup-hourly.timer, every hour at :17 local time).
# Installed as /opt/serwerek/scripts/backup-hourly.sh. Decision DP08 (docs/operations/DECYZJE-PRODUKTOWE.md): RPO up to 1 h.
# It does NOT replace the nightly backup.sh (02:30) or the pre-deploy dumps of deploy.sh; it runs next to them.
#   What:     pg_dumpall of HOURLY_DBS (default "polutek-db-1": users, payments, videos). Other databases stay nightly.
#   Local:    /opt/serwerek/backups/hourly/hourly-pg-<container>-<ts>.sql.gz (700/600), kept HOURLY_LOCAL_HOURS (default 48 h);
#             a failed run deletes nothing. Older history = nightly pg-*.sql.gz (7 days locally, 30 days in R2).
#   Offsite:  R2 bucket serwerek-backups, prefix hourly/, ONLY age-encrypted (AGE_RECIPIENT; the private key never touches
#             the server), verified with rclone check (size + MD5). The script never deletes anything in R2: bucket lock
#             (14 days) and lifecycle (30 days) decide, so hourly copies stay in R2 for 30 days (about 4.5 MB each).
#   Safety:   flock (one run at a time), dump written to a temp name and published only after gzip -t, size and
#             "cluster dump complete" trailer checks. Nice/idle IO from the unit.
#   Result:   /var/lib/serwerek/backup-hourly-last ("<epoch> ok|fail <detail>"), telemetry.job_run "backup-hourly",
#             exit code (OnFailure e-mail) and health.sh (WARN when the last good run is older than 2 h).
# Credentials: /etc/serwerek/backup.env (R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_ENDPOINT, AGE_RECIPIENT).
# Test hooks (env): BACKUP_DIR, BACKUP_LOG, BACKUP_ENV_FILE, HOURLY_DBS, HOURLY_LOCAL_HOURS, HOURLY_MIN_DUMP_BYTES,
#   HOURLY_SKIP_OFFSITE=1 (local only; the run is then reported as fail, never as ok), HOURLY_LOCK_FILE.
set -uo pipefail
here="$(dirname "$(readlink -f "$0")")"
# shellcheck source=common.sh
. "$here/common.sh"

BASE="${BACKUP_DIR:-/opt/serwerek/backups}"; D="$BASE/hourly"
TS=$(date +%Y%m%d-%H%M%S); START=$(date +%s)
LOG="${BACKUP_LOG:-/var/log/serwerek/backup-hourly.log}"
BACKUP_ENV="${BACKUP_ENV_FILE:-/etc/serwerek/backup.env}"
DBS="${HOURLY_DBS:-polutek-db-1}"
KEEP_HOURS="${HOURLY_LOCAL_HOURS:-48}"
MIN_BYTES="${HOURLY_MIN_DUMP_BYTES:-200000}"   # the production dump is ~4.5 MB; a few hundred KB means something is badly wrong
LOCK="${HOURLY_LOCK_FILE:-/run/serwerek-backup-hourly.lock}"
umask 077
mkdir -p "$D" "$(dirname "$LOG")"; chmod 700 "$BASE" "$D"
exec >>"$LOG" 2>&1
echo "== $TS start"

exec 9>"$LOCK"
if ! flock -n 9; then echo "another hourly backup is still running: skipped"; exit 0; fi

fail=0; detail=""; files=()
# shellcheck disable=SC1090
[ -r "$BACKUP_ENV" ] && . "$BACKUP_ENV"

# 1. Dumps. Written as .part, published (renamed) only after all checks pass.
for c in $DBS; do
  f="$D/hourly-pg-$c-$TS.sql.gz"
  if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qxF -- "$c"; then
    echo "dump FAILED: container not running: $c"; fail=1; detail="$detail $c:not-running"; continue
  fi
  u=$(docker exec "$c" printenv POSTGRES_USER 2>/dev/null || echo postgres)
  if docker exec "$c" pg_dumpall -U "$u" | gzip > "$f.part" \
     && [ "$(stat -c %s "$f.part" 2>/dev/null || echo 0)" -ge "$MIN_BYTES" ] \
     && gzip -t "$f.part" 2>/dev/null \
     && gzip -dc "$f.part" | tail -c 300 | grep -q 'PostgreSQL database cluster dump complete'; then
    mv "$f.part" "$f"; files+=("$f")
    echo "dump ok: $c ($(stat -c %s "$f") bytes)"
    detail="$detail $c:$(stat -c %s "$f")B"
  else
    echo "dump FAILED: $c (error, too small, not valid gzip or truncated)"; rm -f "$f.part"; fail=1; detail="$detail $c:dump-failed"
  fi
done
[ "${#files[@]}" -gt 0 ] || { echo "no dump produced"; fail=1; }

# 2. Offsite: encrypt into a staging dir, upload to R2 hourly/, verify, clean up. Nothing unencrypted leaves the server.
if [ "${#files[@]}" -gt 0 ]; then
  if [ "${HOURLY_SKIP_OFFSITE:-0}" = 1 ]; then
    echo "offsite skipped by HOURLY_SKIP_OFFSITE (run reported as fail)"; fail=1; detail="$detail offsite-skipped"
  elif [ ! -r "$BACKUP_ENV" ] || [ -z "${AGE_RECIPIENT:-}" ] || ! command -v age >/dev/null || ! command -v rclone >/dev/null; then
    echo "offsite FAILED: backup.env, AGE_RECIPIENT, age or rclone missing (nothing unencrypted is ever uploaded)"; fail=1; detail="$detail offsite-unavailable"
  else
    out=$(mktemp -d "$D/.offsite-XXXXXX")
    enc_ok=1
    for f in "${files[@]}"; do
      age -r "$AGE_RECIPIENT" -o "$out/$(basename "$f").age" "$f" || { echo "encrypt FAILED: $f"; enc_ok=0; }
    done
    export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_REGION=auto \
      RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
      RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT" RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
    if [ "$enc_ok" = 1 ] && rclone copy "$out" R2:serwerek-backups/hourly --retries 2 --low-level-retries 3 -q \
       && rclone check "$out" R2:serwerek-backups/hourly --one-way -q; then
      echo "r2 upload ok ($(ls "$out" | wc -l) file, verified)"; detail="$detail r2:ok"
    else
      echo "r2 upload FAILED"; fail=1; detail="$detail r2:failed"
    fi
    rm -rf "$out"
  fi
fi

# 3. Local rotation (only after a fully successful run): hourly files older than KEEP_HOURS.
if [ "$fail" = 0 ]; then
  find "$D" -maxdepth 1 -type f -name 'hourly-pg-*.sql.gz' -mmin +"$((KEEP_HOURS * 60))" -delete
else
  echo "run failed: local rotation skipped"
fi
find "$D" -maxdepth 1 -type f -name '*.part' -mmin +120 -delete 2>/dev/null
find "$D" -maxdepth 1 -type d -name '.offsite-*' -mmin +120 -exec rm -rf {} + 2>/dev/null

status=ok; [ "$fail" = 0 ] || status=fail
detail="ts $TS,${detail}, local copies $(find "$D" -maxdepth 1 -type f -name 'hourly-pg-*.sql.gz' | wc -l)"
write_status backup-hourly "$status" "$detail"
job_run backup-hourly "$status" "$START" "$detail"
echo "== done fail=$fail ($(( $(date +%s) - START )) s)"
exit $fail
