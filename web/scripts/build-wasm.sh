#!/bin/sh
# Reuse a checked circom rebuild by passing its output directory. Without
# it, compile just the browser witness calculators with the pinned tools.
set -eu
web=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
root=$(dirname "$web")
circuits="$root/circuits/card-proof"
rust=$(sed -n 's/^channel = "\([^"]*\)"$/\1/p' "$root/device-core/rust-toolchain.toml")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
rustup run "$rust" rustc --version >/dev/null 2>&1 || rustup toolchain install "$rust" --profile minimal

builds=${1:-${IAMREAL_CIRCOM_ARTIFACTS:-}}
if [ -z "$builds" ]; then
    builds="$work/circuits"
    python3 "$circuits/toolchain.py" "$work/tools"
    export ZKID="$work/tools/zkid" INCLUDES="$work/tools/includes"
    (cd "$work/tools/circom" && cargo "+$rust" build --release --locked -p circom)
    export CIRCOM="$work/tools/circom/target/release/circom"
    for bits in 2048 4096; do
        "$circuits/compile.sh" "$bits" "$builds/$bits"
    done
fi

for bits in 2048 4096; do
    name="card_proof_rs$bits"
    source="$builds/$bits/${name}_js"
    (cd "$source" && awk -v name="$name.wasm" '$2 == name { print }' "$circuits/artifacts.sha256" | shasum -a 256 -c -)
    cp "$source/$name.wasm" "$work/"
done

calculator="witness_calculator.js"
# This file is identical for both pinned circom builds.
calculator_sha256=cc2d37b2cff2a589dd86f8636f1a1dc9fe4a854550b021aa0cea2e235d14e942
(cd "$builds/2048/card_proof_rs2048_js" && printf '%s  %s\n' "$calculator_sha256" "$calculator" | shasum -a 256 -c -)
cmp "$builds/2048/card_proof_rs2048_js/$calculator" "$builds/4096/card_proof_rs4096_js/$calculator"
# The generated CommonJS calculator assigns a scratch variable without
# declaring it. Declare it locally for strict ES modules.
sed -e '1s/^module.exports = /export default /' -e 's/a = flatArray(input);/const a = flatArray(input);/' "$builds/2048/card_proof_rs2048_js/$calculator" > "$work/witness-calculator.js"

rustup target add --toolchain "$rust" wasm32-wasip1
target=${CARGO_TARGET_DIR:-"$root/device-core/target"}
CARGO_TARGET_DIR="$target" CARGO_PROFILE_RELEASE_PANIC=abort cargo "+$rust" build --locked --release \
    --manifest-path "$root/device-core/Cargo.toml" --target wasm32-wasip1 \
    -p iamreal-device-core --features browser --example browser-proof
mkdir -p "$web/spartan"
cp "$target/wasm32-wasip1/release/examples/browser_proof.wasm" "$work/"
cp "$work/browser_proof.wasm" "$work/card_proof_rs2048.wasm" "$work/card_proof_rs4096.wasm" "$work/witness-calculator.js" "$web/spartan/"
