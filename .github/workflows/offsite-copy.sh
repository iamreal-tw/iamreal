#!/usr/bin/env bash
set -euo pipefail
umask 077

if (( $# != 3 )) && ! [[ $# == 4 && $4 == -allow-outside-workflow ]]; then
  echo "Expected kind, data URL, bucket and optional -allow-outside-workflow." >&2
  exit 2
fi
if [[ ${GITHUB_WORKFLOW:-} != offsite-copy ]]; then
  if [[ ${4:-} != -allow-outside-workflow ]]; then
    echo "Run the offsite-copy workflow or explicitly pass -allow-outside-workflow." >&2
    exit 2
  fi
  echo "warning: outside the serialized offsite-copy workflow; ensure this is the only writer" >&2
fi

kind=$1
data=$2
bucket=$3
[[ $bucket =~ ^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$ ]]

export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=""
# Go compares the current S3 SHA-256 and validates downloaded samples.
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

work=$(mktemp -d "$RUNNER_TEMP/offsite-copy.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
export TMPDIR="$work"

# Each kind has its own role (ADR-0033): the production role trusts only the
# job in the environment offsite-copy-production and reaches only its bucket.
case "$kind" in
  test) branch=$TEST_FINGERPRINT_BRANCH role=iamreal-offsite-copy ;;
  production) branch=$PRODUCTION_FINGERPRINT_BRANCH role=iamreal-offsite-copy-prod ;;
  *) exit 1 ;;
esac
repo=https://github.com/iamreal-tw/fingerprints.git
git init -q "$work/independent"
git -C "$work/independent" fetch --quiet --no-tags --depth=1 "$repo" "refs/heads/$branch"
commit=$(git -C "$work/independent" rev-parse FETCH_HEAD)
git -C "$work/independent" show "$commit:fingerprints.jsonl" >"$work/independent/fingerprints.jsonl"
printf 'Independent fingerprints: %s at %s\n' "$branch" "$commit" | tee -a "$GITHUB_STEP_SUMMARY"

curl -fsS --max-time 30 \
  --header "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
  "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=sts.amazonaws.com" |
  jq -er '.value | select(type == "string" and length > 0)' >"$work/token"
echo "::add-mask::$(cat "$work/token")"

# The session can access only the configured bucket, whatever the role allows.
jq -n --arg bucket "arn:aws:s3:::$bucket" '{
  Version: "2012-10-17",
  Statement: [
    {Effect: "Allow", Action: "s3:ListBucket", Resource: $bucket},
    {Effect: "Allow", Action: ["s3:GetObject", "s3:GetObjectVersion", "s3:PutObject"],
     Resource: [($bucket + "/proof-log/*"), ($bucket + "/crl/*"), ($bucket + "/account-owner-settings/*")]}
  ]
}' >"$work/policy"

aws sts assume-role-with-web-identity \
  --role-arn "arn:aws:iam::403602306923:role/$role" \
  --role-session-name "offsite-copy-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT" \
  --web-identity-token "file://$work/token" \
  --policy "file://$work/policy" --duration-seconds 3600 --output json >"$work/credentials"
AWS_ACCESS_KEY_ID=$(jq -er .Credentials.AccessKeyId "$work/credentials")
AWS_SECRET_ACCESS_KEY=$(jq -er .Credentials.SecretAccessKey "$work/credentials")
AWS_SESSION_TOKEN=$(jq -er .Credentials.SessionToken "$work/credentials")
echo "::add-mask::$AWS_ACCESS_KEY_ID"
echo "::add-mask::$AWS_SECRET_ACCESS_KEY"
echo "::add-mask::$AWS_SESSION_TOKEN"
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
rm -f -- "$work/token" "$work/credentials"

status=0
"$RUNNER_TEMP/iamreal-verify" offsite-copy -proof-log "$kind" -data "$data" -bucket "$bucket" \
  -independent-directory "$work/independent" -independent-commit "$commit" "${@:4}" |
  tee "$work/copy.log" || status=$?
{
  grep -E '^(waiting: |independent fingerprints cover |sample passed: )' "$work/copy.log" || true
  tail -n 1 "$work/copy.log"
} >>"$GITHUB_STEP_SUMMARY"
exit "$status"
