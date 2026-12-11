#!/usr/bin/env bash
# Stage or verify the inputs the Android flow shares within one run.
# Run from the checkout. Each checksum covers the fixed filenames and bytes.
set -euo pipefail

app=$RUNNER_TEMP/android-fake-app
tools=$RUNNER_TEMP/android-test-tools
apk=android/app/build/outputs/apk/fake/app-fake.apk
app_files=(app-fake.apk 2048/verifying.key 4096/verifying.key)
tool_files=(spartan-verify iamreal-crl-root iamreal-verify)

check_directory() (
    [[ -d $1 && ! -L $1 ]] || exit 1
    cd "$1" || exit 1
    shift

    shopt -s dotglob nullglob
    entries=(*)
    [[ ${#entries[@]} -eq $# ]] || exit 1
    for entry; do
        if [[ $entry == */ ]]; then
            [[ -d $entry && ! -L ${entry%/} ]] || exit 1
        else
            [[ -f $entry && ! -L $entry ]] || exit 1
        fi
    done
)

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
    prepare-download)
        if [[ ! ${APP_ARTIFACT_ID-} =~ ^[0-9]+$ || ! ${TOOLS_ARTIFACT_ID-} =~ ^[0-9]+$ ]]; then
            echo '::error::Both Android producers must provide an artifact ID' >&2
            exit 1
        fi
        download=$(mktemp -d "$RUNNER_TEMP/android-flow-inputs.XXXXXXXX")
        mkdir "$download/${app##*/}" "$download/${tools##*/}"
        printf 'directory=%s\n' "$download" >> "$GITHUB_OUTPUT"
        ;;
    verify)
        downloaded_app=$DOWNLOAD_DIR/${app##*/}
        downloaded_tools=$DOWNLOAD_DIR/${tools##*/}
        if ! check_directory "$DOWNLOAD_DIR" "${app##*/}/" "${tools##*/}/" ||
           ! check_directory "$downloaded_app" app-fake.apk 2048/ 4096/ ||
           ! check_directory "$downloaded_app/2048" verifying.key ||
           ! check_directory "$downloaded_app/4096" verifying.key ||
           ! check_directory "$downloaded_tools" "${tool_files[@]}"; then
            echo '::error::Unexpected Android artifact layout' >&2
            exit 1
        fi
        check_digest "$APP_SHA256" "$downloaded_app" "${app_files[@]}"
        check_digest "$TOOLS_SHA256" "$downloaded_tools" "${tool_files[@]}"

        mkdir "$app" "$tools"
        for bits in 2048 4096; do
            mkdir "$app/$bits"
            install -m 444 "$downloaded_app/$bits/verifying.key" "$app/$bits/verifying.key"
        done
        (cd "$downloaded_tools" && install -m 555 "${tool_files[@]}" "$tools/")
        mkdir -p "${apk%/*}"
        install -m 444 "$downloaded_app/app-fake.apk" "$apk"
        ;;
    *)
        echo "usage: $0 {stage-app|stage-tools|prepare-download|verify}" >&2
        exit 2
        ;;
esac
