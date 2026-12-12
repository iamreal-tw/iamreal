"""Prepare the pinned circom and zkID source trees in a fresh build directory."""

import argparse
import base64
import concurrent.futures
import datetime
import hashlib
import io
import json
import re
import subprocess
import tarfile
import tomllib
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
REVISIONS = {
    "circom": ("iden3/circom", "ad44e915a12bb047b05745c2884aad9cc8326bc6"),
    "zkid": ("ethereum/zkID", "81b26d0c899ceb5e2435714c1b6804e2bc5e0c50"),
}
INCLUDES = {"circomlib": "2.0.5", "@zk-email/circuits": "6.3.4"}


def fetch(url):
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read()


def checkout(target, project):
    repo, commit = REVISIONS[project]
    subprocess.run(["git", "init", "--quiet", target], check=True)
    git = ["git", "-C", target]
    subprocess.run([*git, "fetch", "--quiet", "--depth=1", f"https://github.com/{repo}.git", commit], check=True)
    subprocess.run([*git, "checkout", "--quiet", "--detach", commit], check=True)
    subprocess.run([*git, "apply", "--unidiff-zero", HERE / f"{project}-lock.patch"], check=True)


def crate_key(name):
    if len(name) <= 2:
        return f"{len(name)}/{name}"
    if len(name) == 3:
        return f"3/{name[0]}/{name}"
    return f"{name[:2]}/{name[2:4]}/{name}"


def audit_crate(item):
    name, versions = item
    url = "https://index.crates.io/" + crate_key(name)
    records = {v["vers"]: v for v in map(json.loads, fetch(url).splitlines())}
    for version, checksum in versions:
        r = records[version]
        if r["yanked"] or r["cksum"] != checksum:
            raise ValueError(f"withdrawn version or checksum mismatch: {name} {version}")
        if recent(r["pubtime"]) and (name, version) != ("pin-project-lite", "0.2.19"):
            raise ValueError(f"recent crate version: {name} {version}")


def recent(timestamp):
    published = datetime.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    return datetime.datetime.now(datetime.timezone.utc) - published < datetime.timedelta(days=7)


def yarn_records(path):
    for block in path.read_text().split("\n\n"):
        resolved = re.search(r'^  resolved "([^"]+)"$', block, re.M)
        if not resolved:
            continue
        url = urllib.parse.urlsplit(resolved[1])
        if url.hostname == "github.com" and re.fullmatch("[a-f0-9]{40}", url.fragment):
            continue
        if url.hostname not in {"registry.yarnpkg.com", "registry.npmjs.org"}:
            raise ValueError(f"unrecognized package source: {resolved[1]}")
        name = url.path[1:].split("/-/")[0]
        version = re.search(r'^  version "([^"]+)"$', block, re.M)[1]
        integrity = re.search(r"^  integrity (\S+)$", block, re.M)[1]
        yield name, version, integrity


def audit_npm(item):
    name, versions = item
    metadata = json.loads(fetch("https://registry.npmjs.org/" + urllib.parse.quote(name, safe="")))
    archive = None
    for version, integrity in versions:
        dist = metadata["versions"][version]["dist"]
        if dist["integrity"] != integrity or recent(metadata["time"][version]):
            raise ValueError(f"npm integrity or publication date: {name} {version}")
        if INCLUDES.get(name) == version:
            data = fetch(dist["tarball"])
            actual = "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()
            if actual != integrity:
                raise ValueError(f"npm tarball integrity: {name} {version}")
            archive = (name, data)
    return archive


def prepare(directory, zkid_only=False):
    directory.mkdir(parents=True, exist_ok=False)
    crates = {}
    for project in ("zkid",) if zkid_only else REVISIONS:
        target = directory / project
        checkout(target, project)
        for entry in tomllib.loads((target / "Cargo.lock").read_text())["package"]:
            source = entry.get("source")
            if source == "registry+https://github.com/rust-lang/crates.io-index":
                crates.setdefault(entry["name"], set()).add((entry["version"], entry["checksum"]))
            elif source and not re.fullmatch(r"git\+https://github\.com/[^#]+#[0-9a-f]{40}", source):
                raise ValueError(f"unlocked crate: {source}")

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(audit_crate, crates.items()))
        if zkid_only:
            return
        packages = {}
        for name, version, integrity in yarn_records(directory / "zkid/wallet-unit-poc/circom/yarn.lock"):
            packages.setdefault(name, set()).add((version, integrity))
        archives = dict(filter(None, pool.map(audit_npm, packages.items())))
    if archives.keys() != INCLUDES.keys():
        raise ValueError("expected circuit libraries missing from the upstream yarn.lock")
    for name, data in archives.items():
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
            for member in tar:
                if member.isfile() and member.name.endswith(".circom"):
                    relative = Path(member.name).relative_to("package")
                    if ".." in relative.parts:
                        raise ValueError(f"invalid library path: {relative}")
                    target = directory / "includes" / name / relative
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(tar.extractfile(member).read())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--zkid-only", action="store_true")
    args = parser.parse_args()
    prepare(args.directory.resolve(), args.zkid_only)
