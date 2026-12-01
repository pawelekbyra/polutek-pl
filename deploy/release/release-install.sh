#!/usr/bin/env bash
# Install or update the release tools on the server and protect the ledger (K06-P7).
# Docs: docs/operations/RELEASE-PROCESS.md ("Instalacja narzędzi", "Kotwica ledgera").
#
# Usage (on the production server, as root, from a checkout of the repo, e.g. /opt/serwerek/apps/polutek/src):
#   deploy/release/release-install.sh [<target dir>]   default $RB_HOME/tools/deploy/release
# What it does:
#   1. copies the old target to <target>.bak-<UTC time> and this deploy/release/ over it (scripts executable);
#   2. creates the ledger if it does not exist yet (empty file: a valid chain with the genesis head);
#   3. chattr +a on the ledger (append only, also for root until `chattr -a`; RB_CHATTR=0 skips). Rotation of a
#      broken ledger needs `chattr -a` first (RELEASE-PROCESS.md, "Zepsuty łańcuch");
#   4. prints the ledger status (entries, head, epoch, lsattr).
# Changes nothing else: no containers, no database, no secrets.
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/lib/common.sh"
LOG_TAG=install

src="$(dirname "$(readlink -f "$0")")"
dst="${1:-$RB_HOME/tools/deploy/release}"
mkdir -p "$dst"
dst="$(readlink -f "$dst")"
[[ "$src" != "$dst" ]] || die "source and target are the same directory ($src)"

if [[ -n "$(ls -A "$dst" 2>/dev/null)" ]]; then
  bak="$dst.bak-$(date -u +%Y%m%d%H%M%S)"
  cp -a "$dst" "$bak"
  log "previous tools kept in $bak"
fi
cp -a "$src/." "$dst/"
chmod 755 "$dst"/*.sh
log "tools installed in $dst ($(find "$dst" -type f | wc -l) files)"

mkdir -p "$(dirname "$RB_LEDGER")"
if [[ ! -e "$RB_LEDGER" ]]; then
  ( umask 022; : >> "$RB_LEDGER" )
  log "created an empty ledger $RB_LEDGER"
fi

if [[ "${RB_CHATTR:-1}" == "1" ]]; then
  if command -v chattr >/dev/null && chattr +a "$RB_LEDGER" 2>/dev/null; then
    log "chattr +a $RB_LEDGER: append only (lift for a rotation: chattr -a $RB_LEDGER)"
  else
    log "WARN: chattr +a not possible on $RB_LEDGER (no chattr or the filesystem has no attributes); the ledger is NOT append-only at the filesystem level"
  fi
else
  log "RB_CHATTR=$RB_CHATTR: chattr skipped"
fi

node "$RELEASE_LIB/ledger.mjs" head --ledger "$RB_LEDGER" | sed 's/^/[install] ledger: /'
lsattr "$RB_LEDGER" 2>/dev/null | sed 's/^/[install] /' || true
