#!/bin/sh
# Run in the prepared throwaway repository. No circuit or key assets needed.
set -eu
export CARGO_NET_OFFLINE=true CARGO_PROFILE_RELEASE_PANIC=abort
mkdir -p wasm-variants
profile() {
    name=$1
    shift
    env "$@" cargo +1.99.1 build --offline --locked --release \
        --manifest-path device-core/Cargo.toml --target wasm32-wasip1 \
        -p iamreal-device-checks --example tree-reactor
    cp device-core/target/wasm32-wasip1/release/examples/tree_reactor.wasm "wasm-variants/$name.wasm"
}

cp tree-reactor-variant.rs device-core/checks/examples/tree-reactor.rs
profile experiment
cp tree-base.rs device-core/checks/src/tree.rs
cp poseidon7-base.rs device-core/checks/src/poseidon7.rs
cp tree-reactor-base.rs device-core/checks/examples/tree-reactor.rs
profile release
profile simd CARGO_TARGET_WASM32_WASIP1_RUSTFLAGS=-Ctarget-feature=+simd128
profile opt2 CARGO_PROFILE_RELEASE_OPT_LEVEL=2
profile opts CARGO_PROFILE_RELEASE_OPT_LEVEL=s
profile thin CARGO_PROFILE_RELEASE_LTO=thin
profile nolto CARGO_PROFILE_RELEASE_LTO=off
