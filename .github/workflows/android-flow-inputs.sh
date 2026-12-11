#!/usr/bin/env bash
# Stage or verify the inputs the Android flow shares within one run.
# Run from the checkout. Each checksum covers the fixed filenames and bytes.
set -euo pipefail

app=$RUNNER_TEMP/android-fake-app
tools=$RUNNER_TEMP/android-test-tools
apk=android/app/build/outputs/apk/fake/app-fake.apk
app_files=(app-fake.apk 2048/verifying.key 4096/verifying.key)
tool_files=(spartan-verify iamreal-crl-root iamreal-verify)

digest() (
    cd "$1" || exit 1
    shift
    sha256sum "$@" | sha256sum | cut -d ' ' -f 1
)

check_digest() {
    local expected=$1 directory=$2 actual
    shift 2
    actual=$(digest "$directory" "$@")
    if [ "$actual" != "$expected" ]; then
        echo "::error::SHA-256 mismatch for ${directory##*/}" >&2
        exit 1
    fi
}

case ${1-} in
    stage-app)
        mkdir "$app"
        mkdir "$app/2048" "$app/4096"
        cp "$apk" "$app/app-fake.apk"
        for bits in 2048 4096; do
            cp "$RUNNER_TEMP/card-proof/$bits/verifying.key" "$app/$bits/verifying.key"
        done
        checksum=$(digest "$app" "${app_files[@]}")
        printf 'sha256=%s\n' "$checksum" >> "$GITHUB_OUTPUT"
        ;;
    stage-tools)
        mkdir "$tools"
        cp "$RUNNER_TEMP/spartan-verify/release/spartan-verify" \
            "$RUNNER_TEMP/crl-root/release/iamreal-crl-root" "$RUNNER_TEMP/iamreal-verify" "$tools/"
        checksum=$(digest "$tools" "${tool_files[@]}")
        printf 'sha256=%s\n' "$checksum" >> "$GITHUB_OUTPUT"
        ;;
    verify)
        check_digest "$APP_SHA256" "$app" "${app_files[@]}"
        check_digest "$TOOLS_SHA256" "$tools" "${tool_files[@]}"
        (cd "$app" && chmod 444 "${app_files[@]}")
        (cd "$tools" && chmod 555 "${tool_files[@]}")
        mkdir -p "${apk%/*}"
        install -m 444 "$app/app-fake.apk" "$apk"
        ;;
    *)
        echo "usage: $0 {stage-app|stage-tools|verify}" >&2
        exit 2
        ;;
esac
