#!/usr/bin/env bash
# What changed files call for: run by the changes job of
# checks.yml, which decides which required checks run (#206, #1379), and by the one
# of checks-ios.yml, which decides whether the simulator and archive jobs run their
# reverse tests (#1084). Both use plain bash and git, with no arguments.
# The separate "candidate V S" mode below uses Python 3 and git (#1598).
#
# With no arguments, reads from the environment (the env of the changes job):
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
#   MERGE_GROUP_PATH_EXEMPTIONS  exact paths, separated by spaces, exempt from
#                              the merge group's unknown-path fallback
#   STUDIO_FILES, ADMIN_FILES  exact files eligible for the narrower suites
#                              in checks.yml only (#1611)
#   GITHUB_OUTPUT       where `<check>=true` or `<check>=false` is written
#
# On pull_request, diff BASE...HEAD to compare the PR's head with its merge
# base, as GitHub's paths filter does. On merge_group, diff BASE..HEAD to
# compare the two trees and include every PR in the group. A merge group
# with any path outside all check lists and the explicit exemptions runs
# every check. Only an entirely backoffice diff overrides the usual path
# lists. Otherwise a check runs when a changed path matches its list.
# Renames count under both names. Other events run every check.
#
# A pattern is matched against the whole path from the repository's root,
# as a literal path, `<directory>/**`, `**/<basename>` or `**/*.go`.
# The last two also match at the root. Invalid patterns, missing SHAs and diff errors fail
# the changes job. checks.yml then runs every required check. In
# checks-ios.yml ios-tests and ios-builds are skipped, and the ios check fails.
set -euf -o pipefail
export LC_ALL=C

# Caller supplies a trusted checkout with a freshly fetched origin/main.
# No checkout, ref writes or GITHUB_OUTPUT. Print one JSON record on success.
if [ "${1-}" = candidate ]; then
  [ "$#" -eq 3 ] || { echo "usage: changed-paths.sh candidate <V or -> <S>" >&2; exit 2; }
  exec python3 -I - "$(dirname "$0")/../circuits-paths.json" "$2" "$3" <<'PY'
import json
import re
import subprocess
import sys

rules, base, sha = sys.argv[1:]

def git(*args):
    try:
        return subprocess.check_output(["git", "--no-replace-objects", *args])
    except subprocess.CalledProcessError:
        sys.exit("cannot verify candidate history: git " + args[0] + " failed")

def position(history, value):
    if not re.fullmatch("[0-9a-f]{40}", value):
        sys.exit("expected a full commit SHA")
    if value not in history:
        sys.exit(value + " is not on the first-parent history of origin/main")
    return history.index(value) + 1

if git("rev-parse", "--is-shallow-repository").strip() != b"false":
    sys.exit("candidate mode requires a complete history")
main = git("show-ref", "--verify", "--hash", "refs/remotes/origin/main").decode("ascii").strip()
history = git("rev-list", "--first-parent", "--reverse", main, "--").decode("ascii").splitlines()
end = position(history, sha)
base = None if base == "-" else base
start = position(history, base) if base is not None else 0
if start >= end:
    sys.exit("V must precede S on the first-parent history of origin/main")
revision = base + ".." + sha if base else sha

# --first-parent affects the walk. --diff-merges selects the parent for
# the diff too, so only the net effect of each merge enters the union.
raw = git("log", "--first-parent", "--diff-merges=first-parent", "--root",
          "--format=", "--name-only", "--no-renames", "--no-show-signature", "-z", revision, "--")
paths = sorted(set(raw.decode("utf-8").split("\0")) - {""})

with open(rules, encoding="utf-8") as f:
    lists = json.load(f)
patterns = lists["inputs"] + lists["rootFiles"] + [lists["workflow"]]
if not lists["inputs"] or not lists["rootFiles"] or not all(re.fullmatch(r"[\w./-]+(/\*\*)?", p) for p in patterns):
    sys.exit("invalid CIRCUITS_PATHS")

def reason(path):
    if any(path.startswith(p[:-2]) if p.endswith("/**") else path == p for p in patterns):
        return "circuit-input"
    if path.startswith((".github/workflows/", ".github/circuits-paths.json", "worker/test/workflows.",
                        "worker/test/verified-", "device-core/", "verifier/", "web/scripts/",
                        "worker/scripts/", "studio/scripts/")):
        return "tool-or-policy"
    # Only ordinary admin UI and backend sources are exempt. A path known to
    # the TypeScript check, for example, need not be unrelated to the tools.
    if path.startswith(("worker/admin-ui/", "worker/src/admin/", "studio/src/")) and path.endswith((".css", ".ts", ".tsx")):
        return None
    return "unclassified"

reasons = sorted(set(map(reason, paths)) - {None})
if base is None:
    reasons.insert(0, "first")
print(json.dumps(dict(main=main, base=base, sha=sha, commits=history[start:end],
                      paths=paths, full=True, cold_rebuild=bool(reasons), reasons=reasons)))
PY
fi

: "${GITHUB_OUTPUT:?}" "${EVENT_NAME:?}" "${CHECKS:?}"
checks=$CHECKS
for check in $checks; do
  case "$check" in
    *[!a-z-]*) echo "CHECKS: a name that is not of lowercase letters and -" >&2; exit 1 ;;
  esac
done

run_all() {
  local check
  for check in $checks; do
    echo "$check=true" >> "$GITHUB_OUTPUT"
    echo "$check: runs ($1)"
  done
}

paths_env_name() {
  printf '%s_PATHS' "$1" | tr 'a-z-' 'A-Z_'
}

path_matches() {
  case "$2" in
    '**/*.go') case "$1" in *.go) return 0 ;; esac ;;
    '**/'*) [ "${1##*/}" = "${2#\*\*/}" ] && return 0 ;;
    */'**') case "$1" in "${2%/\*\*}"/*) return 0 ;; esac ;;
    *) [ "$1" = "$2" ] && return 0 ;;
  esac
  return 1
}

case "$EVENT_NAME" in
  pull_request) range="${BASE_SHA:?}...${HEAD_SHA:?}" ;;
  merge_group) range="${BASE_SHA:?}..${HEAD_SHA:?}" ;;
  *)
    run_all "$EVENT_NAME: every check runs"
    exit 0
    ;;
esac

changed=$(mktemp)
trap 'rm -f -- "$changed"' EXIT
git diff --name-only --no-renames -z --end-of-options "$range" -- > "$changed"

all_patterns=
for check in $checks; do
  name=$(paths_env_name "$check")
  patterns=${!name-}
  [ -n "$patterns" ] || { echo "$name is empty" >&2; exit 1; }
  for pattern in $patterns; do
    # As pathsProblems of worker/test/workflows.ts. A **/ prefix only accepts
    # a basename and the one Go suffix pattern.
    path=${pattern%/\*\*}
    case "$pattern" in
      '**/*.go') continue ;;
      '**/'*)
        path=${pattern#\*\*/}
        case "$path" in */*) echo "$name: invalid path pattern: $pattern" >&2; exit 1 ;; esac
        ;;
    esac
    case "/$path/" in
      *[!A-Za-z0-9._/-]* | *//* | */./* | */../*) echo "$name: invalid path pattern: $pattern" >&2; exit 1 ;;
    esac
  done
  all_patterns="$all_patterns $patterns"
done

in_list() {
  local path
  for path in $2; do
    [ "$1" = "$path" ] && return 0
  done
  return 1
}

# Match whole file names, including both sides of a rename. A new file
# beside a reviewed one must still go through the normal lists.
backoffice_only() {
  local file studio=false admin=false matched
  [ -s "$changed" ] && [ -n "${STUDIO_FILES-}" ] && [ -n "${ADMIN_FILES-}" ] || return 1
  while IFS= read -r -d '' file; do
    matched=false
    if in_list "$file" "$STUDIO_FILES"; then studio=true; matched=true; fi
    if in_list "$file" "$ADMIN_FILES"; then admin=true; matched=true; fi
    "$matched" || return 1
    case "$file" in web/*) web=true ;; esac
  done < "$changed"
  if "$studio" && "$admin"; then scope=both
  elif "$studio"; then scope=studio
  elif "$admin"; then scope=admin
  else return 1
  fi
}

web=false
if backoffice_only; then
  echo "backoffice=$scope" >> "$GITHUB_OUTPUT"
  echo "backoffice-web=$web" >> "$GITHUB_OUTPUT"
  for check in $checks; do
    if [ "$check" = typescript ]; then
      echo "$check=true" >> "$GITHUB_OUTPUT"
      echo "$check: runs (backoffice only: $scope)"
    else
      echo "$check=false" >> "$GITHUB_OUTPUT"
      echo "$check: skipped (backoffice only)"
    fi
  done
  exit 0
fi

if [ "$EVENT_NAME" = merge_group ]; then
  while IFS= read -r -d '' file; do
    for pattern in $all_patterns; do
      if path_matches "$file" "$pattern"; then continue 2; fi
    done
    for ignored in ${MERGE_GROUP_PATH_EXEMPTIONS-}; do
      if [ "$file" = "$ignored" ]; then continue 2; fi
    done
    run_all "unclassified merge group path: $(printf %s "$file" | tr -c '[:print:]' '?')"
    exit 0
  done < "$changed"
fi

for check in $checks; do
  name=$(paths_env_name "$check")
  patterns=${!name}
  why=
  while IFS= read -r -d '' file; do
    for pattern in $patterns; do
      if path_matches "$file" "$pattern"; then
        why="$file"
        break 2
      fi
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
