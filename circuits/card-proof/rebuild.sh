#!/bin/sh
# Use a new directory for a rebuild or verified cache inputs for --proofs-only.
# The caller must verify PK, VK and witness files before using --proofs-only.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?supply a new output directory}
case ${2-} in
    --proofs-only) ;;
    ''|--artifacts-only) mkdir "$out" ;;
    *) echo "usage: rebuild.sh <directory> [--artifacts-only | --proofs-only]" >&2; exit 2 ;;
esac
out=$(cd "$out" && pwd)
export ZKID="$out/tools/zkid" INCLUDES="$out/tools/includes"
if [ "${2-}" = --proofs-only ]; then
    python3 "$here/toolchain.py" "$out/tools" --zkid-only
else
    python3 "$here/toolchain.py" "$out/tools"
    (cd "$out/tools/circom" && cargo +1.99.1 build --release --locked -p circom)
    export CIRCOM="$out/tools/circom/target/release/circom"
fi
"$here/build-native.sh" "$ZKID"
driver="$ZKID/target/release/card-proof"
if [ "${2-}" != --proofs-only ]; then mkdir "$out/setup"; fi
for bits in 2048 4096; do
    issuer=g2
    if [ "$bits" = 4096 ]; then issuer=g3; fi
    build="$out/$bits"
    if [ "${2-}" != --proofs-only ]; then
        "$here/compile.sh" "$bits" "$build" --c --no_asm
        "$driver" setup "$bits" "$build" "$out/setup"
    fi
    if [ "${2-}" != --artifacts-only ]; then
        cp "$here/witness.cjs" "$build/"
        for path in leaf empty; do
            fixture="$build/$path"
            python3 "$here/fixture.py" "$issuer-$path" "$fixture"
            "$driver" prove "$bits" "$build" "$fixture"
            "$driver" verify "$bits" "$build" "$fixture"
        done
    fi
    python3 "$here/check-build.py" "$bits" "$build" ${2:+"$2"}
done
