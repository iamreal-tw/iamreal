"""Measure key load to ready and verification with the same loaded key.

December 9, 2026, macOS arm64, one Rayon thread and warm filesystem cache.
Each family used three fresh processes and five checks per process of the
same valid proof.

Family  Load to ready (s)  Verify (s)  Peak RSS (GiB)
G2      4.98 to 5.35      0.71 to 1.03       1.14
G3      6.06 to 6.50      0.81 to 1.25       1.35

Load includes spawning the verifier, hashing the key, decoding it and
computing its transcript digest. Verify includes the framed CLI round trip.
These timings cover the native verifier. Container cold starts have their
own timing.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import resource
import struct
import subprocess
from time import perf_counter


def benchmark(command, key, digest, proof, expected, repeats):
    args = [command, key, digest, str(len(proof)), str(len(expected) // 32)]
    frame = struct.pack(">II", len(proof), len(expected) // 32) + proof + expected
    start = perf_counter()
    timings = []
    with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          env=dict(os.environ, RAYON_NUM_THREADS="1")) as verifier:
        if verifier.stdout.readline() != b"ready\n":
            raise RuntimeError("verifier did not load the key")
        key_seconds = perf_counter() - start
        for _ in range(repeats):
            start = perf_counter()
            verifier.stdin.write(frame)
            verifier.stdin.flush()
            if verifier.stdout.readline() != b"valid\n":
                raise RuntimeError("verifier did not accept the fixture")
            timings.append(perf_counter() - start)
        verifier.stdin.close()
        if verifier.wait() != 0:
            raise RuntimeError("verifier failed")
    # Darwin reports bytes and Linux reports KiB.
    rss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    if os.uname().sysname == "Linux":
        rss *= 1024
    return {"key_s": key_seconds, "verify_s": timings, "peak_rss_bytes": rss}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("verifier")
    parser.add_argument("key", type=Path)
    parser.add_argument("digest")
    parser.add_argument("fixture", type=Path, help="A rebuilt card-proof fixture directory")
    parser.add_argument("--processes", type=int, default=3)
    parser.add_argument("--proofs", type=int, default=5)
    args = parser.parse_args()
    with args.key.open("rb") as key:
        if hashlib.file_digest(key, "sha256").hexdigest() != args.digest:
            raise SystemExit("verification key digest mismatch")
    proof = (args.fixture / "card.proof").read_bytes()
    expected = (args.fixture / "expected.bin").read_bytes()
    for _ in range(args.processes):
        print(json.dumps(benchmark(args.verifier, args.key, args.digest, proof, expected, args.proofs)), flush=True)


if __name__ == "__main__":
    main()
