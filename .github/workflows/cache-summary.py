"""Time consecutive cache restores, including runner step transitions."""

import json
import os
import re
import sys
import time
from pathlib import Path

# The first invocation starts the clock. Each subsequent one closes the
# preceding interval and starts the next, even for a skipped native key.
clock = Path(os.environ["RUNNER_TEMP"]) / "cache-start"
if len(sys.argv) == 2:
    elapsed = time.monotonic() - float(clock.read_text())
    step = json.loads(os.environ["RESTORE"])
    outputs = step.get("outputs", {})
    result = step["outcome"]
    if result == "success":
        result = "hit" if outputs.get("cache-hit") == "true" else "miss"
    duration = "n/a" if result == "skipped" else f"{elapsed:.3f} s"
    # Only the standalone restore action exports the primary key.
    key = outputs.get("cache-primary-key") or os.environ.get("KEY", "")
    if not re.fullmatch(r"[a-zA-Z0-9._-]+", key):
        key = "n/a"
    line = f"- `{sys.argv[1]}` **{result}** ({duration}) `{key}`"
    print(line)
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        print(line, file=summary)
clock.write_text(str(time.monotonic()))
