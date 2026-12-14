"""Identify and check the isolated Gradle task output cache used by Android CI."""

import hashlib
import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path

ENTRY = re.compile("[0-9a-f]{32}")


def key():
    # Include modes, names and Git blob hashes. Restored Cargo targets and
    # other untracked files must not distinguish the APK and JVM readers.
    tracked = subprocess.check_output([
        "git", "ls-files", "--stage", "-z", "--",
        "android/app", "android/gradle", "android/gradlew", "android/gradle.properties",
        "android/build.gradle.kts", "android/settings.gradle.kts", "android/ci-cache.init.gradle",
        "android/gradle-cache.py", "android/jni", "android/build-native.sh", "android/native-cache.py",
        "android/install-ci-host-deps.sh", "device-core", "circuits/card-proof", "circuits/sha256.sh",
        "spec/vectors/poseidon7-t3.txt", "spec/vectors/poseidon7-t4.txt",
        "design/fonts", "design/motion", "design/copy/app.json", "design/copy/card-proof.json",
        "design/screens/proof-og-image.png", ".github/workflows/cache.yml",
        ".github/workflows/checks.yml", ".github/workflows/android-flow.yml", ".github/workflows/gradle-retry.sh",
    ])
    sdk = Path(os.environ["ANDROID_HOME"])
    inputs = [
        tracked,
        (Path(os.environ["JAVA_HOME_17_X64"]) / "release").read_bytes(),
        (sdk / "platforms/android-36/source.properties").read_bytes(),
        (sdk / "build-tools/36.0.0/source.properties").read_bytes(),
        (sdk / "ndk/29.0.14206865/source.properties").read_bytes(),
    ]
    digest = hashlib.sha256(b"\0".join(inputs)).hexdigest()
    return f"android-gradle-build-v1-{os.environ['RUNNER_OS']}-{os.environ['RUNNER_ARCH']}-{digest}"


def regular_file_info(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
        raise ValueError(f"not a regular file: {path}")
    return info


def manifest(directory, expected_key):
    hashes = {}
    for entry in directory.iterdir():
        if entry.name == "manifest.json":
            continue
        if not ENTRY.fullmatch(entry.name) or not regular_file_info(entry).st_size:
            raise ValueError(f"unexpected Gradle cache entry: {entry}")
        with entry.open("rb") as stream:
            hashes[entry.name] = hashlib.file_digest(stream, "sha256").hexdigest()
    if not hashes:
        raise ValueError("empty Gradle build cache")
    return json.dumps({"key": expected_key, "sha256": hashes}, sort_keys=True) + "\n"


def publish(active, archive, expected_key):
    archive.mkdir()
    for entry in active.iterdir():
        if ENTRY.fullmatch(entry.name):
            entry.rename(archive / entry.name)
    (archive / "manifest.json").write_text(manifest(archive, expected_key))


def install(active, archive, expected_key):
    # Gradle never opens the action's restore path, even after a partial download.
    metadata = archive / "manifest.json"
    if archive.is_symlink() or regular_file_info(metadata).st_size > 1024 * 1024:
        raise ValueError("unexpected Gradle build archive")
    if metadata.read_text() != manifest(archive, expected_key):
        raise ValueError("Gradle build cache key or SHA-256 mismatch")
    metadata.unlink()
    archive.rename(active)


if __name__ == "__main__":
    if sys.argv[1] == "key":
        print(f"key={key()}")
    else:
        root = Path(os.environ["RUNNER_TEMP"])
        operation = {"publish": publish, "install": install}[sys.argv[1]]
        operation(root / "gradle-build", root / "gradle-build-archive", sys.argv[2])
