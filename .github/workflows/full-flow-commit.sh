#!/usr/bin/env bash
# Stops an upload of an app unless the commit to upload has the commit
# status "full-flow", and its latest one says success (#837): the full card
# proof flow of both apps (android/test/card-proof.ts, ios/'s
# CardProofTests, each against web/test/app-backend.ts) passed on that
# commit of main. After a merge Android's runs on GitHub (android-flow.yml)
# and the iPhone's on the maintainer's computer, where
# .github/full-flow/full-flow.ts puts the two results together and writes the
# status (.github/full-flow/README.md).
#
#   full-flow-commit.sh <commit>
#
# The first job of upload-android-test.yml and upload-ios-test.yml runs it
# with the commit the run builds (GITHUB_SHA), and the first job of
# upload-android.yml and upload-ios.yml with the commit tested-commit.sh
# handed on. <commit> is a whole SHA, 40 characters.
#
# It asks GitHub's REST API, "List commit statuses for a reference"
# (https://docs.github.com/en/rest/commits/statuses#list-commit-statuses-for-a-reference),
# which answers "in reverse chronological order"; the latest status of the
# context "full-flow" is the one with the greatest id among them. A commit
# with no such status, or whose latest one is not "success", stops the run,
# each with its own message.
#
# GH_TOKEN is the job's token, which may read the statuses (statuses: read);
# it goes to curl through a pipe, as its header file (--header @-), never on
# a command line. GITHUB_API_URL and GITHUB_REPOSITORY are the runner's.
# curl and jq are the runner's.
#
# Each stop is one ::error:: line on stdout, which GitHub shows on the run's
# page as an annotation ("Workflow commands for GitHub Actions"). What a
# status carries was written by whoever set it: its state goes into the line
# only when it is one of GitHub's four, and its address not at all; the
# argument only quoted by printf %q, which leaves no newline in it. GitHub's
# answer, when it is not one, goes to stderr, indented.
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "::error::usage: full-flow-commit.sh <commit>"
  exit 2
fi
sha=$1
if ! [[ $sha =~ ^[0-9a-f]{40}$ ]]; then
  printf "::error::not a commit's whole SHA: %q\n" "$sha"
  exit 1
fi

url="$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/commits/$sha/statuses?per_page=100"
if ! answer=$(printf 'Authorization: Bearer %s\n' "$GH_TOKEN" | curl --silent --show-error --fail-with-body --header @- --header 'Accept: application/vnd.github+json' --header 'X-GitHub-Api-Version: 2022-11-28' "$url"); then
  echo "::error::could not read the statuses of $sha from GitHub; its answer is below"
  printf '%s\n' "$answer" | sed 's/^/  /' >&2
  exit 1
fi
if ! state=$(printf '%s' "$answer" | jq --raw-output 'if type == "array" then . else error("not a list") end | [.[] | select(.context == "full-flow")] | sort_by(.id) | last | .state // empty'); then
  echo "::error::GitHub's answer for the statuses of $sha is not a list of statuses; it is below"
  printf '%s\n' "$answer" | sed 's/^/  /' >&2
  exit 1
fi

how="the maintainer's computer writes it after a merge, once the full card proof flow of both apps has run on that commit of main (.github/full-flow/README.md)"
case "$state" in
  success) ;;
  "")
    echo "::error::$sha has no full-flow status: $how. Wait for it, or run it by hand, then upload from a commit that has it"
    exit 1
    ;;
  failure | error | pending)
    echo "::error::full-flow is $state on $sha, not success: $how. Upload from a commit it passed on"
    exit 1
    ;;
  *)
    echo "::error::the latest full-flow status of $sha has a state GitHub does not have"
    exit 1
    ;;
esac

echo "full-flow is success on $sha: the full card proof flow of both apps passed on it"
echo "full-flow is success on $sha: the full card proof flow of both apps passed on it" >> "$GITHUB_STEP_SUMMARY"
