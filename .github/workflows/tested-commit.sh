#!/usr/bin/env bash
# Stops an upload of the production app unless the commit it is given is one
# the test app was uploaded from (#641; ADR-0036, "Who uploads and who releases"): what goes
# to the production app's testers is then the code the test app was tested
# with on the test site, not what main has become since.
#
#   tested-commit.sh <the test app's upload workflow> <commit>
#
# The first job of upload-android.yml (upload-android-test.yml) and of
# upload-ios.yml (upload-ios-test.yml) runs it, on main, in a checkout of
# main with its whole history; <commit> is the run's input, given in full or
# abbreviated (7 characters or more). Two conditions, each with its own
# message, before anything is built:
# 1. the commit is in main's history: HEAD, where the run started, or a
#    commit before it (git merge-base --is-ancestor);
# 2. a run of the test app's upload workflow, on main, for exactly that
#    commit, succeeded: GitHub's REST API, "List workflow runs for a
#    workflow"
#    (https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow),
#    asked for that commit (head_sha), on main, that succeeded, and the
#    answer read again for the same three, in case a filter was not applied.
# Then it writes commit=<the whole SHA> to GITHUB_OUTPUT, for the build job
# to check out, and says which run tested it, in the log and the run's
# summary.
#
# GH_TOKEN is the job's token, which may read the runs (actions: read); it
# goes to curl through a pipe, as its header file (--header @-), never on a
# command line. GITHUB_API_URL and GITHUB_REPOSITORY are the runner's. curl
# and jq are the runner's.
#
# Each stop is one ::error:: line on stdout, which GitHub shows on the run's
# page as an annotation ("Workflow commands for GitHub Actions"). What comes
# from whoever started the run goes into it only quoted by printf %q, which
# leaves no newline in it: a newline would start a workflow command of its
# own. GitHub's answer, when it is not one, goes to stderr, indented.
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "::error::usage: tested-commit.sh <the test app's upload workflow> <commit>"
  exit 2
fi
workflow=$1
commit=$2
case "$workflow" in
  upload-android-test.yml | upload-ios-test.yml) ;;
  *)
    printf '::error::not the upload workflow of a test app: %q\n' "$workflow"
    exit 2
    ;;
esac

# A SHA as GitHub shows one, before git is asked about it: no ref, no option, no other way of naming a commit.
if ! [[ $commit =~ ^[0-9a-f]{7,40}$ ]]; then
  printf "::error::not a commit's SHA: %q (give the commit of main the test app was uploaded from, 7 to 40 characters of 0-9 and a-f)\n" "$commit"
  exit 1
fi
if ! sha=$(git rev-parse --verify --quiet "$commit^{commit}"); then
  echo "::error::no commit $commit in this repository, or more than one that starts with it"
  exit 1
fi

# 1. In main's history.
if ! git merge-base --is-ancestor "$sha" HEAD; then
  echo "::error::$sha is not in main's history: only a commit of main is uploaded"
  exit 1
fi

# 2. The test app's upload succeeded on it.
url="$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/actions/workflows/$workflow/runs?head_sha=$sha&branch=main&status=success&per_page=100"
if ! answer=$(printf 'Authorization: Bearer %s\n' "$GH_TOKEN" | curl --silent --show-error --fail-with-body --header @- --header 'Accept: application/vnd.github+json' --header 'X-GitHub-Api-Version: 2022-11-28' "$url"); then
  echo "::error::could not read the runs of $workflow from GitHub; its answer is below"
  printf '%s\n' "$answer" | sed 's/^/  /' >&2
  exit 1
fi
if ! tested=$(printf '%s' "$answer" | jq --raw-output --arg sha "$sha" '[(.workflow_runs // error("no workflow_runs"))[] | select(.head_sha == $sha and .head_branch == "main" and .conclusion == "success")] | first | .html_url // empty'); then
  echo "::error::GitHub's answer for the runs of $workflow is not a list of runs; it is below"
  printf '%s\n' "$answer" | sed 's/^/  /' >&2
  exit 1
fi
if [ -z "$tested" ]; then
  echo "::error::$workflow has not succeeded on $sha: upload the test app from it first (a run of $workflow on main when main was at $sha), test it on the test site, then upload the production app with that commit"
  exit 1
fi

echo "commit=$sha" >> "$GITHUB_OUTPUT"
echo "$sha is in main's history, and $workflow uploaded the test app from it: $tested"
echo "Builds $sha, the commit $workflow uploaded the test app from: $tested" >> "$GITHUB_STEP_SUMMARY"
