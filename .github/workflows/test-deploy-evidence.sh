#!/usr/bin/env bash
# No upload command here. The current push writes a receipt; the rehearsal
# can read receipts but cannot produce release evidence (#1605, ADR-0029).
set -euo pipefail
repo=iamreal-tw/iamreal
sha_re='^[0-9a-f]{40}$'
number='^[1-9][0-9]{0,14}$'
uuid='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

site_details() {
  case "$1" in
    iamreal-test)
      workflow=deploy-test.yml id=424562882 count=4
      build="Build the card proof page and the Worker, and check both builds" ;;
    iamreal-studio-test)
      workflow=deploy-studio-test.yml id=437843837 count=1
      build="Build the studio's Worker, and check the build" ;;
    *) return 1 ;;
  esac
}

record() {
  local site=$1 workflow id build count upload=unknown version=
  site_details "$site"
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
  jq -cn --arg site "$site" --arg workflow ".github/workflows/$workflow" \
    --arg sha "$DEPLOY_SHA" --argjson run "$GITHUB_RUN_ID" --argjson attempt "$GITHUB_RUN_ATTEMPT" \
    --arg url "https://github.com/$repo/actions/runs/$GITHUB_RUN_ID/attempts/$GITHUB_RUN_ATTEMPT" \
    --arg upload "$upload" --arg version "$version" '
    {site:$site, environment:"test", sha:$sha, workflow:$workflow, run_id:$run, attempt:$attempt, url:$url,
     upload:$upload, version_id:(if $version == "" then null else $version end),
     effective_version_id:null, state:"unknown", checked_at:(now|todateiso8601)}'
}

# Ask the reviewed sibling, never a script from the candidate checkout.
verify_exact() {
  local main=$1 sha=$2 answer
  [[ $main =~ $sha_re && $sha =~ $sha_re ]]
  answer=$(printf '{"main":"%s","sha":"%s"}\n' "$main" "$sha" |
    bash "$(dirname "$0")/verified-commit.sh" exact)
  # exact checks the checklist at S. Only the response schema and consistency
  # of the sources are checked here, never the jobs in a newer checklist.
  jq -es --arg main "$main" --arg sha "$sha" --arg repo "$repo" '
    def positive: type == "number" and . > 0 and . == floor and . < 1e15;
    def sources: type == "array" and length > 0 and all(.[];
      (.run_id | positive) and (.attempt | positive) and
      .url == "https://github.com/\($repo)/actions/runs/\(.run_id)/attempts/\(.attempt)");
    def complete: .state == "success" and (.sources | sources) and (.reason | type == "string" and length > 0);
    length == 1 and (.[0] |
      .query == "exact" and .main == $main and .sha == $sha and complete and
      (.version | positive) and (.cold_rebuild | type == "boolean") and has("base") and
      (if .base == null then .cold_rebuild else (.base | length == 40 and test("^[a-f0-9]{40}$")) and .base != $sha end) and
      (.workflows | keys == ["android-flow.yml","checks-browser.yml","checks-circuits.yml","checks-ios.yml","checks.yml"]) and
      ([.sources[], .workflows[].sources[]] | group_by(.run_id) | all(.[]; (map(.attempt) | unique | length) == 1)) and
      ((.sources | map(.run_id)) as $round |
        all(.workflows | del(."android-flow.yml") | .[].sources[]; .run_id as $id | $round | index($id) != null)) and
      (.cold_rebuild as $cold | (.workflows | to_entries | all(.[];
        if .key == "checks-circuits.yml" and ($cold | not)
        then .value.state == "not_applicable" and .value.sources == []
        else (.value | complete) end))))' <<<"$answer" >/dev/null 2>&1
}

# Only the two existing push workflows have a known identity. Their run
# head must be S. Never use the notification's newer HEAD as that proof.
read_site() {
  local site=$1 run=$2 attempt=$3 workflow id build count dir="$work/$1"
  [[ $run =~ $number && $attempt =~ $number ]]
  site_details "$site"
  local path="repos/$repo/actions/runs/$run/attempts/$attempt"
  mkdir "$dir"
  gh api "$path" > "$dir/run"
  gh api "$path/jobs" > "$dir/jobs"
  # Exactly two jobs, both from this attempt. A partial page fails closed.
  jq -es --arg repo "$repo" --arg sha "$sha" --arg site "$site" --arg build "$build" --argjson count "$count" \
    --arg path ".github/workflows/$workflow" --argjson id "$id" --argjson run "$run" --argjson attempt "$attempt" '
    def passed: .status == "completed" and .conclusion == "success";
    def copies($action): [.steps[] | select(.name == ("Run actions/" + $action))] | length == $count;
    def step($name): [.steps[] | select(.name == $name)] | length == 1 and (.[0] | passed);
    length == 2 and (.[0] | passed and .id == $run and .run_attempt == $attempt and .workflow_id == $id and
      .repository.full_name == $repo and .head_repository.full_name == $repo and .path == $path and
      .event == "push" and .head_branch == "main" and .head_sha == $sha) and
    (.[1] | .total_count == 2 and (.jobs | map(.name) | sort) == ["build","deploy"] and
      all(.jobs[]; passed and .run_id == $run and .run_attempt == $attempt and .head_sha == $sha and
        all(.steps[]; passed) and step("Check the deployment commit") and
        (if .name == "build" then step($build) and
           copies("upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9") and
           ($site != "iamreal-test" or (step("Build the proof and CRL tree Container") and step("Pack the rebuilt web proving keys")))
         else copies("download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333") and
           step("Upload to " + $site) and step("Record the test deployment") and step("Keep the test deployment receipt") and
           ($site != "iamreal-test" or (step("Load the prebuilt proof Container") and step("Publish the web proving keys") and
           step("Check the public web proving keys before deploying") and step("Check the published web proving keys")))
         end)))' "$dir/run" "$dir/jobs" >/dev/null

  gh run download "$run" --repo "$repo" --name "receipt-$site-$sha-$run-$attempt" --dir "$dir" >/dev/null
  jq -esc --arg site "$site" --arg sha "$sha" --arg uuid "$uuid" --arg workflow ".github/workflows/$workflow" \
    --argjson run "$run" --argjson attempt "$attempt" \
    --arg url "https://github.com/$repo/actions/runs/$run/attempts/$attempt" '
    select(length == 1) | .[0] |
    select(.site == $site and .environment == "test" and .sha == $sha and .workflow == $workflow and
      .run_id == $run and .attempt == $attempt and .url == $url and .upload == "uploaded" and
      (.version_id | length == 36 and test($uuid)) and (.checked_at | (fromdateiso8601 | todateiso8601) == .)) |
    {site, environment, sha, workflow, run_id, attempt, url, upload, version_id, checked_at}' \
    "$dir/receipt.json" > "$work/$site.json"
}

# Only a stand-in can supply this joint service observation on stdin.
# There is no authorized live platform reader or release path here.
rehearse() {
  local main=$1 sha=$2
  verify_exact "$main" "$sha"
  [[ $3 != "$5" ]]
  read_site iamreal-test "$3" "$4"
  read_site iamreal-studio-test "$5" "$6"
  jq -es --arg sha "$sha" '
    def observed($r; $o):
      ($o.checked_at | (fromdateiso8601 | todateiso8601) == .) and
      ($o.checked_at | fromdateiso8601) >= ($r.checked_at | fromdateiso8601) and
      ($o.checked_at | fromdateiso8601) <= now and
      ($o.versions | length) == 1 and $o.versions[0].percentage == 100 and
      $o.versions[0].version_id == $r.version_id;
    select(length == 3) | .[2] as $snapshot |
    select($snapshot[.[0].site].checked_at == $snapshot[.[1].site].checked_at) |
    .[0:2] | map(. as $r | $snapshot[$r.site] as $o | select(observed($r; $o)) |
      . + {effective_version_id:.version_id, observed_at:$o.checked_at}) |
    select(length == 2) | {sha:$sha, sites:., paired:true, rehearsal:true, release_eligible:false}' \
    "$work/iamreal-test.json" "$work/iamreal-studio-test.json" -
}

case "${1:-}" in
  rehearse)
    # Keep malformed responses and diagnostics out of public output.
    work=$(mktemp -d)
    trap 'if (( $? != 0 )); then echo "{\"state\":\"unknown\",\"paired\":false,\"rehearsal\":true,\"release_eligible\":false}"; fi; rm -rf -- "$work"' EXIT
    shift
    rehearse "$@" 2>/dev/null ;;
  pin)
    verify_exact "$2" "$3"
    printf '%s\n' "$3" ;;
  record) record "$2" ;;
  *) exit 1 ;;
esac
