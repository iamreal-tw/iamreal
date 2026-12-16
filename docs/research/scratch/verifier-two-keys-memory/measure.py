"""Run inside one fresh Docker cgroup, with a piped stdin and both keys in /app/vk."""

from contextlib import ExitStack
import ctypes
import json
import os
from pathlib import Path
import selectors
import struct
import subprocess
import sys
import threading
import time


CGROUP = Path("/sys/fs/cgroup")
STATUS_FIELDS = ("VmHWM", "VmRSS", "RssAnon", "RssFile")
KEYS = {
    "G2": ("0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1", ""),
    "G3": ("fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35", "g3-"),
}
VERIFY = "/usr/local/bin/spartan-verify"
VECTORS = Path("/measure/vectors")
LOAD_TIMEOUT_SECONDS = 360


def counters(path):
    return {key: int(value) for key, value in
            (line.split() for line in path.read_text().splitlines())}


def number(name):
    path = CGROUP / name
    return int(path.read_text()) if path.exists() else None


def proc_status(pid):
    status = {}
    try:
        lines = Path(f"/proc/{pid}/status").read_text().splitlines()
    except (FileNotFoundError, ProcessLookupError):
        return status
    for line in lines:
        name, _, value = line.partition(":")
        if name in STATUS_FIELDS:
            status[name] = int(value.split()[0]) * 1024
    return status


def key_path(digest):
    return Path("/app/vk") / f"{digest}.vk"


def cold_cache(path):
    """Evict this experiment's key file and count its resident pages without reading it."""
    libc = ctypes.CDLL(None, use_errno=True)
    libc.mmap.argtypes = (ctypes.c_void_p, ctypes.c_size_t, ctypes.c_int, ctypes.c_int,
                          ctypes.c_int, ctypes.c_long)
    libc.mmap.restype = ctypes.c_void_p
    libc.mincore.argtypes = (ctypes.c_void_p, ctypes.c_size_t, ctypes.c_void_p)
    libc.munmap.argtypes = (ctypes.c_void_p, ctypes.c_size_t)
    with path.open("rb") as key:
        fd = key.fileno()
        size = os.fstat(fd).st_size
        os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
        length = (size + os.sysconf("SC_PAGE_SIZE") - 1) // os.sysconf("SC_PAGE_SIZE")
        pages = (ctypes.c_ubyte * length)()
        address = libc.mmap(None, size, 1, 2, fd, 0)  # PROT_READ, MAP_PRIVATE
        if address == ctypes.c_void_p(-1).value:
            raise OSError(ctypes.get_errno(), "mmap")
        try:
            if libc.mincore(address, size, pages):
                raise OSError(ctypes.get_errno(), "mincore")
        finally:
            libc.munmap(address, size)
        return {"bytes": size, "pages": length, "resident_pages": sum(x & 1 for x in pages)}


class Sampler:
    def __init__(self, children):
        self.children = children
        self.phases = {}
        self.phase = "baseline"
        self.previous_at = None
        self.lock = threading.Lock()
        self.stop = threading.Event()

    def sample(self):
        row = {"t": time.monotonic(), "current": number("memory.current")}
        row["proc"] = {name: proc_status(child.pid) for name, child in list(self.children.items())}
        return row

    def loop(self):
        while not self.stop.wait(0.01):
            with self.lock:
                self.record()

    def record(self):
        row = self.sample()
        phase = self.phases.setdefault(self.phase, {
            "peak_current": 0, "peak_children_rss_anon": 0,
            "samples": 0, "max_gap_s": 0, "proc_max": {},
        })
        phase["peak_current"] = max(phase["peak_current"], row["current"])
        child_anon = sum(status.get("RssAnon", 0) for status in row["proc"].values())
        phase["peak_children_rss_anon"] = max(phase["peak_children_rss_anon"], child_anon)
        phase["samples"] += 1
        if self.previous_at is not None:
            phase["max_gap_s"] = max(phase["max_gap_s"], row["t"] - self.previous_at)
        self.previous_at = row["t"]
        for name, status in row["proc"].items():
            peak = phase["proc_max"].setdefault(name, {})
            for field, value in status.items():
                peak[field] = max(value, peak.get(field, 0))

    def boundary(self):
        row = self.sample()
        stat = counters(CGROUP / "memory.stat")
        row.update(
            peak=number("memory.peak"),
            swap=number("memory.swap.current"),
            events=counters(CGROUP / "memory.events"),
            anon=stat["anon"], file=stat["file"],
        )
        return row

    def change_phase(self, phase):
        with self.lock:
            self.record()
            self.phase = phase
            self.previous_at = None
            self.record()


def receive(children, names, reply, deadline):
    with selectors.DefaultSelector() as pending:
        for name in names:
            pending.register(children[name].stdout, selectors.EVENT_READ, name)
        while pending.get_map():
            remaining = deadline - time.monotonic()
            events = pending.select(max(0, remaining))
            if not events:
                raise TimeoutError(f"waiting for {reply!r} from {names}")
            for key, _ in events:
                actual = key.fileobj.readline()
                if actual != reply:
                    raise RuntimeError(f"{key.data}: expected {reply!r}, got {actual!r}")
                pending.unregister(key.fileobj)
                yield key.data, time.monotonic()


def run():
    result = {"load_s": {}, "verify_s": {}, "boundaries": {},
              "machine": os.uname().machine, "kernel": os.uname().release,
              "limit": number("memory.max"), "swap_limit": number("memory.swap.max"),
              "load_timeout_s": LOAD_TIMEOUT_SECONDS,
              "cpu_max": (CGROUP / "cpu.max").read_text().strip()}
    result["cache"] = {name: cold_cache(key_path(digest)) for name, (digest, _) in KEYS.items()}
    children = {}
    frames = {}
    commands = {}
    for name, (digest, prefix) in KEYS.items():
        proof = (VECTORS / f"{prefix}valid.proof").read_bytes()
        values = (VECTORS / f"{prefix}public-inputs.bin").read_bytes()
        if len(values) % 32:
            raise ValueError(f"{name}: public inputs must be 32-byte elements")
        count = len(values) // 32
        frames[name] = struct.pack(">II", len(proof), count) + proof + values
        commands[name] = [VERIFY, key_path(digest), digest, str(len(proof)), str(count)]

    sampler = Sampler(children)
    monitor = threading.Thread(target=sampler.loop)
    monitor.start()
    with ExitStack() as cleanup:
        try:
            result["boundaries"]["baseline"] = sampler.boundary()
            sampler.change_phase("load")
            starts = {}
            for name, command in commands.items():
                starts[name] = time.monotonic()
                child = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         bufsize=0)
                children[name] = child
                cleanup.callback(child.stdout.close)
                cleanup.callback(child.stdin.close)
                cleanup.callback(reap, child)
            deadline = max(starts.values()) + LOAD_TIMEOUT_SECONDS
            for name, ended in receive(children, tuple(children), b"ready\n", deadline):
                result["load_s"][name] = round(ended - starts[name], 4)
            result["boundaries"]["load"] = sampler.boundary()
            sampler.change_phase("ready")
            time.sleep(0.5)
            result["boundaries"]["ready"] = sampler.boundary()
            for name, frame in frames.items():
                phase = f"verify_{name}"
                sampler.change_phase(phase)
                started = time.monotonic()
                child = children[name]
                # Cover the pipe write as well as receipt of the verdict.
                timer = threading.Timer(90, child.kill)
                timer.start()
                try:
                    with open(child.stdin.fileno(), "wb", closefd=False) as pipe:
                        pipe.write(frame)
                    ended = dict(receive(children, (name,), b"valid\n", started + 90))[name]
                finally:
                    timer.cancel()
                    timer.join()
                result["verify_s"][name] = round(ended - started, 4)
                result["boundaries"][phase] = sampler.boundary()
            sampler.change_phase("idle")
            time.sleep(0.5)
            idle = result["boundaries"]["idle"] = sampler.boundary()
            if idle["events"]["oom_kill"] or any(child.poll() is not None for child in children.values()):
                raise RuntimeError("verifier exited before the end of the idle period")
            result["outcome"] = "valid"
        except (OSError, RuntimeError, TimeoutError) as exc:
            result["outcome"] = str(exc)
            result["boundaries"]["failure"] = sampler.boundary()
        finally:
            sampler.stop.set()
            monitor.join()
            result["phases"] = sampler.phases
            result["child_exit_before_cleanup"] = {name: child.poll() for name, child in children.items()}
    print(json.dumps(result), flush=True)
    return result["outcome"] == "valid"


def reap(child):
    if child.poll() is None:
        child.kill()
    child.wait()


if __name__ == "__main__":
    sys.exit(0 if run() else 1)
