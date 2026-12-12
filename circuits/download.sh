#!/bin/sh
# Fetch a pinned input over HTTPS. The caller verifies the downloaded bytes.
set -eu

output=$1
url=$2
mirror=${3:-$url}

for attempt in 1 2 3; do
    if http=$(curl --disable --fail --silent --show-error --location --proto '=https' \
        --tlsv1.2 --connect-timeout 30 --speed-limit 1024 --speed-time 60 \
        --max-time "${DOWNLOAD_MAX_TIME:-0}" --write-out '%{http_code}' --output "$output" "$url"); then
        exit 0
    else
        status=$?
    fi
    # curl reports connection and transfer errors by exit code, and HTTP errors as exit 22.
    case "$status:$http" in
        5:*|6:*|7:*|16:*|18:*|28:*|52:*|55:*|56:*|92:*|22:408|22:429|22:500|22:502|22:503|22:504) ;;
        *) exit "$status" ;;
    esac
    [ "$attempt" -lt 3 ] || exit "$status"
    delay=$((attempt * 5))
    echo "download: network failure for $url (attempt $attempt of 3), retrying in ${delay}s" >&2
    sleep "$delay"
    if [ "$attempt" -eq 2 ]; then
        url=$mirror
    fi
done
