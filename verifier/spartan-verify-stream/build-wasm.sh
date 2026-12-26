#!/bin/sh
# build-wasm.sh [--test-entries] <output directory>
# Builds the wasm module with the Rust that device-core pins. The bytes do
# not depend on where the checkout, cargo's home or the target directory
# are. With --test-entries the module has the two entries for tests and
# another name, so it cannot be taken for the one to ship.
set -eu
here=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
root=$(CDPATH= cd -- "$here/../.." && pwd)
features= name=spartan_verify_stream.wasm
if [ "${1-}" = --test-entries ]; then
    features="--features test-entries" name=spartan_verify_stream_test_entries.wasm
    shift
fi
[ "$#" -eq 1 ] || { echo "usage: build-wasm.sh [--test-entries] <output directory>" >&2; exit 2; }
mkdir -p "$1"
out=$(CDPATH= cd -- "$1" && pwd)
rust=$(sed -n 's/^channel = "\([^"]*\)"$/\1/p' "$root/device-core/rust-toolchain.toml")
[ -d "$here/spartan2-patched" ] || "$here/patched-spartan2.sh"
cargo_home=${CARGO_HOME:-$HOME/.cargo}
target=${CARGO_TARGET_DIR:-"$here/target"}/wasm${features:+-test-entries}
# shellcheck disable=SC2086
CARGO_TARGET_DIR="$target" \
CARGO_PROFILE_RELEASE_PANIC=abort CARGO_PROFILE_RELEASE_LTO=fat CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 \
RUSTFLAGS="--remap-path-prefix=$root=/iamreal --remap-path-prefix=$cargo_home=/cargo" \
    cargo "+$rust" build --locked --release --lib --target wasm32-wasip1 \
    --manifest-path "$here/Cargo.toml" $features
cp "$target/wasm32-wasip1/release/spartan_verify_stream.wasm" "$out/$name"
