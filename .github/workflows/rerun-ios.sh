#!/usr/bin/env bash
# Runs a run of checks-ios.yml again, once, when no runner took its job (#869).
#
#   rerun-ios.sh <the run's id>
#
# GitHub cancels a job no machine was found for after about 15 minutes; its
# macOS machines run short (https://github.com/actions/runner-images/issues/15291).
# rerun-ios.yml runs this on main when a run of checks-ios.yml has ended as a
# failure. What decides is read from GitHub's REST API here, not from the
# event:
# 1. the run is of checks-ios.yml, for a pull request, at its first attempt,
#    and ended as a failure. One that a newer push replaced, or that somebody
#    cancelled, ends as cancelled;
# 2. no job of it was on a runner (runner_id 0, or null for a skipped one):
#    at least one was cancelled, and the others were cancelled or skipped, as
#    comment-ios is when ios, which it needs, did not run. A job that failed
#    was on one;
# 3. no newer run of checks-ios.yml is there for the same branch of the same
#    repository. The runs of one pull request are in one concurrency group,
#    and the older one, run again, would cancel the newer. The branch stands
#    for the pull request, whose number the API leaves out of some runs: two
#    pull requests from one branch count as one, and the older run is then
#    left as it is. A push in the seconds between this and the re-run is not
#    seen: the newer run may be cancelled, and is then run again by hand.
# Otherwise it says why not and changes nothing. A run at its second attempt
# is never run again, so there is no loop.
#
# GH_TOKEN is the job's token, which may write to Actions (actions: write:
# "Re-run a workflow",
# https://docs.github.com/en/rest/actions/workflow-runs#re-run-a-workflow);
# it goes to curl through a pipe, as its header file (--header @-), never on
# a command line. GitHub's answer to a re-run it refuses goes to stderr,
# indented. GITHUB_API_URL and GITHUB_REPOSITORY are the runner's. curl
# and jq are the runner's. The branch's name, which whoever opened the pull
# request chose, stays inside jq: it is never printed or put into a command
# or an address.
set -euo pipefail

if [ "$#" -ne 1 ] || ! [[ $1 =~ ^[0-9]+$ ]]; then
  echo "::error::usage: rerun-ios.sh <the run's id, a number>"
  exit 2
fi
id=$1
actions="$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/actions"

# api <curl's arguments>: one call.
api() {
  printf 'Authorization: Bearer %s\n' "$GH_TOKEN" |
    curl --silent --show-error --max-time 30 --header @- --header 'Accept: application/vnd.github+json' --header 'X-GitHub-Api-Version: 2022-11-28' "$@"
}
# read_api <address>: what GitHub answers, which is not nothing. curl tries again by itself what may pass (a timeout, a 5xx), 3 times at most.
read_api() {
  local answer
  answer=$(api --fail --retry 3 "$1") && [ -n "$answer" ] && printf '%s' "$answer"
}
stop() {
  echo "::error::$1"
  exit 1
}
leave() {
  echo "Not run again: $1"
  exit 0
}

# 1. The run.
run=$(read_api "$actions/runs/$id") || stop "could not read run $id from GitHub"
first=$(printf '%s' "$run" | jq --raw-output 'if .id == null then error("no run") else .path == ".github/workflows/checks-ios.yml" and .event == "pull_request" and .run_attempt == 1 and .status == "completed" and .conclusion == "failure" end') || stop "GitHub's answer for run $id is not a run"
[ "$first" = true ] || leave "run $id is not a pull request's run of checks-ios.yml that ended as a failure at its first attempt"

# 2. Its jobs.
jobs=$(read_api "$actions/runs/$id/attempts/1/jobs?per_page=100") || stop "could not read the jobs of run $id from GitHub"
untaken=$(printf '%s' "$jobs" | jq --raw-output '(.jobs // error("no jobs")) | any(.[]; .conclusion == "cancelled") and all(.[]; (.conclusion == "cancelled" or .conclusion == "skipped") and (.runner_id // 0) == 0)') || stop "GitHub's answer for the jobs of run $id is not a list of jobs"
[ "$untaken" = true ] || leave "run $id has a job a runner took, or none that was cancelled"

# 3. No newer run in the same concurrency group.
runs=$(read_api "$actions/workflows/checks-ios.yml/runs?event=pull_request&per_page=100") || stop "could not read the runs of checks-ios.yml from GitHub"
newer=$(printf '%s\n%s' "$run" "$runs" | jq --raw-output --slurp '.[0] as $run | (.[1].workflow_runs // error("no workflow_runs")) | any(.[]; .run_number > $run.run_number and .head_branch == $run.head_branch and .head_repository.id == $run.head_repository.id)') || stop "GitHub's answer for the runs of checks-ios.yml is not a list of runs"
[ "$newer" = false ] || leave "checks-ios.yml has a newer run than $id for the same branch"

# Asked once: a re-run GitHub began without answering would be refused the second time.
if ! answer=$(api --fail-with-body --request POST "$actions/runs/$id/rerun"); then
  printf '%s\n' "$answer" | sed 's/^/  /' >&2
  stop "GitHub did not say it runs $id again; its answer is above"
fi
message="No runner took the iOS check; run again, once: $(printf '%s' "$run" | jq --raw-output .html_url)"
echo "$message"
echo "$message" >> "$GITHUB_STEP_SUMMARY"
