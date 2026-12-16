#!/usr/bin/env bash
set -euo pipefail

scratch=$(cd -- "$(dirname -- "$0")" && pwd)
repo=$(git -C "$scratch" rev-parse --show-toplevel)
base=fb571aa758c5f045b5da721eff4f69fed89ded1b
pin=0578977f51cf0989dc90ec4fec5a951e5cec7fe8
spartan=${1:?usage: build.sh SPARTAN_GIT_CHECKOUT NATIVE_WITNESS_DIR NEW_BUILD_DIR VARIANT}
native=$(cd -- "${2:?}" && pwd)
mkdir -- "${3:?}"
build=$(cd -- "$3" && pwd)
variant=${4:?}

mkdir "$build/spartan2"
git -C "$spartan" archive "$pin" | tar xf - -C "$build/spartan2"
git -C "$repo" archive "$base" device-core spec/vectors circuits/card-proof/fixture.py |
    tar xf - -C "$build"
python3 "$scratch/instrument.py" "$build" "$variant"

# Resolve all transitive versions from the production lock. Cargo needs a
# path-source entry for the only dependency compiled from its copied source.
python3 - "$build/device-core/Cargo.lock" "$pin" <<'PY'
from pathlib import Path
import sys

lock = Path(sys.argv[1])
pin = sys.argv[2]
source = f'source = "git+https://github.com/0xVikasRushi/Spartan2.git?rev={pin}#{pin}"\n'
text = lock.read_text()
assert text.count(source) == 1
lock.write_text(text.replace(source, ""))
PY

cc -O2 -Werror -Wall -Wextra -c "$scratch/macos.c" -o "$build/macos.o"
ar -crs "$build/libproof_memory_macos.a" "$build/macos.o"
export CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-"$build/target"}
export IAMREAL_NATIVE_WITNESS_DIR="$native"
export RUSTFLAGS="-Lnative=$build"
cd "$build/device-core"
cargo build --offline --locked --release --example memory-probe \
    --config "patch.\"https://github.com/0xVikasRushi/Spartan2.git\".spartan2.path=\"$build/spartan2\""
cp "$CARGO_TARGET_DIR/release/examples/memory-probe" "$build/memory-probe"
printf '%s\n' "$variant" > "$build/memory-probe.variant"
