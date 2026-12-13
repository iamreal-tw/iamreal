"""Share only the simulator link inputs and the device build's circom inputs."""

import gzip
import hashlib
import os
import shutil
import stat
import sys
from pathlib import Path

archive = Path(os.environ["RUNNER_TEMP"]) / "ios-simulator-core"
core = Path("ios/build/core")
target = "aarch64-apple-ios-sim"
library = Path(target) / "release/libiamreal_device_core.a"
files = {
    "debug.a": Path("device-core/target/test-issuers") / library,
    "release.a": Path("device-core/target") / library,
    "mapping.a": core / "native" / target / "libiamreal_key_mapping.a",
}
for bits in ("2048", "4096"):
    name = f"card_proof_rs{bits}"
    for suffix in (".dat", ".proving.key.gz"):
        files[name + suffix] = core / "resources" / (name + suffix)
    for source in ("calcwit.cpp", "calcwit.hpp", "fr.cpp", "fr.hpp", "circom.hpp", name + ".cpp"):
        files[f"{bits}-{source}"] = core / "circuit" / bits / (name + "_cpp") / source


def digest():
    if archive.is_symlink() or {p.name for p in archive.iterdir()} != files.keys():
        raise ValueError("unexpected simulator archive layout")
    result = hashlib.sha256()
    for key in ("GITHUB_RUN_ID", "GITHUB_SHA", "XCODE_VERSION"):
        if not os.environ[key]:
            raise ValueError(f"missing {key}")
        result.update(os.environ[key].encode() + b"\0")
    for name in sorted(files):
        source = archive / name
        info = source.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError(f"unexpected file type: {name}")
        checksum = hashlib.sha256()
        with source.open("rb") as stream:
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                checksum.update(block)
        result.update(name.encode() + b"\0" + checksum.digest())
    return result.hexdigest()


def install(mode):
    if digest() != os.environ["CORE_SHA256"]:
        raise ValueError("simulator archive SHA-256 mismatch")
    for name, path in files.items():
        if mode == "tests" and (name == "release.a" or core / "circuit" in path.parents):
            continue
        if mode == "builds" and name == "debug.a":
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        with (archive / name).open("rb") as source, path.open("xb") as output:
            shutil.copyfileobj(source, output)
        path.chmod(0o444)

    # Restore the layout build-core.sh device expects. It rechecks the
    # proving keys and witness data and compiles its own iPhone libraries.
    if mode == "builds":
        for bits in ("2048", "4096"):
            name = f"card_proof_rs{bits}"
            circuit = core / "circuit" / bits
            data = circuit / (name + "_cpp") / (name + ".dat")
            shutil.copyfile(archive / (name + ".dat"), data)
            data.chmod(0o444)
            key = circuit / "proving.key"
            with gzip.open(archive / (name + ".proving.key.gz")) as source, key.open("xb") as output:
                shutil.copyfileobj(source, output)
            key.chmod(0o444)


if sys.argv[1:] == ["stage"]:
    archive.mkdir()
    for name, source in files.items():
        shutil.copyfile(source, archive / name, follow_symlinks=False)
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print(f"sha256={digest()}", file=output)
elif sys.argv[1:] in (["tests"], ["builds"]):
    install(sys.argv[1])
else:
    sys.exit("usage: ci-simulator-core.py stage|tests|builds")
