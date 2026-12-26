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
circuits=$("$bin" circuits)
[ -n "$circuits" ] || { echo "build-keys.sh: $bin lists no circuit" >&2; exit 1; }
for circuit in $circuits; do
    "$bin" compact "$keys/$circuit.vk" "$out/$circuit.irvk"
    "$bin" check "$keys/$circuit.vk" "$out/$circuit.irvk"
done
