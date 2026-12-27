#!/bin/sh
# build-wasm.sh <output directory>
# Builds crl_tree_step.wasm (examples/crl-tree-step.rs), which the backend
# runs in a Worker, with the Rust that rust-toolchain.toml pins. The bytes
# do not depend on where the checkout, cargo's home or the target directory
# are.
set -eu
[ "$#" -eq 1 ] || { echo "usage: build-wasm.sh <output directory>" >&2; exit 2; }
root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
mkdir -p "$1"
out=$(CDPATH= cd -- "$1" && pwd)
rust=$(sed -n 's/^channel = "\([^"]*\)"$/\1/p' "$root/device-core/rust-toolchain.toml")
cargo_home=${CARGO_HOME:-$HOME/.cargo}
target=${CARGO_TARGET_DIR:-"$root/device-core/target"}/crl-tree-wasm
CARGO_TARGET_DIR="$target" CARGO_PROFILE_RELEASE_PANIC=abort \
RUSTFLAGS="--remap-path-prefix=$root=/iamreal --remap-path-prefix=$cargo_home=/cargo" \
    cargo "+$rust" build --locked --release --target wasm32-wasip1 \
    --manifest-path "$root/device-core/Cargo.toml" -p iamreal-device-checks --example crl-tree-step
cp "$target/wasm32-wasip1/release/examples/crl-tree-step.wasm" "$out/crl_tree_step.wasm"
