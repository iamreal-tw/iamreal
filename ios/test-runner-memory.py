"""Record macOS VM counters and process memory while a CI test command runs."""

import argparse
import json
from pathlib import Path
import re
import subprocess
import threading
from time import monotonic, time_ns


INTERVAL_SECONDS = 2
PROCESS_NAMES = {
    "IamrealApp", "spartan-verify", "iamreal-crl-root", "node", "workerd",
    "Python", "python3", "xcodebuild", "Simulator", "SimulatorTrampoline",
    "launchd_sim", "simctl",
}


def now_ms():
    return time_ns() // 1_000_000


def read(command, timeout=2):
    try:
        result = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
        return (result.stdout, None) if result.returncode == 0 else ("", "exit " + str(result.returncode))
    except subprocess.TimeoutExpired:
        return "", "timeout"
    except OSError as error:
        return "", type(error).__name__


def host_memory(record):
    at = now_ms()
    vm, error = read(["/usr/bin/vm_stat"])
    page_size = re.search(r"page size of (\d+) bytes", vm)
    fields = {name.strip('"'): int(value) for name, value in re.findall(r"^([^:\n]+):\s+(\d+)\.$", vm, re.M)}
    record("vm_stat", at, pageSizeBytes=int(page_size[1]) if page_size else None, pages=fields, error=error)
    at = now_ms()
    swap, error = read(["/usr/sbin/sysctl", "-n", "vm.swapusage"])
    record("swap", at, usage=swap.strip(), error=error)


def interesting(name):
    return name in PROCESS_NAMES or name.startswith(("python3.", "com.apple.CoreSim", "CoreSimulator"))


def process_memory(record):
    at = now_ms()
    output, error = read(["/bin/ps", "-axo", "pid=,ppid=,rss=,comm="], timeout=4)
    processes = []
    for line in output.splitlines():
        columns = re.fullmatch(r"\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*", line)
        if columns:
            pid, parent, rss, path = columns.groups()
            name = Path(path).name
            if interesting(name):
                processes.append(dict(pid=int(pid), parent=int(parent), name=name, rssKiB=int(rss)))
    record("rss", at, processes=processes, error=error)
    if error is None and processes:
        return

    # top's MEM column is physical footprint, whereas ps reports resident size.
    at = now_ms()
    output, fallback_error = read(["/usr/bin/top", "-l", "1", "-o", "mem", "-n", "15", "-stats", "pid,command,mem"], timeout=4)
    processes = []
    for line in output.splitlines():
        columns = re.fullmatch(r"\s*(\d+)\s+(\S+)\s+(\S+)\s*", line)
        if columns:
            pid, name, footprint = columns.groups()
            if interesting(name) or any(candidate.startswith(name) for candidate in PROCESS_NAMES):
                processes.append(dict(pid=int(pid), name=name, footprint=footprint))
    record("top", at, processes=processes, error=fallback_error)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if not args.command:
        parser.error("a test command is required")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    stop = threading.Event()
    lock = threading.Lock()
    with args.output.open("w", buffering=1) as trace:
        def record(kind, at, **details):
            item = dict(kind=kind, atMs=at, finishedAtMs=now_ms(), **details)
            with lock:
                print(json.dumps(item, separators=(",", ":")), file=trace)

        def sample(collect):
            while not stop.is_set():
                began = monotonic()
                collect(record)
                stop.wait(max(0, INTERVAL_SECONDS - (monotonic() - began)))

        threads = [threading.Thread(target=sample, args=(collect,)) for collect in (host_memory, process_memory)]
        for thread in threads:
            thread.start()
        try:
            status = subprocess.run(args.command).returncode
        finally:
            stop.set()
            for thread in threads:
                thread.join()
    return status if status >= 0 else 128 - status


if __name__ == "__main__":
    raise SystemExit(main())
