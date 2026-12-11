#!/usr/bin/env bash
# What changed files call for: run by the changes job of
# checks.yml, which decides which required checks run (#206, #1379), and by the one
# of checks-ios.yml, which decides whether the simulator and archive jobs run their
# reverse tests (#1084). The only place either is decided. Plain bash and git.
#
# Reads from the environment (the env of the changes job):
#   EVENT_NAME          the event's name
#   BASE_SHA, HEAD_SHA  on pull_request: the tip of the base branch and the
#                       pull request's head; on merge_group: the base and
#                       head of the whole merge group
#   CHECKS              the names of what is decided, separated by spaces,
#                       each of lowercase letters and `-`: the required
#                       checks in checks.yml; in checks-ios.yml
#                       `reverse-tests`, the steps that test the checks of
#                       ios/ (below, each name is called a check)
#   <NAME>_PATHS        for each name (GO_PATHS, DEVICE_CORE_PATHS: the name
#                       in capitals, `-` as `_`): its list, patterns
#                       separated by spaces: the lists of
#                       worker/test/workflows.ts
#   GITHUB_OUTPUT       where `<check>=true` or `<check>=false` is written
#
# On pull_request, diff BASE...HEAD to compare the PR's head with its merge
# base, as GitHub's paths filter does. On merge_group, diff BASE..HEAD to
# compare the two trees and include every PR in the group. On either event
# a check runs when a changed file matches its list. A renamed file counts
# under both names. On pushes, manual runs and other events, every check runs.
#
# A pattern is matched against the whole path from the repository's root,
# and is one of two forms: a path (that file only), or `<directory>/**`
# (every file under it). Invalid patterns, missing SHAs and diff errors fail
# the changes job. checks.yml then runs every required check. In
# checks-ios.yml ios-tests and ios-builds are skipped, and the ios check fails.
set -euf -o pipefail
export LC_ALL=C

: "${GITHUB_OUTPUT:?}" "${EVENT_NAME:?}" "${CHECKS:?}"
checks=$CHECKS
for check in $checks; do
  case "$check" in
    *[!a-z-]*) echo "CHECKS: a name that is not of lowercase letters and -" >&2; exit 1 ;;
  esac
done

case "$EVENT_NAME" in
  pull_request) range="${BASE_SHA:?}...${HEAD_SHA:?}" ;;
  merge_group) range="${BASE_SHA:?}..${HEAD_SHA:?}" ;;
  *)
    for check in $checks; do
      echo "$check=true" >> "$GITHUB_OUTPUT"
      echo "$check: runs ($EVENT_NAME: every check runs)"
    done
    exit 0
    ;;
esac

changed=$(mktemp)
trap 'rm -f -- "$changed"' EXIT
git diff --name-only --no-renames -z --end-of-options "$range" -- > "$changed"

for check in $checks; do
  name=$(printf %s "$check" | tr 'a-z-' 'A-Z_')_PATHS
  patterns=${!name-}
  [ -n "$patterns" ] || { echo "$name is empty" >&2; exit 1; }
  for pattern in $patterns; do
    # As pathsProblems of worker/test/workflows.ts: parts of letters, digits, `.`, `_`, `-`,
    # with one `/` between them, none of them `.` or `..`, then `/**` or nothing.
    case "/${pattern%/\*\*}/" in
      *[!A-Za-z0-9._/-]* | *//* | */./* | */../*) echo "$name: a pattern that is not a path or <directory>/**" >&2; exit 1 ;;
    esac
  done
  why=
  while IFS= read -r -d '' file; do
    for pattern in $patterns; do
      directory=${pattern%/\*\*}
      if [ "$directory" = "$pattern" ]; then
        if [ "$file" = "$pattern" ]; then why="$file"; fi
      else
        case "$file" in "$directory"/*) why="$file" ;; esac
      fi
      if [ -n "$why" ]; then break 2; fi
    done
  done < "$changed"
  if [ -n "$why" ]; then
    echo "$check=true" >> "$GITHUB_OUTPUT"
    # A file's name is the contributor's to choose. Every character of it outside printable
    # ASCII is printed as `?`: a name with a new line and `::` in it must not put a line of its
    # own in the log, where the runner reads workflow commands.
    echo "$check: runs ($(printf %s "$why" | tr -c '[:print:]' '?') matches $pattern)"
  else
    echo "$check=false" >> "$GITHUB_OUTPUT"
    echo "$check: skipped (no changed file matches $name)"
  fi
done
