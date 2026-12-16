"""Point a moved XCTest bundle at the checkout on its simulator's host."""

from pathlib import Path
import plistlib
import sys


runfile = Path(sys.argv[1])
checkout = Path(sys.argv[2]).resolve(strict=True)
assert (checkout / "spec/vectors").is_dir(), checkout
with runfile.open("rb") as source:
    run = plistlib.load(source)
if "TestConfigurations" in run:
    targets = [target for config in run["TestConfigurations"] for target in config["TestTargets"]]
else:
    targets = [target for target in run.values() if isinstance(target, dict) and "TestBundlePath" in target]
assert targets, runfile
for target in targets:
    target.setdefault("EnvironmentVariables", {})["IAMREAL_TEST_REPOSITORY"] = str(checkout)
with runfile.open("wb") as destination:
    plistlib.dump(run, destination)
