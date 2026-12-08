"""Check the published PK digest and the verifier's protocol table."""

import argparse
import hashlib
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check(bits, build):
    name = f"card_proof_rs{bits}"
    public = 23 if bits == "2048" else 40
    issuer = "G2" if bits == "2048" else "G3"
    spec = (HERE.parents[1] / "spec/proof-verification.md").read_text()
    match = re.search(rf"^\| `{name}` \| `{issuer}` \| {public} \| ([0-9]+) \| `([0-9a-f]{{64}})` \|$", spec, re.M)
    if not match:
        raise ValueError(f"missing verification specification for {name}")
    size, vk = match.groups()
    pk, = (line.split()[0] for line in (HERE / "proving-key.sha256").read_text().splitlines()
           if line.split()[1] == name)
    for filename, expected in (("proving.key", pk), ("verifying.key", vk)):
        actual = sha256(build / filename)
        if actual != expected:
            raise ValueError(f"{name} {filename}: got {actual}, expected {expected}")
    for case in ("leaf", "empty"):
        if (build / case / "card.proof").stat().st_size != int(size):
            raise ValueError(f"{name} {case}: unexpected proof length")
    print(f"{name}: both key digests and both {size}-byte proof lengths match")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bits", choices=["2048", "4096"])
    parser.add_argument("build", type=Path)
    args = parser.parse_args()
    check(args.bits, args.build)
