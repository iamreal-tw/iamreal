#!/bin/sh
# Rebuilds the two frozen Noir card proof circuits from the source here,
# with the frozen nargo and bb, and compares them with what they were when
# they were frozen:
#
#   1. nargo (fetch-nargo.sh) compiles card_proof_rs2048 and card_proof_rs4096
#   2. only noir_version, abi and bytecode are kept, as web/circuits/ has them
#   3. each is compared with web/circuits/<circuit>.json
#   4. bb (find-bb.sh) writes its verification key with -t noir-recursive
#   5. each key is compared with verifier/vk/<circuit>.vk
#   6. the SHA-256 of each rebuilt file is compared with frozen.sha256
#
# Every file is compared, and each one that differs is named with the
# SHA-256 of the committed file (expected) and of the rebuilt one (actual);
# then the command exits 1. Steps 3 and 5 compare the files the product
# still publishes, and are skipped once it no longer does; step 6, the
# hashes recorded at the freeze. Needs `pnpm install` first.
# nargo fetches the Noir libraries into ~/nargo, and bb its common
# reference string into .crs/.
#
#   ./rebuild.sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
nargo=$("$here/fetch-nargo.sh")
bb=$("$here/find-bb.sh")

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failed=0

# compare <committed file, from the repository's root> <rebuilt file>
# Skipped once the product no longer publishes the file; frozen() still runs.
compare() {
  if [ ! -e "$root/$1" ]; then
    echo "not published: $1"
    return
  fi
  expected=$("$here/../sha256.sh" "$root/$1")
  actual=$("$here/../sha256.sh" "$2")
  if cmp -s "$root/$1" "$2"; then
    echo "same: $1 (sha256 $actual)"
  else
    echo "DIFFERENT: $1: expected sha256 $expected (committed), actual sha256 $actual (rebuilt)" >&2
    failed=1
  fi
}

# frozen <name in frozen.sha256> <rebuilt file>
frozen() {
  expected=$(awk -v name="$1" '$2 == name { print $1 }' "$here/frozen.sha256")
  actual=$("$here/../sha256.sh" "$2")
  if [ -n "$expected" ] && [ "$expected" = "$actual" ]; then
    echo "frozen: $1 (sha256 $actual)"
  else
    echo "DIFFERENT: $1: expected sha256 ${expected:-(none)} (frozen.sha256), actual sha256 $actual (rebuilt)" >&2
    failed=1
  fi
}

"$nargo" --version
"$bb" --version
mkdir -p "$here/.crs"
for circuit in card_proof_rs2048 card_proof_rs4096; do
  (cd "$here" && "$nargo" compile --force --package "$circuit")
  # Kept here rather than taken from web/, so the rebuild does not depend on
  # the product: only noir_version, abi and bytecode.
  node -e '
    const fs = require("node:fs");
    const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    for (const k of ["noir_version", "abi", "bytecode"]) if (!(k in c)) throw new Error("no " + k);
    fs.writeFileSync(process.argv[2], JSON.stringify({ noir_version: c.noir_version, abi: c.abi, bytecode: c.bytecode }));
  ' "$here/target/$circuit.json" "$work/$circuit.json"
  compare "web/circuits/$circuit.json" "$work/$circuit.json"
  frozen "$circuit.json" "$work/$circuit.json"
  "$bb" write_vk -b "$work/$circuit.json" -o "$work/vk-$circuit" -c "$here/.crs" -t noir-recursive >"$work/bb.log" 2>&1 \
    || { cat "$work/bb.log" >&2; echo "rebuild: bb write_vk failed for $circuit" >&2; exit 1; }
  compare "verifier/vk/$circuit.vk" "$work/vk-$circuit/vk"
  frozen "$circuit.vk" "$work/vk-$circuit/vk"
done

if [ "$failed" != 0 ]; then
  echo "rebuild: the rebuilt files differ from the committed ones" >&2
  exit 1
fi
echo "rebuild: the two circuits and the two verification keys are the committed and the frozen ones"
