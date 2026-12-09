#!/bin/sh
# Use a new directory for each independent rebuild.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?supply a new output directory}
case ${2-} in
    ''|--artifacts-only) ;;
    *) echo "usage: rebuild.sh <new output directory> [--artifacts-only]" >&2; exit 2 ;;
esac
mkdir "$out"
out=$(cd "$out" && pwd)
python3 "$here/toolchain.py" "$out/tools"
export ZKID="$out/tools/zkid" INCLUDES="$out/tools/includes"
(cd "$out/tools/circom" && cargo +1.99.1 build --release --locked -p circom)
export CIRCOM="$out/tools/circom/target/release/circom"
"$here/build-native.sh" "$ZKID"
driver="$ZKID/target/release/card-proof"
mkdir "$out/setup"
for bits in 2048 4096; do
    issuer=g2
    if [ "$bits" = 4096 ]; then issuer=g3; fi
    build="$out/$bits"
    "$here/compile.sh" "$bits" "$build" --c --no_asm
    "$driver" setup "$bits" "$build" "$out/setup"
    if [ "${2-}" = --artifacts-only ]; then
        python3 "$here/check-build.py" "$bits" "$build" --artifacts-only
    else
        cp "$here/witness.cjs" "$build/"
        for path in leaf empty; do
            fixture="$build/$path"
            python3 "$here/fixture.py" "$issuer-$path" "$fixture"
            "$driver" prove "$bits" "$build" "$fixture"
            "$driver" verify "$bits" "$build" "$fixture"
        done
        python3 "$here/check-build.py" "$bits" "$build"
    fi
done
