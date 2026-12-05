#!/usr/bin/env bash
# Runs Gradle, the command given (./gradlew and its arguments), and runs it
# again when it failed resolving a plugin or a library: four runs at most,
# with a wait of 60 seconds after the first, 120 after the second and 180
# after the third (#573, #825). The android job of checks.yml, cache-android
# of cache.yml, android-flow.yml's job and the build jobs of upload-android.yml and
# upload-android-test.yml run Gradle through it, from android/.
#
# With GRADLE_CACHE_RESTORED=true in the environment (checks.yml,
# cache.yml and android-flow.yml set it when ~/.gradle/caches was restored for exactly the key's
# files) Gradle is first run once with --offline added: every plugin and
# library the build names is then in the restored cache, which a whole
# `gradlew build` of the same build files filled, and Gradle asks no
# repository for anything (#825). When that run fails resolving (something
# is not in the cache after all), the runs above follow, with the network;
# any other failure ends the step at once, as below.
#
# Why: on GitHub's runners Gradle, resolving from nothing, three times
# found the Kotlin plugin in none of its repositories, and passed when run
# again (2026-11-27 and 11-28; the plugin was on Maven Central, and judged a
# passing problem of the runner reaching it; .github/docs/README.md). On
# 2026-12-01 and 12-02 it failed the same way fourteen times with the cache
# restored, all three runs each time, within two minutes: with the network,
# Gradle still asked the repositories about a plugin it had in its cache.
# Only the messages Gradle prints for that are retried (RESOLVING, below),
# and only in its account of the failure, from its first "* What went
# wrong:" on, so that a line of the build's own output (a compiler's, a
# test's) does not count. Any other failure ends the step at once, with
# Gradle's exit status, and so does a failed dependency verification
# (android/gradle/verification-metadata.xml), which is not a network's
# failure and must not look like one.
#
# Gradle's output, stdout and stderr, goes to stdout as it comes and is kept
# in a temporary file, to be looked through when Gradle fails. Each retry
# prints one line, a GitHub warning, saying which run failed and which of
# the messages Gradle printed.
set -uo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: gradle-retry.sh <command> [<argument>...]" >&2
  exit 2
fi

ATTEMPTS=4
# What Gradle prints when it could not get a plugin or a library, or a file
# of one, from the repositories, or, with --offline, from its cache.
RESOLVING=(
  "was not found in any of the following sources"
  "Could not resolve"
  "Could not GET"
  "Could not HEAD"
  "Could not download"
  "available for offline mode"
)
NOT_RETRIED="Dependency verification failed"

output="$(mktemp)"
trap 'rm -f "$output"' EXIT

# Runs the command given. Sets status, Gradle's exit status, and reason: the
# message of RESOLVING that Gradle's account of the failure holds, or nothing.
run() {
  "$@" 2>&1 | tee "$output"
  status="${PIPESTATUS[0]}"
  reason=""
  [ "$status" -eq 0 ] && return
  # Gradle's account of the failure: from its first "* What went wrong:" to the end.
  local summary message
  summary="$(sed -n '/^\* What went wrong:$/,$p' "$output")"
  if [ -n "$summary" ] && ! grep -qF -- "$NOT_RETRIED" <<<"$summary"; then
    for message in "${RESOLVING[@]}"; do
      if grep -qF -- "$message" <<<"$summary"; then
        reason="$message"
        break
      fi
    done
  fi
}

if [ "${GRADLE_CACHE_RESTORED:-}" = true ]; then
  run "$@" --offline
  [ "$status" -eq 0 ] && exit 0
  [ -n "$reason" ] || exit "$status"
  echo "::warning::gradle-retry: with --offline Gradle did not find a plugin or a library in the restored cache (Gradle printed \"$reason\"); running it with the network"
fi

attempt=1
while :; do
  run "$@"
  [ "$status" -eq 0 ] && exit 0
  [ -n "$reason" ] || exit "$status"
  if [ "$attempt" -ge "$ATTEMPTS" ]; then
    echo "::warning::gradle-retry: attempt $attempt of $ATTEMPTS failed resolving a plugin or a library (Gradle printed \"$reason\"); not running it again"
    exit "$status"
  fi

  wait_seconds=$((60 * attempt))
  echo "::warning::gradle-retry: attempt $attempt of $ATTEMPTS failed resolving a plugin or a library (Gradle printed \"$reason\"); running it again in $wait_seconds seconds"
  sleep "$wait_seconds"
  attempt=$((attempt + 1))
done
