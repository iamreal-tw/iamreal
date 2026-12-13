#!/bin/bash
# Build the verifier-only variant of the release image with the two rebuilt keys.
set -euo pipefail

if [ "$#" -ne 3 ]; then
    echo "usage: build.sh REBUILT_CARD_PROOF_DIR linux/ARCH IMAGE" >&2
    exit 2
fi

keys=$(cd "$1" && pwd)
platform=$2
image=$3
repo=$(git rev-parse --show-toplevel)
context=$(mktemp -d)
trap 'rm -rf "$context"' EXIT

verifier=verifier/spartan-verify
dest="$context/worker/generated/container-vk"
mkdir -p "$context/$verifier" "$dest"
cp "$repo/$verifier/Cargo.toml" "$repo/$verifier/Cargo.lock" "$context/$verifier/"
cp -R "$repo/$verifier/src" "$context/$verifier/"
cp "$repo/worker/container-verify.py" "$context/worker/"
cp -R "$repo/spec/vectors/spartan-verify" "$context/vectors"

g2=0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1
g3=fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35
for key in "2048:$g2" "4096:$g3"; do
    bits=${key%:*}
    digest=${key#*:}
    src="$keys/$bits/verifying.key"
    name="$dest/$digest.vk"
    ln "$src" "$name" 2>/dev/null || cp "$src" "$name"
    printf '%s  %s\n' "$digest" "$name" | shasum -a 256 -c -
done

awk '
    /^WORKDIR \/src\/device-core$/ { tree = 1 }
    /^FROM python:/ { tree = 0 }
    !tree && !/iamreal-crl-root/
' "$repo/worker/container.Dockerfile" > "$context/Dockerfile"
cat >> "$context/Dockerfile" <<'DOCKER'
COPY vectors/valid.proof vectors/public-inputs.bin vectors/g3-valid.proof vectors/g3-public-inputs.bin /measure/vectors/
DOCKER

DOCKER_BUILDKIT=1 docker build --platform "$platform" --tag "$image" "$context"
docker image inspect "$image" --format '{{.Id}} {{.Architecture}} {{.Size}}'
