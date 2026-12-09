#!/bin/sh
# Rebuild the card circuits, then expose the verified keys by digest.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?supply a new output directory}
"$here/../../circuits/card-proof/rebuild.sh" "$out"
out=$(cd "$out" && pwd)
mkdir "$out/vk"
for bits in 2048 4096; do
    key="$out/$bits/verifying.key"
    sum=$(shasum -a 256 "$key")
    ln -s "../$bits/verifying.key" "$out/vk/${sum%% *}.vk"
done
