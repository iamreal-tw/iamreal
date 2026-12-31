#!/bin/sh
# Expose the verification keys of the circuit table by digest, as
# <directory>/vk/<SHA-256>.vk (spec/proof-verification.md).
#
# With no option: rebuild the checkout's sources, link their keys, then
# rebuild from its commit each row of the table those keys do not cover.
# --from-commits rebuilds every row from its row's commit, and builds nothing
# from the checkout. A row rebuilt from its commit needs that commit in the
# clone: a full clone, not a shallow one.
# --proofs-only and --link-keys-only build no key from the checkout: they
# link the keys artifact-cache.py installed. Its vk archive also holds the
# keys of the earlier rows, in vk/, so these two rebuild nothing from a
# commit unless such a key is missing.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
circuits="$here/../../circuits/card-proof"
out=${1:?supply an output directory}
case ${2-} in
    '') "$circuits/rebuild.sh" "$out" ;;
    --from-commits) mkdir "$out" ;;
    --proofs-only)
        "$circuits/rebuild.sh" "$out" --proofs-only
        # Only the rebuild can reject the cache. Linking errors must fail CI.
        trap 'if [ "$?" -eq 78 ]; then exit 1; fi' EXIT
        ;;
    --link-keys-only) ;;
    *) echo "usage: rebuild-keys.sh <directory> [--from-commits | --proofs-only | --link-keys-only]" >&2; exit 2 ;;
esac
out=$(cd "$out" && pwd)
mkdir -p "$out/vk"
if [ "${2-}" != --from-commits ]; then
    for bits in 2048 4096; do
        key="$out/$bits/verifying.key"
        sum=$(shasum -a 256 "$key")
        ln -s "../$bits/verifying.key" "$out/vk/${sum%% *}.vk"
    done
fi
# Checks every row's key in vk/ against its digest, and rebuilds the missing ones.
python3 "$circuits/table-keys.py" "$out"
