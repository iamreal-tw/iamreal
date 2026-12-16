#!/usr/bin/env python3
"""Run after build-core.sh simulator. Never target an existing simulator."""

import os
from pathlib import Path
import subprocess
import tempfile
import time

ios = Path(__file__).resolve().parent
output = Path(os.environ.get("IAMREAL_STORE_SCREENS", ios / "build/store")).resolve()
output.mkdir(parents=True, exist_ok=True)
names = ["phone-1-read", "phone-3-accounts", "phone-2-pin", "phone-4-home"]
simctl = ["xcrun", "simctl"]
device = subprocess.check_output([
    *simctl, "create", "iamreal-store", "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro-Max",
    "com.apple.CoreSimulator.SimRuntime.iOS-27-2",
], text=True).strip()
try:
    subprocess.run([*simctl, "bootstatus", device, "-b"], check=True)
    subprocess.run([*simctl, "status_bar", device, "override", "--time", "09:41", "--wifiBars", "3",
                    "--cellularMode", "active", "--cellularBars", "4", "--batteryState", "charged",
                    "--batteryLevel", "100"], check=True)
    with tempfile.TemporaryDirectory(dir=output) as directory:
        shots = Path(directory)
        # The hosted test can show the app's views. Only simctl can capture the status bar too.
        with subprocess.Popen([
            "xcodebuild", "test", "-project", "IamrealApp.xcodeproj", "-scheme", "IamrealApp",
            "-derivedDataPath", "build", "-destination", f"id={device}", "-parallel-testing-enabled", "NO",
            "-only-testing:IamrealAppTests/CardProofTests/testStoreScreens",
        ], cwd=ios, env={**os.environ, "TEST_RUNNER_IAMREAL_STORE_SCREENS": directory}) as test:
            for name in names:
                while not (shots / f"{name}.ready").exists():
                    if test.poll() is not None:
                        raise SystemExit(f"Test ended before {name}")
                    time.sleep(0.1)
                subprocess.run([*simctl, "io", device, "screenshot", str(shots / "screen.png")], check=True)
                # A complete RGB file signals the test to advance to the next screen.
                subprocess.run(["magick", str(shots / "screen.png"), "-alpha", "off",
                                f"PNG24:{shots / 'rgb.png'}"], check=True)
                (shots / "rgb.png").rename(shots / f"{name}.png")
            if test.wait():
                raise SystemExit("Store screenshot test failed")
        for name in names:
            (shots / f"{name}.png").replace(output / f"{name}.png")
finally:
    subprocess.run([*simctl, "delete", device], check=True)
