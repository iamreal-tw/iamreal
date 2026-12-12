#!/usr/bin/env bash
# ADR-0029: a production tag must point to a commit deployed by Actions to test.
set -euo pipefail

if ! [[ $GITHUB_REF =~ ^refs/tags/v[0-9]{4}\.(0[1-9]|1[0-2])\.(0[1-9]|[12][0-9]|3[01])(\.[1-9][0-9]*)?$ ]]; then
  echo "::error::expected a date version tag (vYYYY.MM.DD or vYYYY.MM.DD.N)"
  exit 1
fi

# Use the checked-out commit, including when the tag is annotated.
sha=$(git rev-parse HEAD)
url="$GITHUB_API_URL/repos/$GITHUB_REPOSITORY/actions/workflows/deploy-test.yml/runs?head_sha=$sha&branch=main&event=push&status=success&per_page=100"
if ! runs=$(printf 'Authorization: Bearer %s\n' "$GH_TOKEN" | curl -q --silent --show-error --fail --header @- --header 'Accept: application/vnd.github+json' --header 'X-GitHub-Api-Version: 2022-11-28' "$url"); then
  echo "::error::could not read deploy-test.yml runs from GitHub"
  exit 1
fi

if ! jq -e --arg sha "$sha" '
  .workflow_runs | if type == "array" then
    any(.[]; .head_sha == $sha and .head_branch == "main" and .event == "push" and .conclusion == "success")
  else false end
' <<< "$runs" > /dev/null; then
  echo "::error::no successful test deployment for $sha on main"
  exit 1
fi

echo "deploy-test.yml succeeded for $sha on main"
