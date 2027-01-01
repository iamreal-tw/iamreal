"""Stage or verify the Linux CI circuit archives and their installed files."""

import argparse
import hashlib
import os
import re
import stat
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Importing circuit_table leaves no __pycache__ here: the CI cache keys hash
# every file of this directory.
# circuit_keys.py loads this file by path, so the directory is named here.
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
import circuit_table
ROOT = HERE.parents[1]
GROUPS = ("pk", "vk", "witness")
CPP_FILES = ("calcwit.cpp", "calcwit.hpp", "circom.hpp", "fr.cpp", "fr.hpp")
DIGEST = r"[0-9a-f]{64}"


def manifest(name):
    return {path: digest for digest, path in (
        line.split() for line in (HERE / name).read_text().splitlines() if line.strip()
    )}


def expected_files(group):
    if group == "vk":
        spec = (ROOT / "spec/proof-verification.md").read_text()
    else:
        artifacts = manifest("artifacts.sha256")
    if group == "witness":
        cpp = manifest("witness-cpp.sha256")
        wasm_build = (ROOT / "web/scripts/build-wasm.sh").read_text()
    files = {}
    if group == "vk":
        # The keys of the rows before an issuer's last are stored as table-keys.py
        # leaves them, so that a restored cache has every row's key.
        table = circuit_table.rows(spec)
        current = circuit_table.current(table)
        files.update((f"vk/{row.circuit}.vk", row.circuit) for row in table if current[row.issuer].circuit != row.circuit)
    for bits, issuer in (("2048", "G2"), ("4096", "G3")):
        name = f"card_proof_rs{bits}"
        if group == "pk":
            files[f"{bits}/proving.key"] = artifacts[f"{name}.proving.key"]
        elif group == "vk":
            if issuer not in current:
                raise ValueError(f"missing verification key digest for {name}")
            files[f"{bits}/verifying.key"] = current[issuer].circuit
        else:
            calculator = re.search(rf"^calculator_sha256=({DIGEST})$", wasm_build, re.M)
            if calculator is None:
                raise ValueError("missing witness_calculator.js digest")
            files[f"{bits}/{name}_js/witness_calculator.js"] = calculator[1]
            files[f"{bits}/{name}_js/{name}.wasm"] = artifacts[f"{name}.wasm"]
            files[f"{bits}/{name}_cpp/{name}.dat"] = artifacts[f"{name}.dat"]
            for filename in (*CPP_FILES, f"{name}.cpp"):
                relative = f"{bits}/{name}_cpp/{filename}"
                files[relative] = cpp[relative]
    return files


def verify(directory, files):
    expected_dirs = {parent for path in files for parent in Path(path).parents}

    def walk(relative):
        path = directory / relative
        info = path.lstat()
        if relative in expected_dirs and stat.S_ISDIR(info.st_mode):
            for entry in path.iterdir():
                yield from walk(relative / entry.name)
        elif relative.as_posix() in files and stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
            yield relative.as_posix()
        else:
            raise ValueError(f"unexpected path or file type: {path}")

    found = set(walk(Path(".")))
    if missing := files.keys() - found:
        raise ValueError(f"{directory}: missing {', '.join(sorted(missing))}")
    for relative, expected in files.items():
        path = directory / relative
        with path.open("rb") as stream:
            actual = hashlib.file_digest(stream, "sha256").hexdigest()
        if actual != expected:
            raise ValueError(f"{path}: got {actual}, expected {expected}")


def place_files(source, destination, files):
    for relative in files:
        target = destination / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        (source / relative).rename(target)


def install(cache, output, groups):
    directories = {cache / group: expected_files(group) for group in groups}
    for directory, files in directories.items():
        verify(directory, files)
    with tempfile.TemporaryDirectory(dir=output.parent) as staging:
        inputs = Path(staging) / "inputs"
        for directory, files in directories.items():
            place_files(directory, inputs, files)
            for relative in files:
                (inputs / relative).chmod(0o444)
        inputs.rename(output)


def stage(build, cache, group):
    files = expected_files(group)
    cache.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=cache) as staging:
        archive = Path(staging) / group
        place_files(build, archive, files)
        verify(archive, files)
        archive.rename(cache / group)


def inspect(cache):
    outputs = []
    rebuild = False
    for group in GROUPS:
        if os.environ[f"{group.upper()}_HIT"] != "true":
            outputs.append(f"{group}=true")
            rebuild = True
            continue
        try:
            if cache.is_symlink():
                raise ValueError(f"{cache}: expected a cache directory")
            verify(cache / group, expected_files(group))
        except (OSError, ValueError, KeyError) as error:
            key = os.environ[f"{group.upper()}_KEY"]
            print(f"::warning::The exact {group} cache {key} failed verification: {error}")
            rebuild = True
    if rebuild:
        outputs.append("rebuild=true")
    with Path(os.environ["GITHUB_OUTPUT"]).open("a") as stream:
        for output in outputs:
            print(output, file=stream)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("verify-installed").add_argument("build", type=Path)
    for command in ("inspect", "install", "stage"):
        arguments = commands.add_parser(command)
        arguments.add_argument("cache", type=Path)
        if command == "install":
            arguments.add_argument("output", type=Path)
            arguments.add_argument("groups", choices=GROUPS, nargs="+")
        elif command == "stage":
            arguments.add_argument("group", choices=GROUPS)
            arguments.add_argument("build", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "verify-installed":
            files = {path: digest for group in GROUPS for path, digest in expected_files(group).items()}
            verify(args.build, files)
            return
        if args.command != "inspect" and args.cache.is_symlink():
            raise ValueError(f"{args.cache}: expected a cache directory")
        if args.command == "inspect":
            inspect(args.cache)
        elif args.command == "install":
            install(args.cache, args.output, args.groups)
        else:
            stage(args.build, args.cache, args.group)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"circuit artifact cache: {error}\n")


if __name__ == "__main__":
    main()
