"""Rebuild the circuit table's verification keys, each from its row's commit."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SPEC = ROOT / "spec/proof-verification.md"
ROW = re.compile(
    r"\| `(card_proof_\w+)` \| `G\d+` \| \d+ \| \d+ \| `([0-9a-f]{64})` \| `([0-9a-f]{40})` \|"
)


def plan(text):
    """Each commit to build once, in table order, with the key digests it must produce."""
    builds = {}
    seen = set()
    for line in text.splitlines():
        if not line.startswith("| `card_proof_"):
            continue
        row = ROW.fullmatch(line)
        if row is None:
            raise ValueError(f"malformed row: {line}")
        name, circuit, commit = row.groups()
        if name in seen or circuit in seen:
            raise ValueError(f"two rows list {name if name in seen else circuit}")
        seen.update((name, circuit))
        builds.setdefault(commit, []).append(circuit)
    if not builds:
        raise ValueError("no rows")
    return [{"commit": commit, "circuits": circuits} for commit, circuits in builds.items()]


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def build_commit(commit, circuits, out):
    """Extract the commit, run its own rebuild, and move the keys named by `circuits` to vk/."""
    git = ["git", "-C", ROOT]
    if subprocess.run([*git, "cat-file", "-e", f"{commit}^{{commit}}"], stderr=subprocess.DEVNULL).returncode:
        raise ValueError(
            f"commit {commit} is not in this clone. Rebuilding its keys needs the repository's"
            " full history: clone without --depth, or run `git fetch --unshallow`"
        )
    work = out / "commits" / commit
    source = work / "source"
    source.mkdir(parents=True)
    try:
        build_extracted(commit, circuits, source, work / "build", out / "vk")
    finally:
        # The tools and the proving keys of a build take several GiB.
        shutil.rmtree(out / "commits")


def build_extracted(commit, circuits, source, build, vk):
    git = ["git", "-C", ROOT]
    with subprocess.Popen([*git, "archive", "--format=tar", commit], stdout=subprocess.PIPE) as archive:
        subprocess.run(["tar", "-x", "-C", source], stdin=archive.stdout, check=True)
    if archive.returncode:
        raise ValueError(f"git archive {commit} failed")
    # The commit's own script, with the tools that commit pins. --artifacts-only
    # builds and checks the keys without proving the test cards.
    subprocess.run([source / "circuits/card-proof/rebuild.sh", build, "--artifacts-only"], check=True)
    built = {sha256(key): key for key in sorted(build.glob("*/verifying.key"))}
    for circuit in circuits:
        if circuit not in built:
            raise ValueError(f"commit {commit} built {', '.join(built) or 'no key'}, not {circuit}")
    for circuit in circuits:
        built[circuit].rename(vk / f"{circuit}.vk")
        print(f"{circuit}: rebuilt from commit {commit}", flush=True)


def rebuild(out):
    """Leave every row's key in out/vk/<digest>.vk. A key already there is checked, not rebuilt."""
    vk = out / "vk"
    vk.mkdir(parents=True, exist_ok=True)
    for build in plan(SPEC.read_text()):
        missing = []
        for circuit in build["circuits"]:
            key = vk / f"{circuit}.vk"
            if not key.exists():
                missing.append(circuit)
                continue
            actual = sha256(key)
            if actual != circuit:
                raise ValueError(f"{key}: got {actual}, expected {circuit}")
            print(f"{circuit}: already in {vk}", flush=True)
        if missing:
            build_commit(build["commit"], missing, out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path, nargs="?", help="keys go to <out>/vk/<SHA-256>.vk")
    parser.add_argument("--plan", type=Path, metavar="FILE", nargs="?", const=SPEC,
                        help="print the builds for the table in FILE (default: the specification) and stop")
    args = parser.parse_args()
    if (args.out is None) == (args.plan is None):
        parser.error("give an output directory, or --plan")
    try:
        if args.plan:
            print(json.dumps(plan(args.plan.read_text())))
        else:
            rebuild(args.out.resolve())
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        sys.exit(f"circuit table: {error}")
