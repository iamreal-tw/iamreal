"""Key, stage and check the GMP and witness archives used by Android CI."""

import argparse
import hashlib
import json
import os
import platform
import stat
import subprocess
import tempfile
from pathlib import Path
from shutil import copyfile

ROOT = Path(__file__).resolve().parents[1]
NATIVE = ROOT / "device-core/prover/native"
WITNESS_MANIFEST = ROOT / "circuits/card-proof/witness-cpp.sha256"
TARGETS = {"arm64-v8a": "aarch64-linux-android", "x86_64": "x86_64-linux-android", "host": None}
FILES = {
    "gmp": {"gmp.h": "include/gmp.h", "libgmp.a": "lib/libgmp.a"},
    "witness": {"libiamreal_witness.a": "libiamreal_witness.a"},
}


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def key(kind, abi, inputs):
    digest = hashlib.sha256(b"\0".join(inputs)).hexdigest()
    return f"android-native-v1-{kind}-{abi}-{digest}"


def tool_version(command):
    return subprocess.check_output([command, "--version"], stderr=subprocess.STDOUT, timeout=10)


def host_cpu_identity():
    fields = ("model name", "vendor_id", "cpu family", "model", "stepping", "flags")
    signatures = set()
    for processor in Path("/proc/cpuinfo").read_text().strip().split("\n\n"):
        values = {}
        for line in processor.splitlines():
            name, _, value = line.partition(":")
            values[name.strip()] = value.strip()
        if any(not values.get(name) for name in fields):
            raise ValueError("incomplete Linux host CPU identity")
        values["flags"] = " ".join(sorted(values["flags"].split()))
        signatures.add(tuple(values[name] for name in fields))
    if len(signatures) != 1:
        raise ValueError("Linux host CPUs have different identities")
    return json.dumps(signatures.pop()).encode()


def outputs(values):
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as stream:
        for name, value in values.items():
            print(f"{name}={value}", file=stream)


def keys(ndk):
    common = [
        platform.system().encode(), platform.machine().encode(),
        (ROOT / "android/build-native.sh").read_bytes(),
        (ROOT / "android/app/build.gradle.kts").read_bytes(),
        (ROOT / "android/install-ci-host-deps.sh").read_bytes(),
        Path(__file__).read_bytes(),
        (ROOT / "circuits/sha256.sh").read_bytes(),
    ]
    flags = ("ABI", "CFLAGS", "CPPFLAGS", "CXXFLAGS", "LDFLAGS", "LIBS")
    common.extend(os.environ.get(name, "").encode() for name in flags)
    for abi, triple in TARGETS.items():
        try:
            if triple is None:
                identity = [host_cpu_identity()]
                compilers = [os.environ.get(name) or default for name, default in
                             (("CC", "cc"), ("CXX", "c++"), ("AR", "ar"), ("RANLIB", "ranlib"))]
            else:
                identity = [(ndk / "source.properties").read_bytes(), b"api29"]
                llvm = ndk / "toolchains/llvm/prebuilt/linux-x86_64/bin"
                compilers = [str(llvm / f"{triple}29-{compiler}") for compiler in ("clang", "clang++")]
            identity.extend(tool_version(compiler) for compiler in compilers)
            gmp = key("gmp", abi, [
                *common, *identity, (NATIVE / "build.sh").read_bytes(), (NATIVE / "build-gmp.sh").read_bytes()
            ])
            witness = key("witness", abi, [
                gmp.encode(), WITNESS_MANIFEST.read_bytes(),
                *((NATIVE / name).read_bytes() for name in ("prepare.py", "witness.cpp")),
            ])
            outputs({f"gmp-{abi}": gmp, f"witness-{abi}": witness})
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            print(f"Android native cache: no key for {abi}: {error}")


def file_digests(directory, kind):
    digests = {}
    for name in FILES[kind]:
        path = directory / name
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError(f"not a regular file: {path}")
        digests[name] = sha256(path)
    return digests


def manifest(directory, kind, abi):
    return json.dumps({"group": f"{kind}-{abi}", "sha256": file_digests(directory, kind)}, sort_keys=True) + "\n"


def verify(directory, kind, abi):
    if directory.is_symlink() or set(p.name for p in directory.iterdir()) != {*FILES[kind], "manifest.json"}:
        raise ValueError(f"unexpected files in {directory}")
    metadata = directory / "manifest.json"
    info = metadata.lstat()
    if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > 1024
            or metadata.read_text() != manifest(directory, kind, abi)):
        raise ValueError(f"manifest or SHA-256 mismatch in {directory}")


def verify_witness_sources(circuits):
    for line in WITNESS_MANIFEST.read_text().splitlines():
        expected, relative = line.split()
        if sha256(circuits / relative) != expected:
            raise ValueError(f"witness source SHA-256 mismatch: {relative}")


def prepare(cache, circuits):
    prepared = Path(tempfile.mkdtemp(prefix="android-native-inputs.", dir=cache.parent))
    if cache.is_symlink():
        raise ValueError(f"unexpected symlink: {cache}")
    for abi in TARGETS:
        for kind, files in FILES.items():
            group = f"{kind}-{abi}"
            if os.environ.get(f"HIT_{group.upper().replace('-', '_')}") != "true":
                continue
            archive = cache / group
            try:
                verify(archive, kind, abi)
                if kind == "witness":
                    verify_witness_sources(circuits)
                target = prepared / abi / kind
                target.parent.mkdir(exist_ok=True)
                with tempfile.TemporaryDirectory(dir=prepared) as temp:
                    staging = Path(temp) / kind
                    for name, relative in files.items():
                        dest = staging / relative
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        copyfile(archive / name, dest)
                        dest.chmod(0o444)
                    staging.rename(target)
                print(f"Android native cache: verified {group}")
            except (OSError, ValueError) as error:
                print(f"Android native cache: rebuilding {group}: {error}")
    outputs({"directory": prepared})


def stage(cache, abi, build, circuits):
    cache.mkdir(exist_ok=True)
    sources = {"gmp": build / "gmp/install", "witness": build}
    for kind, files in FILES.items():
        source = sources[kind]
        target = cache / f"{kind}-{abi}"
        if target.exists() or not source.is_dir():
            continue
        if kind == "witness":
            verify_witness_sources(circuits)
        with tempfile.TemporaryDirectory(dir=cache) as temp:
            staging = Path(temp) / kind
            staging.mkdir()
            for name, relative in files.items():
                copyfile(source / relative, staging / name)
            (staging / "manifest.json").write_text(manifest(staging, kind, abi))
            staging.rename(target)


def publish(stage_dir, restore_dir):
    if stage_dir.is_symlink() or restore_dir.is_symlink():
        raise ValueError("unexpected symlink in Android native cache directories")
    restore_dir.mkdir(exist_ok=True)
    ready = {}
    for abi in TARGETS:
        for kind in FILES:
            group = f"{kind}-{abi}"
            staged = stage_dir / group
            target = restore_dir / group
            if not staged.exists() or target.exists() or target.is_symlink():
                continue
            try:
                verify(staged, kind, abi)
                staged.rename(target)
                ready[group] = "true"
            except (OSError, ValueError) as error:
                print(f"Android native cache: could not publish {group}: {error}")
    outputs(ready)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    identity = commands.add_parser("keys")
    identity.add_argument("ndk", type=Path)
    reader = commands.add_parser("prepare")
    reader.add_argument("cache", type=Path)
    reader.add_argument("circuits", type=Path)
    writer = commands.add_parser("stage")
    writer.add_argument("cache", type=Path)
    writer.add_argument("abi", choices=TARGETS)
    writer.add_argument("build", type=Path)
    writer.add_argument("circuits", type=Path)
    publisher = commands.add_parser("publish")
    publisher.add_argument("stage", type=Path)
    publisher.add_argument("restore", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "keys":
            keys(args.ndk)
        elif args.command == "prepare":
            prepare(args.cache, args.circuits)
        elif args.command == "stage":
            stage(args.cache, args.abi, args.build, args.circuits)
        else:
            publish(args.stage, args.restore)
    except (OSError, ValueError) as error:
        parser.exit(1, f"Android native cache: {error}\n")


if __name__ == "__main__":
    main()
