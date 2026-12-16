#!/bin/sh
# Builds only the isolated fake-card app. The device IPA is a resigning candidate.
set -eu

here=$(CDPATH="" cd -- "$(dirname -- "$0")" && pwd -P)
ios=$(dirname "$here")
repo=$(dirname "$ios")
core="$repo/device-core"
deployment=$(sed -n 's/^IPHONEOS_DEPLOYMENT_TARGET = //p' "$ios/Config/Shared.xcconfig")
[ -n "$deployment" ]

case ${1-} in
    device)
        sdk=iphoneos
        target=aarch64-apple-ios
        clang_target="arm64-apple-ios$deployment"
        platform=iPhoneOS
        ;;
    simulator)
        sdk=iphonesimulator
        target=aarch64-apple-ios-sim
        clang_target="arm64-apple-ios$deployment-simulator"
        platform=iPhoneSimulator
        ;;
    *) echo "usage: $0 device|simulator" >&2; exit 2 ;;
esac

native="$ios/build/core/native/$target"
resources="$ios/build/core/resources"
if [ ! -f "$native/libiamreal_key_mapping.a" ] || [ ! -d "$resources" ]; then
    echo "Run ios/build-core.sh $1 to prepare the pinned native artifacts." >&2
    exit 1
fi
out="$here/build/$sdk"
mkdir -p "$out"
stage=$(mktemp -d "$out/staging.XXXXXX")
trap 'rm -rf "$stage"' EXIT

# Rust panic locations and Swift source locations can contain the checkout or account path.
export CARGO_ENCODED_RUSTFLAGS
CARGO_ENCODED_RUSTFLAGS=$(printf '%s\037%s\037%s' \
    "--remap-path-prefix=$HOME=/build/home" \
    "--remap-path-prefix=${CARGO_HOME:-"$HOME/.cargo"}=/build/cargo" \
    "--remap-path-prefix=$repo=/source")
export CARGO_TARGET_DIR="$out/rust"
export IAMREAL_NATIVE_WITNESS_DIR="$native"
export IPHONEOS_DEPLOYMENT_TARGET="$deployment"
(cd "$core" && cargo build --locked --release --package iamreal-device-core --lib --target "$target" --features test-issuers --jobs 4)

app="$stage/Payload/ProofMeasurement.app"
mkdir -p "$app"
sdk_path=$(xcrun --sdk "$sdk" --show-sdk-path)
xcrun --sdk "$sdk" clang -target "$clang_target" -O2 -Wall -Wextra -Werror \
    -ffile-prefix-map="$repo=/source" -I "$core/include" -I "$core/prover/native" \
    -c "$here/Footprint.c" -o "$stage/Footprint.o"
xcrun --sdk "$sdk" swiftc -sdk "$sdk_path" -target "$clang_target" -O \
    -module-name ProofMeasurement -module-cache-path "$out/module-cache" \
    -file-prefix-map "$repo=/source" -debug-prefix-map "$repo=/source" \
    -import-objc-header "$here/Bridge.h" -I "$core/include" -I "$core/prover/native" \
    "$here/Measurement.swift" "$here/ProofMeasurement.swift" "$here/MeasurementApp.swift" \
    "$ios/App/DeviceCore.swift" "$ios/App/BundledFile.swift" "$ios/App/TeachingAnimation.swift" \
    "$stage/Footprint.o" "$CARGO_TARGET_DIR/$target/release/libiamreal_device_core.a" \
    "$native/libiamreal_key_mapping.a" -lz -lc++ -o "$app/ProofMeasurement"

cp "$here/Info.plist" "$app/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleSupportedPlatforms:0 $platform" \
    -c "Add :MinimumOSVersion string $deployment" "$app/Info.plist"
for bits in 2048 4096; do
    name="card_proof_rs$bits"
    cp "$resources/$name.dat" "$resources/$name.proving.key.gz" "$app/"
done
node "$here/make-fixtures.mjs" "$app"

if [ "$sdk" = iphoneos ]; then
    # Any signature needed for a local device belongs on a separate copy.
    xcrun strip -S -x "$app/ProofMeasurement"
    if codesign -d "$app" 2>/dev/null; then
        codesign --remove-signature "$app"
    fi
    if xcrun otool -l "$app/ProofMeasurement" | grep -q LC_CODE_SIGNATURE; then
        echo "The upload candidate still contains a Mach-O code signature." >&2
        exit 1
    fi
    (cd "$stage" && zip -X -q -r ProofMeasurement.ipa Payload)
    mv "$stage/ProofMeasurement.ipa" "$out/ProofMeasurement.ipa"
    echo "$out/ProofMeasurement.ipa"
fi
rm -rf "$out/ProofMeasurement.app"
mv "$app" "$out/ProofMeasurement.app"
echo "$out/ProofMeasurement.app"
