"""Measure fake proofs and concurrent CRL building on separate instances."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass
from http.client import HTTPConnection, HTTPException
import json
from pathlib import Path
import subprocess
import sys
from threading import Barrier, Event, Thread
from time import perf_counter, sleep

DIGESTS = {
    "G2": "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1",
    "G3": "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35",
}
STAGGER_S = 0.05
TIMEOUT_S = 35


@dataclass(frozen=True)
class Server:
    port: int
    pid: int | None = None
    container: str | None = None


def measure(port, families, frames, tree_build=None):
    start_together = Barrier(len(families))

    def verify(index, family):
        conn = HTTPConnection("127.0.0.1", port, timeout=TIMEOUT_S)
        start_together.wait()
        # Give the submissions a consistent order while they overlap.
        sleep(index * STAGGER_S)
        start = perf_counter()
        building_at_start = tree_build is not None and not tree_build.done()
        try:
            conn.request("POST", f"/verify/{DIGESTS[family]}", frames[family])
            response = conn.getresponse()
            outcome = "valid" if response.status == 200 and response.read(9) == b"valid\n" else f"unexpected HTTP {response.status}"
        except (OSError, HTTPException) as error:
            outcome = type(error).__name__
        finally:
            conn.close()
        elapsed = perf_counter() - start
        result = {"family": family, "seconds": round(elapsed, 3), "outcome": outcome}
        if tree_build is not None:
            result["started_while_building"] = building_at_start
            result["within_deadline"] = elapsed < TIMEOUT_S
        return result

    with ThreadPoolExecutor(max_workers=len(families)) as clients:
        jobs = [clients.submit(verify, index, family) for index, family in enumerate(families)]
        return [job.result() for job in jobs]


def tree(port, keys, body_sent):
    conn = HTTPConnection("127.0.0.1", port, timeout=60)
    start = perf_counter()
    try:
        conn.request("POST", "/crl-tree", keys)
        body_sent.set()
        response = conn.getresponse()
        body = response.read(33)
        outcome = "built" if response.status == 200 and len(body) == 32 and any(body) else f"unexpected HTTP {response.status}"
    except (OSError, HTTPException) as error:
        outcome = type(error).__name__
    finally:
        body_sent.set()
        conn.close()
    return {"seconds": round(perf_counter() - start, 3), "outcome": outcome}


def with_tree(verifier, builder, families, frames, keys):
    assert verifier.port != builder.port
    pids = {"proof": verifier.pid, "crl_tree": builder.pid} if verifier.pid is not None else {}
    peaks = dict.fromkeys(pids.values(), 0)
    done = Event()

    def sample_memory():
        while not done.is_set():
            rows = subprocess.check_output(["ps", "-axo", "pid=,ppid=,rss="], text=True)
            usage = dict.fromkeys(peaks, 0)
            for pid, parent, rss in (map(int, row.split()) for row in rows.splitlines()):
                owner = pid if pid in usage else parent
                if owner in usage:
                    usage[owner] += rss
            for pid, rss in usage.items():
                peaks[pid] = max(peaks[pid], rss)
            done.wait(0.05)

    sampler = Thread(target=sample_memory) if pids else None
    if sampler is not None:
        sampler.start()
    try:
        cold = measure(verifier.port, ["G3"], frames)[0]
        warm = measure(verifier.port, ["G3"], frames)[0]
        with ThreadPoolExecutor(max_workers=1) as client:
            body_sent = Event()
            building = client.submit(tree, builder.port, keys, body_sent)
            if not body_sent.wait(10):
                raise RuntimeError("The CRL tree request body was not sent")
            sleep(0.2)
            proofs = measure(verifier.port, families, frames, building)
            build = building.result()
    finally:
        done.set()
        if sampler is not None:
            sampler.join()
    result = {"cold_proof": cold, "warm_proof": warm, "tree": build, "requests": proofs}
    if sampler is not None:
        result["peak_rss_mib"] = {name: round(peaks[pid] / 1024, 1) for name, pid in pids.items()}
    if verifier.container:
        result["cgroup_peak_mib"] = {"proof": cgroup_peak_mib(verifier), "crl_tree": cgroup_peak_mib(builder)}
    return result


def cgroup_peak_mib(server):
    peak = subprocess.check_output(["docker", "exec", server.container, "cat", "/sys/fs/cgroup/memory.peak"], text=True)
    return round(int(peak) / 1024**2, 1)


def local_port(text):
    port = int(text)
    if not 1 <= port <= 65535 or port == 61161:
        raise RuntimeError("The test server returned an invalid port")
    return port


@contextmanager
def native_server(args):
    server = Path(__file__).resolve().parent.parent / "container-verify.py"
    command = [sys.executable, "-I", server, "--listen", "127.0.0.1", "--port", "0",
               "--verifier", args.verifier.resolve(), "--keys", args.artifacts / "vk"]
    if args.tree_builder:
        command += ["--tree-builder", args.tree_builder.resolve()]
    with subprocess.Popen(command, stdout=subprocess.PIPE, text=True) as process:
        try:
            yield Server(local_port(process.stdout.readline()), pid=process.pid)
        finally:
            process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


@contextmanager
def docker_server(image):
    container = subprocess.check_output(["docker", "run", "-d", "--pull=never", "--cpus", "1", "--memory", "2g",
                                         "--publish", "127.0.0.1::8080", image], text=True).strip()
    try:
        address = subprocess.check_output(["docker", "port", container, "8080/tcp"], text=True).strip()
        port = local_port(address.removeprefix("127.0.0.1:"))
        for _ in range(50):
            conn = HTTPConnection("127.0.0.1", port, timeout=1)
            try:
                conn.request("GET", "/health")
                if conn.getresponse().status == 200:
                    break
            except (OSError, HTTPException):
                pass
            finally:
                conn.close()
            sleep(0.2)
        else:
            raise RuntimeError("The test Container did not become ready")
        yield Server(port, container=container)
    finally:
        subprocess.run(["docker", "rm", "-f", container], stdout=subprocess.DEVNULL, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifacts", type=Path, help="The output directory of rebuild-keys.sh")
    parser.add_argument("concurrency", type=int, nargs="+")
    server = parser.add_mutually_exclusive_group(required=True)
    server.add_argument("--verifier", type=Path)
    server.add_argument("--image", help="A locally built image, run with 1 vCPU and 2 GiB")
    parser.add_argument("--tree-builder", type=Path)
    parser.add_argument("--tree-keys", type=Path, help="The request body generated by container-capacity-fixture.ts")
    args = parser.parse_args()
    if any(count < 2 or count > 8 for count in args.concurrency):
        parser.error("each batch must use two through eight requests")
    if args.verifier and bool(args.tree_builder) != bool(args.tree_keys):
        parser.error("native tree measurements require both --tree-builder and --tree-keys")
    frames = {
        family: (args.artifacts / bits / "empty" / "card.proof").read_bytes()
                + (args.artifacts / bits / "empty" / "expected.bin").read_bytes()
        for family, bits in (("G2", "2048"), ("G3", "4096"))
    }
    tree_keys = args.tree_keys.read_bytes() if args.tree_keys else None
    start = docker_server if args.image else native_server
    settings = args.image if args.image else args
    for count in args.concurrency:
        patterns = ("grouped", "alternating") if count == 4 else ("alternating",)
        for pattern in (("tree",) if tree_keys is not None else patterns):
            families = ["G2" if index % 2 == 0 else "G3" for index in range(count)]
            if pattern == "grouped":
                families.sort()
            if pattern == "tree":
                families = ["G3"] * (count - 1) + ["G2"]
            with start(settings) as verifier:
                if tree_keys is None:
                    result = {"requests": measure(verifier.port, families, frames)}
                    if verifier.container:
                        result["cgroup_peak_mib"] = cgroup_peak_mib(verifier)
                else:
                    with start(settings) as builder:
                        result = with_tree(verifier, builder, families, frames, tree_keys)
                print(json.dumps({"pattern": pattern, **result}), flush=True)
                if tree_keys is not None and (
                    result["tree"]["outcome"] != "built"
                    or any(result[key]["outcome"] != "valid" for key in ("cold_proof", "warm_proof"))
                    or not all(proof["outcome"] == "valid" and proof["within_deadline"] and proof["started_while_building"]
                               for proof in result["requests"])
                ):
                    raise SystemExit("The tree and the overlapping proofs must all succeed within their deadlines")


if __name__ == "__main__":
    main()
