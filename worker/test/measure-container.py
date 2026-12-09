"""Measure concurrent fake proofs through the single-process HTTP verifier."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection, HTTPException
import json
from pathlib import Path
import signal
import subprocess
import sys
from threading import Barrier
from time import perf_counter, sleep

DIGESTS = {
    "G2": "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1",
    "G3": "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35",
}
STAGGER_S = 0.05
TIMEOUT_S = 35


def measure(port, families, frames):
    start_together = Barrier(len(families))

    def verify(index, family):
        conn = HTTPConnection("127.0.0.1", port, timeout=TIMEOUT_S)
        start_together.wait()
        # Start each connection slightly later than the one before it to
        # exercise alternating keys while the earlier requests are in flight.
        sleep(index * STAGGER_S)
        start = perf_counter()
        try:
            conn.request("POST", f"/verify/{DIGESTS[family]}", frames[family])
            response = conn.getresponse()
            outcome = "valid" if response.status == 200 and response.read(9) == b"valid\n" else f"unexpected HTTP {response.status}"
        except (OSError, HTTPException) as error:
            outcome = type(error).__name__
        finally:
            conn.close()
        return {"family": family, "seconds": round(perf_counter() - start, 3), "outcome": outcome}

    with ThreadPoolExecutor(max_workers=len(families)) as clients:
        jobs = [clients.submit(verify, index, family) for index, family in enumerate(families)]
        return [job.result() for job in jobs]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("verifier", type=Path)
    parser.add_argument("keys", type=Path, help="The vk/ directory from rebuild-keys.sh")
    parser.add_argument("g2", type=Path, help="A rebuilt G2 fixture directory")
    parser.add_argument("g3", type=Path, help="A rebuilt G3 fixture directory")
    parser.add_argument("concurrency", type=int, nargs="+")
    args = parser.parse_args()
    if any(count < 2 or count > 8 for count in args.concurrency):
        parser.error("each batch must use two through eight requests")
    frames = {
        family: (path / "card.proof").read_bytes() + (path / "expected.bin").read_bytes()
        for family, path in (("G2", args.g2), ("G3", args.g3))
    }
    server = Path(__file__).resolve().parent.parent / "container-verify.py"
    for count in args.concurrency:
        for pattern in ("grouped", "alternating") if count == 4 else ("alternating",):
            families = ["G2" if index % 2 == 0 else "G3" for index in range(count)]
            if pattern == "grouped":
                families.sort()
            with subprocess.Popen(
                [sys.executable, "-I", server, "--listen", "127.0.0.1", "--port", "0",
                 "--verifier", args.verifier.resolve(), "--keys", args.keys.resolve()],
                stdout=subprocess.PIPE,
                text=True,
            ) as process:
                try:
                    port = int(process.stdout.readline())
                    if port == 61161:
                        raise RuntimeError("The server selected the card reader's port")
                    print(json.dumps({"pattern": pattern, "requests": measure(port, families, frames)}), flush=True)
                finally:
                    process.send_signal(signal.SIGINT)
                    try:
                        process.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait()


if __name__ == "__main__":
    main()
