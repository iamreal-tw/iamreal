#!/usr/bin/env bash
# Upload receipts only. The parent independently checks traffic after both uploads.
set -euo pipefail
repo=iamreal-tw/iamreal
sha_re='^[0-9a-f]{40}$'
number='^[1-9][0-9]{0,14}$'
uuid='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

record() {
  local site=$1 upload=unknown version=
  [[ $site == iamreal-test || $site == iamreal-studio-test ]]
  [[ $DEPLOY_SHA =~ $sha_re && $GITHUB_RUN_ID =~ $number && $GITHUB_RUN_ATTEMPT =~ $number ]]
  if [[ $UPLOAD_RESULT == skipped ]]; then
    upload=skipped
  elif [[ $UPLOAD_RESULT == success ]]; then
    if [[ $site == iamreal-studio-test && $NOT_CONFIGURED == true ]]; then
      upload=not_configured
    elif [[ -f $RUNNER_TEMP/deploy.jsonl ]] && version=$(jq -ser --arg site "$site" '
      map(select(.type == "deploy")) | select(length == 1) | .[0] |
      select(.version == 1 and .worker_name == $site and .wrangler_environment == "test") |
      .version_id | strings | select(length == 36)
    ' "$RUNNER_TEMP/deploy.jsonl" 2>/dev/null) && [[ $version =~ $uuid ]]; then
      upload=uploaded
    fi
  fi
  if [[ $upload != uploaded ]]; then version=; fi
  # Only these fields leave the runner. A version returned by deploy is
  # not an independent observation of the version receiving traffic.
  jq -cn --arg site "$site" --arg workflow ".github/workflows/deploy-verified-test.yml" \
    --arg sha "$DEPLOY_SHA" --argjson run "$GITHUB_RUN_ID" --argjson attempt "$GITHUB_RUN_ATTEMPT" \
    --arg url "https://github.com/$repo/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT" \
    --arg upload "$upload" --arg version "$version" '
    {site:$site, environment:"test", sha:$sha, workflow:$workflow, run_id:$run, attempt:$attempt, url:$url,
     upload:$upload, version_id:(if $version == "" then null else $version end),
     effective_version_id:null, state:"unknown", checked_at:(now|todateiso8601)}'
}

[[ $# == 2 && $1 == record ]]
record "$2"
