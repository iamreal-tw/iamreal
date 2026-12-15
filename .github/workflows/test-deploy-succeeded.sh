#!/usr/bin/env bash
# ADR-0029: a production tag must point to a commit S that both test sites ran
# together: a successful run of deploy-verified-test.yml on main whose job
# "Pair <S> <web version> <studio version>" succeeded (worker/docs/deploy-test.md).
# The run's own head_sha may be a later commit, so the job name is read.
set -euo pipefail

if ! [[ $GITHUB_REF =~ ^refs/tags/v[0-9]{4}\.(0[1-9]|1[0-2])\.(0[1-9]|[12][0-9]|3[01])(\.[1-9][0-9]*)?$ ]]; then
  echo "::error::expected a date version tag (vYYYY.MM.DD or vYYYY.MM.DD.N)"
  exit 1
fi

api() {
  printf 'Authorization: Bearer %s\n' "$GH_TOKEN" | curl -q --silent --show-error --fail --header @- --header 'Accept: application/vnd.github+json' --header 'X-GitHub-Api-Version: 2022-11-28' "$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/$1"
}

# Use the checked-out commit, including when the tag is annotated.
sha=$(git rev-parse HEAD)
# The Pair job for S follows S's own verification, so only runs created within
# 7 days of S's commit time are read; an older tag (a rollback) is found too.
since=$(git show -s --format=%ct HEAD)
range=$(jq -rn --argjson t "$since" '"\($t | todate)..\($t + 7 * 86400 | todate)"')
ids=""
for page in 1 2 3 4 5 6 7 8 9 10; do
  if ! runs=$(api "actions/workflows/deploy-verified-test.yml/runs?branch=main&status=success&created=$range&per_page=100&page=$page"); then
    echo "::error::could not read deploy-verified-test.yml runs from GitHub"
    exit 1
  fi
  if ! found=$(jq -r '.workflow_runs | if type == "array" then .[] | select(.head_branch == "main" and .conclusion == "success") | .id else error("no list of runs") end' <<< "$runs"); then
    echo "::error::unexpected reply listing deploy-verified-test.yml runs"
    exit 1
  fi
  ids+="$found"$'\n'
  [[ $(jq '.workflow_runs | length' <<< "$runs") -lt 100 ]] && break
done

for id in $ids; do
  [[ $id =~ ^[0-9]+$ ]] || { echo "::error::unexpected run id"; exit 1; }
  if ! jobs=$(api "actions/runs/$id/jobs?per_page=100"); then
    echo "::error::could not read the jobs of run $id"
    exit 1
  fi
  if jq -e --arg prefix "Pair $sha " '.jobs | type == "array" and any(.[]; (.name | type == "string" and startswith($prefix)) and .conclusion == "success")' <<< "$jobs" > /dev/null; then
    echo "both test sites ran $sha together (deploy-verified-test.yml run $id)"
    exit 0
  fi
done

echo "::error::no successful Pair job for $sha in successful deploy-verified-test.yml runs on main created $range"
exit 1
