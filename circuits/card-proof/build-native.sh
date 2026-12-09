#!/bin/sh
# Called inside an isolated extraction of zkID with the patched Cargo.lock.
set -eu
src=${1:?directory containing the extracted zkID workspace}
here=$(cd "$(dirname "$0")" && pwd)
crate="$src/wallet-unit-poc/ecdsa-spartan2"
mkdir -p "$crate/src/bin"
cp "$here/card-proof.rs" "$crate/src/bin/card-proof.rs"
# circom's WASM calculator supplies the witness. Build the zkID library
# without linking the three unrelated C++ witness calculators or their GMP.
echo 'fn main() { chkstk_stub::build(); }' > "$crate/build.rs"
(cd "$src" && cargo +1.99.1 build --locked --release --no-default-features -p ecdsa-spartan2 --bin card-proof)
