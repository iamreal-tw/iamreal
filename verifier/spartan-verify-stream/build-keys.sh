#!/bin/sh
# build-keys.sh <directory of <sha256>.vk> <output directory>
# Writes <sha256>.irvk, the compact key, for both card circuits, and
# checks each one: the published key compacts to it again, it writes the
# published bytes back, and the values pinned in src/pins.rs are theirs.
# The published keys are those verifier/spartan-verify/rebuild-keys.sh
# exposes under vk/. SPARTAN_VERIFY_STREAM names an already built binary.
set -eu
here=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
[ "$#" -eq 2 ] || { echo "usage: build-keys.sh <directory of <sha256>.vk> <output directory>" >&2; exit 2; }
keys=$1
mkdir -p "$2"
out=$(CDPATH= cd -- "$2" && pwd)
bin=${SPARTAN_VERIFY_STREAM:-}
if [ -z "$bin" ]; then
    rust=$(sed -n 's/^channel = "\([^"]*\)"$/\1/p' "$here/../../device-core/rust-toolchain.toml")
    [ -d "$here/spartan2-patched" ] || "$here/patched-spartan2.sh"
    cargo "+$rust" build --locked --release --manifest-path "$here/Cargo.toml"
    bin=${CARGO_TARGET_DIR:-"$here/target"}/release/spartan-verify-stream
fi
for circuit in \
    0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1 \
    fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35
do
    "$bin" compact "$keys/$circuit.vk" "$out/$circuit.irvk"
    "$bin" check "$keys/$circuit.vk" "$out/$circuit.irvk"
done
