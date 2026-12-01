#!/usr/bin/env bash
# Hand operations on the release ledger (K06-P7). Same lock, file and R2 anchor as release-build.sh / release-deploy.sh.
# Docs: docs/operations/RELEASE-PROCESS.md ("Dowód wydania", "Kotwica ledgera").
#
# Usage (on the production server, as root):
#   release-ledger.sh adopt <manifest.json> [<note>]   record a manifest made before the ledger existed (type "adopt";
#                                                     idempotent: an already recorded manifest is not added again),
#                                                     then anchor the new head in R2
#   release-ledger.sh verify [<manifest.json>]         whole chain intact (and the manifest recorded)
#   release-ledger.sh anchor                           store the current head in R2 (after an R2 outage, or when no
#                                                     line was added for longer than the bucket's 30-day lifecycle)
#   release-ledger.sh anchor-check                     local chain vs the newest R2 anchor (exit 1 = MISMATCH)
#   release-ledger.sh status                           entries, head, epoch, chattr flags of the ledger
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/lib/common.sh"
LOG_TAG=ledger

cmd="${1:-}"
case "$cmd" in
  adopt)
    m="$(abs_manifest "${2:-}")" || die "usage: $0 adopt <manifest.json> [<note>] (no such manifest: ${2:-})"
    out="$(ledger append --type adopt --manifest "$m" --note "${3:-adopted by hand}")" || die "not recorded"
    log "ledger: $out"
    if a="$(ledger_anchor_push)"; then log "$a"; else log "WARN: $a"; fi
    ;;
  verify)
    if [[ -n "${2:-}" ]]; then m="$(abs_manifest "$2")" || die "no such manifest: $2"; ledger verify --manifest "$m"
    else ledger verify; fi
    ;;
  anchor)
    a="$(ledger_anchor_push)" || die "$a"
    log "$a"
    ;;
  anchor-check)
    rc=0; a="$(ledger_anchor_check)" || rc=$?
    log "$a"
    exit "$(( rc == 1 ? 1 : 0 ))"
    ;;
  status)
    node "$RELEASE_LIB/ledger.mjs" head --ledger "$RB_LEDGER"
    lsattr "$RB_LEDGER" 2>/dev/null || echo "lsattr: not available or no ledger yet ($RB_LEDGER)"
    ;;
  *) die "usage: $0 adopt <manifest> [<note>] | verify [<manifest>] | anchor | anchor-check | status" ;;
esac
