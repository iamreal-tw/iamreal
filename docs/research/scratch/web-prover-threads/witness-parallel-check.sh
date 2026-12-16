#!/bin/sh
# Compare the pinned circom compiler's WASM and C++ code generators.
set -eu
: "${CIRCOM:?set CIRCOM to the pinned compiler (circuits/card-proof/toolchain.py)}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/plain" "$work/parallel"
cat > "$work/plain/check.circom" <<'CIRCUIT'
pragma circom 2.2.3;
template Square() {
    signal input x;
    signal output y <== x * x;
}
template Check() {
    signal input a;
    signal input b;
    component first = Square();
    component second = Square();
    first.x <== a;
    second.x <== b;
    signal output sum <== first.y + second.y;
}
component main = Check();
CIRCUIT
sed 's/= Square();/= parallel Square();/' "$work/plain/check.circom" > "$work/parallel/check.circom"
for mode in plain parallel; do
    (
        cd "$work/$mode"
        "$CIRCOM" check.circom --prime secq256r1 --O2 --r1cs --wasm --wat --c --no_asm -o .
    )
done
cmp "$work/plain/check.r1cs" "$work/parallel/check.r1cs"
cmp "$work/plain/check_js/check.wasm" "$work/parallel/check_js/check.wasm"
shasum -a 256 "$work/plain/check.r1cs" "$work/plain/check_js/check.wasm"
rg -n 'std::thread\(Square_' "$work/parallel/check_cpp/check.cpp"
