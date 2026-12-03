#!/usr/bin/env bash
# The trial of #911: the first declaration of android/test/card-proof.ts alone, six times, with $BUSY processes that keep the CPU busy
# meanwhile; from each, how long after the submission's answer the app asked for what the next screen shows. Run from web/.
#
# Usage: android-timing.sh <log>
set -uo pipefail
log=$1
: > "$log"
for _ in $(seq "$BUSY"); do sh -c 'while :; do :; done' & done
for i in 1 2 3 4 5 6; do
  timeout 900 node --experimental-strip-types test/app-backend.ts first -- \
    node --experimental-strip-types ../android/test/card-proof.ts > "$log.$i" 2>&1
  echo "round $i of $BUSY busy: load $(cut -d' ' -f1-3 /proc/loadavg)"
  grep -E "^TIMING|^#880|^FAIL|^   (GET|POST) " "$log.$i" | cut -c1-300 | tee -a "$log"
done
kill $(jobs -p)
