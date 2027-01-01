"""Check the published PK digest and the verifier's protocol table."""

import argparse
import hashlib
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Importing circuit_table leaves no __pycache__ here: the CI cache keys hash
# every file of this directory.
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
import circuit_table


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check(bits, build, artifacts_only=False, proofs_only=False):
    name = f"card_proof_rs{bits}"
    public = 23 if bits == "2048" else 40
    issuer = "G2" if bits == "2048" else "G3"
    spec = (HERE.parents[1] / "spec/proof-verification.md").read_text()
    row = circuit_table.current(circuit_table.rows(spec)).get(issuer)
    if row is None:
        raise ValueError(f"missing verification specification for {name}")
    if row.public_inputs != public:
        raise ValueError(f"{name}: {row.name} lists {row.public_inputs} public inputs, expected {public}")
    size, vk = row.proof_bytes, row.circuit
    if not proofs_only:
        check_artifacts(name, build, vk)
    if not artifacts_only:
        for case in ("leaf", "empty"):
            if (build / case / "card.proof").stat().st_size != size:
                raise ValueError(f"{name} {case}: unexpected proof length")
        print(f"{name}: both {size}-byte proof lengths match")


def check_artifacts(name, build, vk):
    digests = {}
    for row in (HERE / "artifacts.sha256").read_text().splitlines():
        digest, filename = row.split()
        digests[filename] = digest
    artifacts = {
        f"{name}.r1cs": digests[f"{name}.r1cs"],
        f"{name}_js/{name}.wasm": digests[f"{name}.wasm"],
        f"{name}_cpp/{name}.dat": digests[f"{name}.dat"],
        "proving.key": digests[f"{name}.proving.key"],
        "verifying.key": vk,
    }
    for filename, expected in artifacts.items():
        actual = sha256(build / filename)
        if actual != expected:
            raise ValueError(f"{name} {filename}: got {actual}, expected {expected}")
    print(f"{name}: R1CS, WASM, witness data and keys match")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bits", choices=["2048", "4096"])
    parser.add_argument("build", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--artifacts-only", action="store_true")
    mode.add_argument("--proofs-only", action="store_true")
    args = parser.parse_args()
    check(args.bits, args.build, args.artifacts_only, args.proofs_only)
