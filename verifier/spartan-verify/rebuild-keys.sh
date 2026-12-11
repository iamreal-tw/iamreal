#!/bin/sh
# Expose rebuilt or previously verified keys by digest.
# Both optional modes take inputs already verified by artifact-cache.py.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?supply an output directory}
case ${2-} in
    '') "$here/../../circuits/card-proof/rebuild.sh" "$out" ;;
    --proofs-only) "$here/../../circuits/card-proof/rebuild.sh" "$out" --proofs-only ;;
    --link-keys-only) ;;
    *) echo "usage: rebuild-keys.sh <directory> [--proofs-only | --link-keys-only]" >&2; exit 2 ;;
esac
out=$(cd "$out" && pwd)
mkdir "$out/vk"
for bits in 2048 4096; do
    key="$out/$bits/verifying.key"
    sum=$(shasum -a 256 "$key")
    ln -s "../$bits/verifying.key" "$out/vk/${sum%% *}.vk"
done
