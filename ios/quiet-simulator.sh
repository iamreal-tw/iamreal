#!/bin/bash
# Boot the simulator the hosted card proof tests use, and stop its scheduler of background work (dasd) until it is booted again.
# Minutes after it boots, iOS draws every wallpaper of the lock screen's gallery, for about two minutes, and updates its
# language models. On a runner with 7 GB of memory, requests to the Worker on the same machine then took up to 117 seconds,
# and the app gave them up after 30 (#2068). The app schedules no background work.
#
#   ios/quiet-simulator.sh "iPhone 17"      a simulator's name or identifier
set -euo pipefail
device=${1:?give the name or the identifier of a simulator}
service="user/$(id -u)/com.apple.dasd"
xcrun simctl bootstatus "$device" -b
xcrun simctl spawn "$device" launchctl bootout "$service" || true # Checked below: it fails when the scheduler was stopped before.
for _ in 1 2 3 4 5 6 7 8 9 10; do
    if ! xcrun simctl spawn "$device" launchctl print "$service" >/dev/null 2>&1; then
        # So that a simulator that does not answer is not taken for a quiet one.
        xcrun simctl spawn "$device" launchctl print "user/$(id -u)" >/dev/null
        echo "the simulator's background scheduler is stopped"
        exit 0
    fi
    sleep 1
done
echo "the simulator's background scheduler is still there: $service" >&2
exit 1
