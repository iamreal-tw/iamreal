#!/usr/bin/env bash
# What the schedule starts (README.md, next to this file): brings this
# checkout to origin/main, then runs full-flow.ts on it, with the arguments
# given (--force, --dry-run, --local-android).
#
# It does nothing while a run is going on (the process named in
# running.pid of the log directory is alive): moving the checkout then
# would change the files under the tests, and the status would be written
# for a commit that is no longer what was tested. full-flow.ts never moves
# HEAD; this is the one place that does, and only in a checkout kept for
# the schedule, never one somebody works in: `git checkout --detach` fails
# when a tracked file it would change has been edited.
#
# The whole script is one function, read before any of it runs: the
# checkout may replace this file.
set -euo pipefail

main() {
  cd "$(dirname "${BASH_SOURCE[0]}")/../.."
  local logs=${IAMREAL_FULL_FLOW_LOGS:-$HOME/Library/Logs/iamreal-full-flow}
  local pid
  if [ -f "$logs/running.pid" ] && pid=$(cat "$logs/running.pid") && [[ $pid =~ ^[0-9]+$ ]] && kill -0 "$pid" 2> /dev/null; then
    echo "a run is going on (process $pid): the checkout is left as it is"
    exit 0
  fi
  git fetch --quiet origin main
  git checkout --quiet --detach origin/main
  exec node --experimental-strip-types .github/full-flow/full-flow.ts "$@"
}

main "$@"
