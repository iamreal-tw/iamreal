#!/bin/sh
# CIRCOM is the pinned compiler. ZKID is a checkout, and INCLUDES contains
# the circuit sources resolved by its wallet-unit-poc/circom/yarn.lock.
set -eu
: "${CIRCOM:?}" "${ZKID:?}" "${INCLUDES:?}"
bits=${1:?issuer RSA bits}
case "$bits" in 2048|4096) ;; *) exit 2 ;; esac
out=${2:?output directory}
shift 2
mkdir -p "$out"
out=$(cd "$out" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
commit=81b26d0c899ceb5e2435714c1b6804e2bc5e0c50
git -C "$ZKID" archive "$commit:wallet-unit-poc/circom/circuits" > "$stage/upstream.tar"
tar -xf "$stage/upstream.tar" -C "$stage"
cp "$here"/*.circom "$stage/"
python3 "$here/parameters.py" > "$stage/tree-parameters.circom"
cp -R "$INCLUDES/circomlib" "$INCLUDES/@zk-email" "$stage/"
cd "$stage"
"$CIRCOM" "card_proof_rs$bits.circom" --prime secq256r1 --O2 -l "$stage" --r1cs --wasm -o "$out" "$@"
