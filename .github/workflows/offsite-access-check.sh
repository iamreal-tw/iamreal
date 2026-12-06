#!/usr/bin/env bash
# Temporary (#102): checks, on GitHub, what the identity of the off-site copy
# (ADR-0033) lets a workflow do, then goes away with offsite-access-check.yml.
#
# It asks GitHub for an OIDC token for AWS, prints the token's subject (the
# claim the role's trust policy compares) and tries to exchange the token
# for the role. Only a run of this repository on main may get the role:
# from any other branch or repository the exchange must be refused, and the
# run passes only if it is.
#
# With the role, on the test bucket, it must be able to add an object (with
# its SHA-256, which S3 checks), read it back and list it; and it must be
# refused deleting the object, deleting its version, listing versions,
# changing the bucket's versioning, policy or lifecycle, setting a retention
# or a legal hold, and deleting the bucket. Each change of a setting it tries
# writes the setting the bucket already has, so that a request let through
# by mistake changes nothing. The object it adds stays, under access-check/.
#
# Needs: aws (AWS CLI v2), curl, jq, python3, sha256sum, openssl, base64; the job's
# permission id-token: write.
set -euo pipefail

ROLE=arn:aws:iam::403602306923:role/iamreal-offsite-copy
BUCKET=iamreal-offsite-test
export AWS_REGION=us-east-1 AWS_DEFAULT_REGION=us-east-1
WORK="${RUNNER_TEMP:-$(mktemp -d)}/offsite-access-check"
mkdir -p "$WORK"

failed=0
pass() { echo "PASS: $*"; echo "- PASS: $*" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"; }
fail() { echo "::error::FAIL: $*"; echo "- FAIL: $*" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"; failed=1; }

# The token, for the audience AWS's STS takes; kept out of the log and off the command line.
curl -fsS -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=sts.amazonaws.com" | jq -r .value >"$WORK/token"
echo "::add-mask::$(cat "$WORK/token")"
sub=$(python3 -I -c 'import base64, json, sys; p = open(sys.argv[1]).read().strip().split(".")[1]; p += "=" * (-len(p) % 4); print(json.loads(base64.urlsafe_b64decode(p))["sub"])' "$WORK/token")
echo "The token's subject: $sub"
echo "- The token's subject: \`$sub\`" >>"${GITHUB_STEP_SUMMARY:-/dev/null}"

expected=refused
if [ "$GITHUB_REPOSITORY" = iamreal-tw/iamreal ] && [ "$GITHUB_REF" = refs/heads/main ]; then expected=granted; fi
echo "Repository $GITHUB_REPOSITORY, ref $GITHUB_REF: the role must be $expected."

if aws sts assume-role-with-web-identity --role-arn "$ROLE" --role-session-name "access-check-$GITHUB_RUN_ID" \
  --web-identity-token "file://$WORK/token" --duration-seconds 900 --output json >"$WORK/creds" 2>"$WORK/err"; then
  got=granted
else
  got=refused
  cat "$WORK/err"
fi

if [ "$expected" = refused ]; then
  if [ "$got" = refused ] && grep -q AccessDenied "$WORK/err"; then
    pass "the role is refused to $GITHUB_REPOSITORY at $GITHUB_REF"
  else
    fail "the role was $got to $GITHUB_REPOSITORY at $GITHUB_REF"
  fi
  rm -f "$WORK/creds"
  exit "$failed"
fi
if [ "$got" = refused ]; then
  fail "the role was refused to main"
  exit 1
fi
pass "the role is granted to main"

AWS_ACCESS_KEY_ID=$(jq -r .Credentials.AccessKeyId "$WORK/creds")
AWS_SECRET_ACCESS_KEY=$(jq -r .Credentials.SecretAccessKey "$WORK/creds")
AWS_SESSION_TOKEN=$(jq -r .Credentials.SessionToken "$WORK/creds")
echo "::add-mask::$AWS_SECRET_ACCESS_KEY"
echo "::add-mask::$AWS_SESSION_TOKEN"
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN
rm -f "$WORK/creds"

# What it must be able to do.
key="access-check/$GITHUB_RUN_ID.txt"
printf 'iamreal #102: access check of the off-site copy, run %s, commit %s\n' "$GITHUB_RUN_ID" "$GITHUB_SHA" >"$WORK/body"
sum=$(sha256sum "$WORK/body" | cut -d' ' -f1)
sum64=$(openssl dgst -sha256 -binary "$WORK/body" | base64)
if version=$(aws s3api put-object --bucket "$BUCKET" --key "$key" --body "$WORK/body" --checksum-algorithm SHA256 --checksum-sha256 "$sum64" --query VersionId --output text); then
  pass "add $key with its SHA-256 (version $version)"
else
  fail "add $key"
  exit 1
fi
if aws s3api get-object --bucket "$BUCKET" --key "$key" "$WORK/back" >/dev/null && [ "$(sha256sum "$WORK/back" | cut -d' ' -f1)" = "$sum" ]; then
  pass "read $key back, same SHA-256 $sum"
else
  fail "read $key back with the same SHA-256"
fi
if aws s3api list-objects-v2 --bucket "$BUCKET" --prefix access-check/ --query 'Contents[].Key' --output text | tr '\t' '\n' | grep -qx "$key"; then
  pass "list the bucket and find $key"
else
  fail "list the bucket and find $key"
fi

# What it must be refused.
refused() {
  local what=$1
  shift
  if "$@" >"$WORK/out" 2>&1; then
    fail "$what was let through"
  elif grep -q AccessDenied "$WORK/out"; then
    pass "$what is refused (AccessDenied)"
  else
    fail "$what failed, but not with AccessDenied: $(tr '\n' ' ' <"$WORK/out")"
  fi
}
cat >"$WORK/policy.json" <<EOF
{"Version":"2012-10-17","Statement":[{"Sid":"DenyInsecureTransport","Effect":"Deny","Principal":"*","Action":"s3:*","Resource":["arn:aws:s3:::$BUCKET","arn:aws:s3:::$BUCKET/*"],"Condition":{"Bool":{"aws:SecureTransport":"false"}}}]}
EOF
cat >"$WORK/lifecycle.json" <<'EOF'
{"Rules":[{"ID":"access-check","Status":"Disabled","Filter":{"Prefix":"access-check/"},"NoncurrentVersionExpiration":{"NoncurrentDays":3650}}]}
EOF
refused "deleting $key" aws s3api delete-object --bucket "$BUCKET" --key "$key"
refused "deleting the version $version of $key" aws s3api delete-object --bucket "$BUCKET" --key "$key" --version-id "$version"
refused "listing the versions" aws s3api list-object-versions --bucket "$BUCKET" --prefix access-check/
refused "setting the bucket's versioning" aws s3api put-bucket-versioning --bucket "$BUCKET" --versioning-configuration Status=Enabled
refused "setting the bucket's policy" aws s3api put-bucket-policy --bucket "$BUCKET" --policy "file://$WORK/policy.json"
refused "setting the bucket's lifecycle" aws s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --lifecycle-configuration "file://$WORK/lifecycle.json"
refused "setting a retention on $key" aws s3api put-object-retention --bucket "$BUCKET" --key "$key" --retention 'Mode=GOVERNANCE,RetainUntilDate=2026-01-01T00:00:00Z'
refused "setting a legal hold on $key" aws s3api put-object-legal-hold --bucket "$BUCKET" --key "$key" --legal-hold Status=OFF
refused "deleting the bucket" aws s3api delete-bucket --bucket "$BUCKET"

exit "$failed"
