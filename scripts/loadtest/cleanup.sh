#!/usr/bin/env bash
# Removes everything the load test left behind:
#  - VideoPlaybackSession rows created by /api/media-source during the test. They are identified exactly:
#    userAgentHash = the app's keyed hash of 'pp-loadtest/1' (the k6 User-Agent; HMAC-SHA256, computed inside the app
#    container with its own secret, lib/modules/privacy/domain/client-hash.ts) and no user (guest). Their events (none are
#    sent by the test) would be kept with session = NULL by the FK (onDelete: SetNull).
#  - the k6 container (if still running), the k6 image and the working directory.
# usage: cleanup.sh [--keep-image]      env: OUT_DIR (default /tmp/pp-loadtest/out), K6_IMAGE
set -u
OUT="${OUT_DIR:-/tmp/pp-loadtest/out}"
K6_IMAGE="${K6_IMAGE:-grafana/k6:1.3.0}"
# The same key derivation as resolveClientHashSecret(); the secret never leaves the container, only the hash is printed.
UA_HASH="$(docker exec polutek-app-1 node -e 'const c=require("crypto");const e=process.env;const k=(e.IP_HASH_SECRET||"").trim()||c.createHmac("sha256",(e.BETTER_AUTH_SECRET||"").trim()).update("pawelperfect/ip-hash/v1").digest("hex");if(!(e.IP_HASH_SECRET||e.BETTER_AUTH_SECRET))process.exit(1);process.stdout.write(c.createHmac("sha256",k).update("pp-loadtest/1").digest("hex"))')"

# STOP ends guard.sh (the next guard.sh removes the file when it starts).
touch "$OUT/STOP" 2>/dev/null || true
docker kill pp-loadtest-k6 >/dev/null 2>&1 || true

[[ "$UA_HASH" =~ ^[0-9a-f]{64}$ ]] || { echo "cannot compute the user-agent hash (is polutek-app-1 running?): sessions NOT deleted" >&2; exit 1; }

docker exec -i polutek-db-1 sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -v h="$1"' -- "$UA_HASH" <<'SQL'
\set QUIET on
select count(*) as test_sessions_before from "VideoPlaybackSession" where "userAgentHash" = :'h' and "userId" is null;
delete from "VideoPlaybackSession" where "userAgentHash" = :'h' and "userId" is null;
select count(*) as test_sessions_after from "VideoPlaybackSession" where "userAgentHash" = :'h';
SQL

if [ "${1:-}" != "--keep-image" ]; then docker rmi "$K6_IMAGE" >/dev/null 2>&1 && echo "removed image $K6_IMAGE"; fi
