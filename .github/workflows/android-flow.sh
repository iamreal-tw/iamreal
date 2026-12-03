#!/usr/bin/env bash
# Runs the whole card proof flow of the Android app (android/README.md,
# on the card proof in the emulator) and ends with its exit status: the trial of
# android-flow-trial.yml (#911). Run from web/.
#
# Usage: android-flow.sh <log>
# The output goes into the file <log> itself, and from there to stdout. Not
# through a pipe: the test prints hundreds of lines as it ends, and what a
# pipe had not taken by then was lost (the first run of the trial).
set -uo pipefail

log=$1
: > "$log"
tail -n +1 -f "$log" &
tail=$!
case ${TRIAL:-} in busy-*) for _ in $(seq "${TRIAL#busy-}"); do sh -c 'while :; do :; done' & done ;; esac
node --experimental-strip-types test/app-backend.ts first,refresh,refresh,refresh,switch,withdraw -- \
  node --experimental-strip-types ../android/test/card-proof.ts > "$log" 2>&1
status=$?
sleep 2
kill $(jobs -p)
echo "the flow ended with $status after $SECONDS seconds"
exit "$status"
