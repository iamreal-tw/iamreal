"""Join the per-stage samples and check the emitted proofs with spartan-verify."""

import argparse
import csv
from pathlib import Path
import struct
import subprocess
import sys


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--runs", default=3, type=int, help="expected trials per issuer in each result directory")
parser.add_argument("verifier", type=Path)
parser.add_argument("artifacts", type=Path)
parser.add_argument("results", nargs="+", type=Path)
args = parser.parse_args()
# Same digest, field count and proof size as spec/proof-verification.md.
circuits = {
    "G2": ("card_proof_rs2048", "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1", 112459, 23),
    "G3": ("card_proof_rs4096", "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35", 113003, 40),
}
stages = (
    "key_load", "artifact_hashes", "circom_witness", "wire_decode_pool", "key_deserialize",
    "spartan_prep", "spartan_synthesis", "witness_commit", "outer_prepare", "outer_sumcheck",
    "inner_prepare", "inner_sumcheck", "inner_mask_opening", "hyrax_opening", "serialize",
    "proof_cleanup", "unmap",
)


def read_csv(path):
    with path.open(newline="") as stream:
        return list(csv.DictReader(stream))


samples = []
frames = {family: [] for family in circuits}
expected_runs = {(family, str(trial)) for family in circuits for trial in range(1, args.runs + 1)}
configurations = set()
for result in args.results:
    runs = read_csv(result / "runs.csv")
    trials = {(run["family"], run["run"]) for run in runs}
    configuration = {(run["variant"], run["threads"]) for run in runs}
    if len(runs) != len(expected_runs) or trials != expected_runs or len(configuration) != 1:
        raise ValueError(f"{result}: incomplete trials or mixed configurations")
    if configurations & configuration:
        raise ValueError(f"{result}: duplicate configuration")
    configurations.update(configuration)
    for run in runs:
        family = run["family"]
        name = f"{family}-{run['run']}"
        rows = read_csv(result / f"{name}.csv")
        if tuple(row["stage"] for row in rows) != stages:
            raise ValueError(f"{result}/{name}: missing or unexpected phases")
        samples.extend(run | row for row in rows)
        proof = (result / f"{name}.bin").read_bytes()
        public_inputs = (result / family / "expected.bin").read_bytes()
        _, _, size, count = circuits[family]
        if len(proof) != size or len(public_inputs) != 32 * count:
            raise ValueError(f"{result}/{name}: incorrect proof or input length")
        frames[family].append(struct.pack(">II", size, count) + proof + public_inputs)

for family, (circuit, digest, size, count) in circuits.items():
    verdict = subprocess.run(
        [args.verifier, args.artifacts / f"{circuit}.verifying.key", digest, str(size), str(count)],
        input=b"".join(frames[family]), capture_output=True, check=True,
    )
    count = len(frames[family])
    if verdict.stdout != b"ready\n" + b"valid\n" * count:
        raise ValueError(f"{family}: unexpected verification results: {verdict.stdout!r}")
    print(f"{family}: independently verified {count} proofs", file=sys.stderr)

writer = csv.DictWriter(sys.stdout, fieldnames=list(samples[0]), lineterminator="\n")
writer.writeheader()
writer.writerows(samples)
