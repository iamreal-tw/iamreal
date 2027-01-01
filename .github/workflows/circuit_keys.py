"""Put the circuit keys and witness calculators in a build's directory: kept ones, or rebuilt (#2179, #2184).

The checkout pins the SHA-256 of every file: the two proving keys and circom's
witness calculators in circuits/card-proof/ and web/scripts/build-wasm.sh, each
row's verification key in the circuit table (artifact-cache.py reads them). An
artifact named after exactly those digests, kept by a build of
deploy-test-build.yml on a push to main, is downloaded, and used only if
artifact-cache.py finds every file to have its pinned digest. In any doubt all
are rebuilt from the sources, as before. The outputs are `name`, what to keep a
rebuild as, and `reused`.
"""
import hashlib
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verified_commit import REPO, ApiError, Unknown, api, number, pages, require

ROOT = Path(__file__).resolve().parents[2]
ARTIFACT_CACHE = ROOT / "circuits/card-proof/artifact-cache.py"
REBUILD = ROOT / "verifier/spartan-verify/rebuild-keys.sh"
BUILD = ".github/workflows/deploy-test-build.yml"
GROUPS = ("pk", "vk", "witness")
# The commands this script starts get no token: only its own reads of GitHub need one.
WITHOUT_TOKEN = {name: value for name, value in os.environ.items() if name not in ("GH_TOKEN", "GITHUB_TOKEN")}
# The four before ValueError: what zipfile raises for an archive it cannot unpack (damaged, encrypted, cut short).
DOUBT = (Unknown, ApiError, subprocess.SubprocessError, zipfile.BadZipFile, zlib.error, EOFError, RuntimeError, ValueError, OSError, LookupError, TypeError)


def artifact_name():
    """Changes whenever a pinned digest, the path of a file or the set of files does."""
    spec = importlib.util.spec_from_file_location("artifact_cache", ARTIFACT_CACHE)
    pins = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(pins)
    files = sorted((path, digest) for group in GROUPS for path, digest in pins.expected_files(group).items())
    text = "".join(f"{digest}  {path}\n" for path, digest in files)
    return "circuit-keys-v1-" + hashlib.sha256(text.encode()).hexdigest()


def from_main_build(artifact, name):
    """Kept by the build workflow on a push to main of this repository, and still there."""
    origin = artifact["workflow_run"]
    require(artifact["name"] == name and artifact["expired"] is False and number(artifact["size_in_bytes"])
            and number(origin["id"]) and origin["head_branch"] == "main", "wrong_artifact")
    run = api(f"runs/{origin['id']}")
    require(run["id"] == origin["id"] and run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO
            and run["path"] == BUILD and run["event"] == "push" and run["head_branch"] == "main"
            and run["head_sha"] == origin["head_sha"], "wrong_source")


def kept(name):
    """The ID of the newest artifact of that name a build on main kept."""
    rows = pages(f"artifacts?name={name}", "artifacts")
    for artifact in sorted(rows, key=lambda row: row["id"], reverse=True):
        try:
            from_main_build(artifact, name)
        except (Unknown, LookupError, TypeError):
            continue
        return artifact["id"]
    raise Unknown("no_kept_keys")


def reuse(name, out):
    """Leaves the keys in `out`, or raises with nothing there."""
    artifact = kept(name)
    with tempfile.TemporaryDirectory(dir=out.parent) as work:
        archive = Path(work) / "keys.zip"
        with archive.open("wb") as stream:
            subprocess.run(["gh", "api", "--hostname", "github.com", "--method", "GET",
                            f"repos/{REPO}/actions/artifacts/{artifact}/zip"],
                           stdout=stream, stderr=subprocess.DEVNULL, timeout=600, check=True)
        with zipfile.ZipFile(archive) as packed:
            packed.extractall(Path(work) / "kept")
        try:
            # Every file against the digest the checkout pins; nothing else may be there.
            subprocess.run([sys.executable, ARTIFACT_CACHE, "install", Path(work) / "kept", out, *GROUPS], env=WITHOUT_TOKEN, check=True)
            # Checks every row's key once more, by the circuit table.
            subprocess.run([REBUILD, out, "--link-keys-only"], env=WITHOUT_TOKEN, check=True)
        except DOUBT:
            shutil.rmtree(out, ignore_errors=True)
            raise
    return artifact


def main():
    out = Path(sys.argv[1]).resolve()
    name = artifact_name()
    try:
        artifact = reuse(name, out)
        reused = "true"
        print(f"Reused the keys of artifact {artifact} ({name}), each with its pinned SHA-256", flush=True)
    except DOUBT as error:
        reason = str(error) if isinstance(error, (Unknown, ApiError)) else type(error).__name__
        reused = "false"
        print(f"::warning::No kept keys to reuse for {name} ({reason}); rebuilding them from the sources", flush=True)
        subprocess.run([REBUILD, out], env=WITHOUT_TOKEN, check=True)
    with open(os.environ["GITHUB_OUTPUT"], "a") as output:
        print(f"name={name}\nreused={reused}", file=output)


if __name__ == "__main__":
    main()
