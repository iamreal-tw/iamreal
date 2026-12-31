#!/bin/sh
# Builds the iOS static libraries and packages the public proving artifacts.
# Run from a shell so cargo's host tools don't inherit Xcode's iOS SDKROOT.
set -eu

case ${1-} in
  simulator) sdk=iphonesimulator target=aarch64-apple-ios-sim ;;
  device) sdk=iphoneos target=aarch64-apple-ios ;;
  *) echo "usage: build-core.sh simulator|device" >&2; exit 1 ;;
esac

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/.." && pwd)
core="$repo/device-core"
circuit="$repo/circuits/card-proof"
build="$here/build/core"
mkdir -p "$build"

deployment_target=$(sed -n 's/^IPHONEOS_DEPLOYMENT_TARGET = //p' "$here/Config/Shared.xcconfig")
[ -n "$deployment_target" ] || { echo "build-core: missing IPHONEOS_DEPLOYMENT_TARGET" >&2; exit 1; }
# Apple clang also reads this environment variable for host compilations.
unset IPHONEOS_DEPLOYMENT_TARGET

# Share the checked circuit artifacts between the simulator and device builds.
# A caller can also supply an independent rebuild in the same layout.
scratch=$(mktemp -d "$build/staging.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
artifacts=${IAMREAL_CARD_PROOF_BUILD:-"$build/circuit"}

# Whether the files that go into the app have the listed SHA-256.
check_artifacts() {
  for bits in 2048 4096; do
    name=card_proof_rs$bits
    for entry in "$name.proving.key:$bits/proving.key" "$name.dat:$bits/${name}_cpp/$name.dat"; do
      file=${entry%%:*}
      want=$(awk -v file="$file" '$2 == file { print $1 }' "$circuit/artifacts.sha256")
      actual=$("$repo/circuits/sha256.sh" "$artifacts/${entry#*:}") || return 1
      [ -n "$want" ] && [ "$actual" = "$want" ] || { echo "build-core: unexpected SHA-256 for $file" >&2; return 1; }
    done
  done
}

# Our own copy is rebuilt when it is missing or from another version of the
# circuit. A caller's directory is never replaced.
if ! check_artifacts; then
  [ -z "${IAMREAL_CARD_PROOF_BUILD:-}" ] || exit 1
  echo "build-core: rebuilding the circuit artifacts from source" >&2
  "$circuit/rebuild.sh" "$scratch/circuit" --artifacts-only
  rm -rf "$artifacts"
  mv "$scratch/circuit" "$artifacts"
  check_artifacts || exit 1
fi
artifacts=$(cd "$artifacts" && pwd)

mkdir "$scratch/resources"
for bits in 2048 4096; do
  name=card_proof_rs$bits
  gzip -n -c "$artifacts/$bits/proving.key" > "$scratch/resources/$name.proving.key.gz"
  cp "$artifacts/$bits/${name}_cpp/$name.dat" "$scratch/resources/$name.dat"
done
mkdir -p "$build/resources"
mv "$scratch/resources/"* "$build/resources/"

# Build the witness calculator and pinned GMP for the exact iOS SDK and
# deployment target. Build scripts running on the Mac still use the host SDK.
export IAMREAL_IOS_SDK="$sdk"
export IAMREAL_IOS_CLANG_TARGET="arm64-apple-ios$deployment_target"
if [ "$sdk" = iphonesimulator ]; then
  IAMREAL_IOS_CLANG_TARGET="$IAMREAL_IOS_CLANG_TARGET-simulator"
fi
cat > "$scratch/clang" <<'COMPILER'
#!/bin/sh
exec xcrun --sdk "$IAMREAL_IOS_SDK" "${0##*/}" -target "$IAMREAL_IOS_CLANG_TARGET" "$@"
COMPILER
chmod +x "$scratch/clang"
ln -s clang "$scratch/clang++"

native="$build/native/$target"
mkdir -p "$build/native"
CC="$scratch/clang" CXX="$scratch/clang++" AR="$(xcrun --sdk "$sdk" --find ar)" \
  CC_FOR_BUILD="xcrun --sdk macosx clang -target arm64-apple-macos" \
  "$core/prover/native/build.sh" "$artifacts" "$scratch/native" \
  --build=aarch64-apple-darwin --host=aarch64-apple-ios --disable-assembly
rm -rf "$native"
mv "$scratch/native" "$native"
export IAMREAL_NATIVE_WITNESS_DIR="$native"
export IPHONEOS_DEPLOYMENT_TARGET="$deployment_target"

cd "$core"
cargo build --locked --release --package iamreal-device-core --lib --target "$target"
if [ "$1" = simulator ]; then
  cargo build --locked --release --package iamreal-device-core --lib --target "$target" \
    --features test-issuers --target-dir "$core/target/test-issuers"
fi
