#!/usr/bin/env python3
"""Compare the complete vendored tree with the pinned upstream Git tree."""
import hashlib
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

PIN = "0578977f51cf0989dc90ec4fec5a951e5cec7fe8"
ORIGIN = "https://github.com/0xVikasRushi/Spartan2.git"
HERE = Path(__file__).resolve().parent


def verify(repo):
    listing = subprocess.check_output(["git", "-C", repo, "ls-tree", "-rz", PIN])
    upstream = {}
    for record in listing.split(b"\0")[:-1]:
        header, name = record.decode().split("\t", 1)
        mode, kind, oid = header.split()
        if kind != "blob":
            raise ValueError(f"unexpected upstream entry {name}")
        upstream[name] = (mode, oid)

    # Only the reviewed postimages may stand for their original Git blobs.
    expected = upstream.copy()
    manifest = (HERE / "spartan2-changes.txt").read_text()
    for line in manifest.splitlines():
        original, modified, name = line.split()
        if original == "-":
            if name in expected:
                raise ValueError(f"unexpected upstream file {name}")
            expected[name] = ("100644", modified)
        else:
            mode, oid = expected[name]
            if oid != original:
                raise ValueError(f"wrong upstream blob for {name}")
            expected[name] = (mode, modified)

    tree = HERE / "spartan2"
    seen = {}
    for path in tree.rglob("*"):
        mode = path.lstat().st_mode
        if stat.S_ISDIR(mode):
            continue
        if not stat.S_ISREG(mode):
            raise ValueError(f"unexpected file type {path}")
        data = path.read_bytes()
        oid = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
        seen[path.relative_to(tree).as_posix()] = ("100755" if mode & 0o111 else "100644", oid)
    bad = sorted(name for name in seen.keys() | expected.keys() if seen.get(name) != expected.get(name))
    if bad:
        raise SystemExit("Spartan2 differs: " + ", ".join(bad))
    print(f"Spartan2 matches {PIN} with the listed changes")


if __name__ == "__main__":
    if len(sys.argv) == 2:
        verify(sys.argv[1])
    elif len(sys.argv) == 1:
        with tempfile.TemporaryDirectory() as cache:
            subprocess.run(["git", "init", "--quiet", "--bare", cache], check=True)
            subprocess.run(["git", "-C", cache, "fetch", "--depth=1", ORIGIN, PIN], check=True)
            verify(cache)
    else:
        sys.exit("usage: verify-spartan2.py [local upstream Git repository]")
