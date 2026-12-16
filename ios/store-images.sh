#!/bin/sh
# Run after build-core.sh simulator. Never target an existing simulator.
set -eu
cd "$(dirname "$0")"
output=${IAMREAL_STORE_SCREENS:-"$PWD/build/store"}
mkdir -p "$output"
device=$(xcrun simctl create iamreal-store com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro-Max com.apple.CoreSimulator.SimRuntime.iOS-27-2)
trap 'xcrun simctl delete "$device"' EXIT
xcrun simctl bootstatus "$device" -b
xcrun simctl status_bar "$device" override --time 09:41 --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100
TEST_RUNNER_IAMREAL_STORE_SCREENS="$(cd "$output" && pwd)" xcodebuild test \
  -project IamrealApp.xcodeproj -scheme IamrealApp -derivedDataPath build \
  -destination "id=$device" -parallel-testing-enabled NO \
  -only-testing:IamrealAppTests/CardProofTests/testStoreScreens
