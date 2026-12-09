#!/bin/sh
# Build the desktop witness programs for device-core's Linux checks.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
circuits=$(cd "$here/../../../circuits" && pwd)
if [ "$#" -ne 1 ]; then
    echo "usage: $0 <new output directory>" >&2
    exit 2
fi
mkdir "$1"
build=$(cd "$1" && pwd)
python3 "$circuits/card-proof/toolchain.py" "$build/tools"
CIRCOM=$("$circuits/fetch-circom.sh")
ZKID="$build/tools/zkid"
INCLUDES="$build/tools/includes"
export CIRCOM ZKID INCLUDES
for bits in 2048 4096; do
    "$circuits/card-proof/compile.sh" "$bits" "$build/$bits" --c --no_asm
done
"$here/build.sh" "$build" "$build/native"
