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
# files) Gradle is first run with --offline added: every plugin and
# library the build names is then in the restored cache, which a whole
# `gradlew build` of the same build files filled, and Gradle asks no
# repository for anything (#825). Try both Central endpoints offline if
# necessary, since the metadata cache identifies repositories by URL. If
# neither has the dependencies cached, the runs above follow with the
# network. Any other failure ends the step at once, as below.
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
# The first network run keeps Gradle's usual logging. Network retries use
# --info for repository diagnostics and print selected output. Each retry
# warning says which run failed and which of the messages Gradle printed.
# Even-numbered network attempts use the Google Cloud Maven Central mirror
# for the whole invocation: Gradle resolves an artifact from the repository
# it used for that module's metadata.
set -uo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: gradle-retry.sh <command> [<argument>...]" >&2
  exit 2
fi

ATTEMPTS=4
MIRROR_ARGUMENT="-Piamreal.mavenCentralMirror=true"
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

# Show requests for the failed modules and connection errors that name only
# a public Maven host. Without coordinates, show only network errors.
repository_diagnostics() {
  printf '%s\n' "$@" | awk '
    FILENAME == "-" {
      if (!/Could not resolve |could not resolve plugin artifact /) next
      while (match($0, /[[:alnum:]_.-]+:[[:alnum:]_.-]+:[[:alnum:]][[:alnum:]_.+-]*/)) {
        coordinate = substr($0, RSTART, RLENGTH)
        $0 = substr($0, RSTART + RLENGTH)
        split(coordinate, parts, ":")
        gsub(/[.]/, "/", parts[1])
        sub(/[.]$/, "", parts[3])
        paths["/" parts[1] "/" parts[2] "/" parts[3] "/"] = 1
        has_paths = 1
      }
      next
    }
    /^I\/O exception .* processing request to .*https:\/\/(dl[.]google[.]com|repo[.]maven[.]apache[.]org|maven-central[.]storage-download[.]googleapis[.]com)(:[[:digit:]]+)?[ :\/]/ {
      if (!seen[$0]++ && ++shown <= 30) print
      next
    }
    /^(Downloading |Resource missing[.] \[HTTP |Failed to get resource: |Could not (GET|HEAD) )/ {
      if (!match($0, /https:\/\/(dl[.]google[.]com\/dl\/android\/maven2|repo[.]maven[.]apache[.]org\/maven2|maven-central[.]storage-download[.]googleapis[.]com\/maven2)\/[[:alnum:]_.+%\/-]+/)) next
      url = substr($0, RSTART, RLENGTH)
      relevant = 0
      for (path in paths) if (index(url, path)) relevant = 1
      if (!relevant && (has_paths || !/^(Failed to get resource: |Could not (GET|HEAD) )/)) next
      line = $0
      sub(/ to \/.*$/, "", line)
      if (!seen[line]++ && ++shown <= 30) print line
    }
  ' - "$output"
}

# Runs the command given. Sets status, Gradle's exit status, and reason: the
# message of RESOLVING that Gradle's account of the failure holds, or nothing.
run() {
  local mode="$1"
  shift
  local previous_summary="$summary" message
  if [ "$mode" = diagnostic ]; then
    "$@" --info --console=plain 2>&1 | tee "$output" | awk '
      /^FAILURE: / { failure = 1 }
      failure ||
      /^(> Task |[ew]: |BUILD (FAILED|SUCCESSFUL))/ ||
      /^([Ee]rror|[Ww]arning)(\[[^]]+\])?:/ ||
      /:[0-9]+(:[0-9]+)?: (error|warning):/ ||
      / > .* FAILED$/ { print; fflush() }
      /^BUILD (FAILED|SUCCESSFUL)/ { failure = 0 }
    '
    status="${PIPESTATUS[0]}"
  else
    "$@" 2>&1 | tee "$output"
    status="${PIPESTATUS[0]}"
  fi
  reason=""
  summary="$(sed -n '/^\* What went wrong:$/,$p' "$output")"
  if [ "$mode" = diagnostic ]; then
    repository_diagnostics "$previous_summary" "$summary"
  fi
  [ "$status" -eq 0 ] && return
  if [ -n "$summary" ] && ! grep -qF -- "$NOT_RETRIED" <<<"$summary"; then
    for message in "${RESOLVING[@]}"; do
      if grep -qF -- "$message" <<<"$summary"; then
        reason="$message"
        break
      fi
    done
  fi
}

summary=""
if [ "${GRADLE_CACHE_RESTORED:-}" = true ]; then
  run quiet "$@" --offline
  [ "$status" -eq 0 ] && exit 0
  [ -n "$reason" ] || exit "$status"
  echo "gradle-retry: trying the Google Cloud Maven Central mirror's cached dependencies with --offline"
  run quiet "$@" --offline "$MIRROR_ARGUMENT"
  [ "$status" -eq 0 ] && exit 0
  [ -n "$reason" ] || exit "$status"
  echo "::warning::gradle-retry: with --offline Gradle did not find a plugin or a library in the restored cache (Gradle printed \"$reason\"); running it with the network"
fi

attempt=1
mode=quiet
while :; do
  if (( attempt % 2 == 0 )); then
    echo "gradle-retry: using the Google Cloud Maven Central mirror for attempt $attempt of $ATTEMPTS"
    run "$mode" "$@" "$MIRROR_ARGUMENT"
  else
    run "$mode" "$@"
  fi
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
  mode=diagnostic
done
