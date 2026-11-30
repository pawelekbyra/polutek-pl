#!/bin/bash
# Restore drill of the production database (manual, or from a timer later). Installed as /opt/serwerek/scripts/restore-drill.sh.
# Restores a dump into a throwaway Postgres container (tmpfs, no network, no published port, memory limited), compares it with
# the live database (number of tables, row count of EVERY table, key tables), checks that the encrypted copy is in R2 and has a
# valid age header, prints a report and removes everything it created. Reads the live database read-only (count queries).
# Usage: restore-drill.sh [dump.sql.gz]      default: the newest hourly dump (hourly/hourly-pg-polutek-db-1-*.sql.gz)
# Result: stdout (also appended to /var/log/serwerek/restore-drill.log), /var/lib/serwerek/restore-drill-last,
#         telemetry.job_run "restore-drill", exit code 0 = PASS, 1 = FAIL.
# Test hooks (env): BACKUP_DIR, DRILL_LOG, RESTORE_SOURCE_CONTAINER, DRILL_MAX_AGE_HOURS (default 3 for the default dump,
#   unlimited for an explicit file), DRILL_SKIP_R2=1.
set -uo pipefail
here="$(dirname "$(readlink -f "$0")")"
# shellcheck source=common.sh
. "$here/common.sh"

BASE="${BACKUP_DIR:-/opt/serwerek/backups}"
LOG="${DRILL_LOG:-/var/log/serwerek/restore-drill.log}"
SRC="${RESTORE_SOURCE_CONTAINER:-polutek-db-1}"
START=$(date +%s); NAME="restore-drill-$$"
TAB=$(printf '\t')
mkdir -p "$(dirname "$LOG")"
exec > >(tee -a "$LOG") 2>&1
echo "== $(date -Is) restore drill start"

errfile=$(mktemp "/tmp/$NAME.XXXXXX"); live_counts=$(mktemp "/tmp/$NAME.XXXXXX"); rest_counts=$(mktemp "/tmp/$NAME.XXXXXX")
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -f "$errfile" "$live_counts" "$rest_counts"; }
trap cleanup EXIT

finish() { # $1 = ok|fail, $2 = detail
  local verdict=PASS; [ "$1" = ok ] || verdict=FAIL
  echo "RESULT: $verdict - $2"
  echo "cleanup: container $NAME removed, temporary files removed"
  write_status restore-drill "$1" "$2"
  job_run restore-drill "$1" "$START" "$2"
  echo "== done $verdict ($(( $(date +%s) - START )) s)"
  [ "$1" = ok ] && exit 0 || exit 1
}

explicit=0
if [ -n "${1:-}" ]; then dump="$1"; explicit=1; else dump=$(ls -1t "$BASE"/hourly/hourly-pg-"$SRC"-*.sql.gz 2>/dev/null | head -1); fi
[ -n "$dump" ] && [ -r "$dump" ] || finish fail "no dump to restore (looked in $BASE/hourly)"
gzip -t "$dump" 2>/dev/null || finish fail "dump is not valid gzip: $dump"
age_min=$(( ($(date +%s) - $(stat -c %Y "$dump")) / 60 ))
if [ "$explicit" = 1 ]; then max_age_h="${DRILL_MAX_AGE_HOURS:-100000}"; else max_age_h="${DRILL_MAX_AGE_HOURS:-3}"; fi
db_name=$(docker exec "$SRC" printenv POSTGRES_DB 2>/dev/null || echo polutek)
image=$(docker inspect -f '{{.Config.Image}}' "$SRC" 2>/dev/null || echo postgres:17-alpine)
echo "dump: $(basename "$dump") ($(stat -c %s "$dump") bytes, ${age_min} min old), database: $db_name, image: $image"

docker run -d --name "$NAME" --network none --memory 512m --cpus 1 \
  --tmpfs /var/lib/postgresql/data:rw,size=2g -e POSTGRES_USER=restore -e POSTGRES_PASSWORD="$(openssl rand -hex 16)" \
  "$image" >/dev/null || finish fail "cannot start $image"
ready=0
for _ in $(seq 1 60); do docker exec "$NAME" pg_isready -U restore -q 2>/dev/null && { ready=1; break; }; sleep 1; done
[ "$ready" = 1 ] || finish fail "temporary database did not become ready"

# pg_dumpall output: roles (the source superuser role already exists here, so that one statement fails harmlessly), databases, data.
t0=$(date +%s)
gunzip -c "$dump" | docker exec -i "$NAME" psql -U restore -d postgres -q -v ON_ERROR_STOP=0 >/dev/null 2>"$errfile" || true
restore_s=$(( $(date +%s) - t0 ))
errors=$(grep -c 'ERROR' "$errfile" || true)
echo "restore: ${restore_s} s, errors: $errors"
if [ "$errors" -gt 0 ]; then sed -n '1,5p' "$errfile" | sed 's/^/  err: /'; fi

# Row count of every base table of the schema "public" (exact count(*) through query_to_xml): table<TAB>rows.
count_sql="select table_name || chr(9) || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1"
docker exec "$NAME" psql -U restore -d "$db_name" -qAt -c "$count_sql" > "$rest_counts" 2>/dev/null || true
docker exec "$SRC" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -c "$1"' sh "$count_sql" > "$live_counts" 2>/dev/null || true
n_rest=$(wc -l < "$rest_counts"); n_live=$(wc -l < "$live_counts")
rows_rest=$(awk -F'\t' '{s+=$2} END{print s+0}' "$rest_counts"); rows_live=$(awk -F'\t' '{s+=$2} END{print s+0}' "$live_counts")
echo "tables: restored $n_rest, live $n_live; rows: restored $rows_rest, live $rows_live"
echo "key tables (restored / live):"
for t in User Video Payment Session; do
  r=$(awk -F'\t' -v t="$t" '$1==t{print $2}' "$rest_counts"); l=$(awk -F'\t' -v t="$t" '$1==t{print $2}' "$live_counts")
  printf '  %-10s %s / %s\n' "$t" "${r:-missing}" "${l:-missing}"
done
echo "tables whose row count differs from live (expected: only data written after the dump):"
join -t "$TAB" -a1 -a2 -e MISSING -o 0,1.2,2.2 <(LC_ALL=C sort "$rest_counts") <(LC_ALL=C sort "$live_counts") \
  | awk -F'\t' '$2!=$3{printf "  %-34s restored=%s live=%s\n",$1,$2,$3}' | head -15
migr_rest=$(docker exec "$NAME" psql -U restore -d "$db_name" -qAt -c 'select count(*) from _prisma_migrations where finished_at is not null' 2>/dev/null)
migr_live=$(docker exec "$SRC" sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -c "select count(*) from _prisma_migrations where finished_at is not null"' 2>/dev/null)
echo "finished migrations: restored ${migr_rest:-?}, live ${migr_live:-?}"

# R2: the encrypted copy of this dump (prefix hourly/, or the nightly one in the bucket root) with a valid age header.
r2="skipped"
if [ "${DRILL_SKIP_R2:-0}" != 1 ] && [ -r /etc/serwerek/backup.env ]; then
  # shellcheck disable=SC1091
  . /etc/serwerek/backup.env
  export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_REGION=auto \
    RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY" \
    RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT" RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
  b="$(basename "$dump").age"; r2="MISSING"
  for p in hourly ""; do
    path="R2:serwerek-backups"; [ -n "$p" ] && path="$path/$p"
    if [ -n "$(rclone lsf "$path" --include "$b" 2>/dev/null)" ]; then
      hdr=$(rclone cat "$path/$b" --count 64 2>/dev/null | head -c 22)
      if [ "$hdr" = "age-encryption.org/v1" ]; then r2="present, age header ok (${p:-root}/$b)"; else r2="BAD HEADER (${p:-root}/$b)"; fi
      break
    fi
  done
fi
echo "R2 encrypted copy: $r2"

detail="dump $(basename "$dump") (${age_min} min old), tables ${n_rest}/${n_live}, rows ${rows_rest}/${rows_live}, migrations ${migr_rest:-?}/${migr_live:-?}, errors $errors, R2 $r2, restore ${restore_s} s"
users=$(awk -F'\t' '$1=="User"{print $2}' "$rest_counts"); videos=$(awk -F'\t' '$1=="Video"{print $2}' "$rest_counts")
[[ "${users:-0}" =~ ^[0-9]+$ && "${users:-0}" -gt 0 ]] || finish fail "no users after restore; $detail"
[[ "${videos:-0}" =~ ^[0-9]+$ && "${videos:-0}" -gt 0 ]] || finish fail "no videos after restore; $detail"
[ "$n_rest" -gt 0 ] && [ "$n_rest" -ge $(( n_live - 3 )) ] || finish fail "tables missing after restore; $detail"
[ "$errors" -le 1 ] || finish fail "unexpected restore errors; $detail"
[ "$rows_rest" -gt 0 ] && [ "$rows_rest" -ge $(( rows_live * 9 / 10 )) ] || finish fail "restored row total below 90% of live; $detail"
[[ "${migr_rest:-x}" =~ ^[0-9]+$ && "${migr_live:-x}" =~ ^[0-9]+$ ]] && [ $(( migr_live - migr_rest )) -le 3 ] || finish fail "schema incomplete (migrations); $detail"
[ "$age_min" -le $(( max_age_h * 60 )) ] || finish fail "dump too old (limit ${max_age_h} h); $detail"
case "$r2" in MISSING*|BAD*) finish fail "encrypted copy problem in R2; $detail" ;; esac
finish ok "$detail"
