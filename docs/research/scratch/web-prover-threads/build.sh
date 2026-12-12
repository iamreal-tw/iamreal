#!/bin/sh
set -eu
here=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
root=$(git -C "$here" rev-parse --show-toplevel)
out=$(mkdir -p "$1" && CDPATH= cd -- "$1" && pwd)
bindgen=${WASM_BINDGEN:-wasm-bindgen}
nightly=${RUST_THREADS_TOOLCHAIN:-nightly-2026-11-14}

build() {
    CARGO_TARGET_DIR="$out/$1" CARGO_PROFILE_RELEASE_PANIC=abort \
        cargo "+$2" build --offline --locked --release --manifest-path "$3/Cargo.toml" \
        --target "$4" -p iamreal-device-core --features browser-bench --example browser-proof
}

if [ "${BASELINE:-1}" = 1 ]; then
    stable=$(sed -n 's/^channel = "\([^"]*\)"$/\1/p' "$root/device-core/rust-toolchain.toml")
    build baseline "$stable" "$root/device-core" wasm32-wasip1
    cp "$out/baseline/wasm32-wasip1/release/examples/browser_proof.wasm" "$out/baseline.wasm"
fi

# Copy the checked-out sources, not build products or local card fixtures.
core="$out/core"
mkdir -p "$core" "$out/spec/vectors"
cp "$root/spec/vectors"/poseidon7-t[34].txt "$out/spec/vectors/"
cp "$root/device-core/Cargo.toml" "$root/device-core/Cargo.lock" "$core/"
python3 - "$core" "$root" "$here" <<'PY'
from pathlib import Path
import shutil
import subprocess
import sys

core, root, here = map(Path, sys.argv[1:])
device_core = root / "device-core"
tracked = subprocess.check_output(
    ["git", "ls-files", "-z", "--", "checks", "prover", "vendor/spartan2"], cwd=device_core,
).decode().split("\0")
for name in filter(None, tracked):
    dest = core / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(device_core / name, dest)
shutil.copyfile(here / "thread-pool.rs", core / "prover/examples/thread_pool.rs")

example = core / "prover/examples/browser-proof.rs"
source = example.read_text()
assert source.count('#[cfg(target_os = "wasi")]') == 2
source = source.replace('#[cfg(target_os = "wasi")]', '')
source = source.replace('all(target_os = "wasi", feature = "browser-bench")', 'feature = "browser-bench"')
for name in ("alloc", "prove"):
    declaration = f'extern "C" fn {name}('
    assert source.count(declaration) == 1
    visibility = f'unsafe {declaration}' if name == "prove" else declaration
    source = source.replace(visibility, f'pub(crate) {visibility}')
build = core / "prover/build.rs"
build.write_text(build.read_text().replace('CARGO_CFG_TARGET_OS").as_deref() == Ok("wasi")', 'CARGO_CFG_TARGET_ARCH").as_deref() == Ok("wasm32")'))
example.write_text(source + '\nmod thread_pool;\n')
# wasm-bindgen is already in the product lock for Spartan2/getrandom.
manifest = core / "prover/Cargo.toml"
source = manifest.read_text().split("[dev-dependencies]")[0].replace('[dependencies]\n', '[dependencies]\nwasm-bindgen = "=0.2.122"\n', 1)
manifest.write_text(source)
lock = core / "Cargo.lock"
source = lock.read_text()
before, crate = source.split('name = "iamreal-device-core"\n', 1)
package, after = crate.split('[[package]]', 1)
assert '"wasm-bindgen"' not in package
lock.write_text(before + 'name = "iamreal-device-core"\n' + package.replace(' "tempfile",\n', ' "wasm-bindgen",\n') + '[[package]]' + after)
PY

# Preserve the workspace lock's selected versions while removing unused dev-only packages.
# The first scratch resolution may prune unreachable entries.
cargo "+$nightly" metadata --offline --format-version=1 --filter-platform wasm32-unknown-unknown \
    --manifest-path "$core/Cargo.toml" >/dev/null

export RUSTFLAGS="-C target-feature=+atomics,+bulk-memory,+mutable-globals -C link-arg=--shared-memory -C link-arg=--import-memory -C link-arg=--max-memory=4294967296 --remap-path-prefix=$core=/source/device-core"
CARGO_TARGET_DIR="$out/threads" CARGO_PROFILE_RELEASE_PANIC=abort \
    cargo "+$nightly" rustc --offline --locked --release --manifest-path "$core/Cargo.toml" \
    --target wasm32-unknown-unknown -Zbuild-std=std,panic_abort \
    -p iamreal-device-core --features browser-bench --example browser-proof -- \
    -C link-arg=--export=__heap_base -C link-arg=--export=__wasm_init_tls \
    -C link-arg=--export=__tls_size -C link-arg=--export=__tls_align \
    -C link-arg=--export=__tls_base -C link-arg=--export=__stack_pointer
[ "$("$bindgen" --version)" = "wasm-bindgen 0.2.122" ]
"$bindgen" --target web --out-dir "$out" --out-name threaded \
    "$out/threads/wasm32-unknown-unknown/release/examples/browser_proof.wasm"
