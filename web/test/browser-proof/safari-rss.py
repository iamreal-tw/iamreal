"""Sample Safari and its WebKit helpers, including reused XPC processes."""

import ctypes
import re
import subprocess
import time

# From XNU's bsd/sys/proc_info.h: two coalition IDs and three reserved words.
PROC_PIDCOALITIONINFO = 20
proc_pidinfo = ctypes.CDLL("/usr/lib/libSystem.B.dylib").proc_pidinfo
proc_pidinfo.argtypes = [
    ctypes.c_int, ctypes.c_int, ctypes.c_uint64, ctypes.c_void_p, ctypes.c_int,
]
webkit = re.compile(r"/com\.apple\.WebKit\.(WebContent|Networking|GPU)([.-]|$)")


def resource_coalition(pid):
    info = (ctypes.c_uint64 * 5)()
    size = ctypes.sizeof(info)
    if proc_pidinfo(int(pid), PROC_PIDCOALITIONINFO, 0, ctypes.byref(info), size) == size:
        return info[0]
    return 0


def sample():
    rows = subprocess.check_output(["ps", "-x", "-o", "pid=,rss=,comm="], text=True)
    processes = [line.split(maxsplit=2) for line in rows.splitlines()]
    safari = {
        resource_coalition(pid): int(rss) for pid, rss, executable in processes
        if executable.endswith("/Safari.app/Contents/MacOS/Safari")
    }
    if 0 in safari:
        raise RuntimeError("Could not read Safari's resource coalition")

    with_web_content = set()
    for pid, rss, executable in processes:
        match = webkit.search(executable)
        if not match:
            continue
        coalition = resource_coalition(pid)
        if coalition not in safari:
            continue
        safari[coalition] += int(rss)
        if match[1] == "WebContent":
            with_web_content.add(coalition)
    return sum(safari[coalition] for coalition in with_web_content)


while True:
    start = time.monotonic()
    rss = sample()
    if rss:
        print(rss, flush=True)
    time.sleep(max(0, 0.1 - (time.monotonic() - start)))
