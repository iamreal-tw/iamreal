"""Compare verifier lifetimes inside the iOS test harness."""

from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import sys
from time import monotonic, time_ns


def main():
    lifetime = sys.argv.pop(1)
    if lifetime not in ("resident", "per-request"):
        raise SystemExit("expected resident or per-request verifier lifetime")
    server_path = Path(__file__).resolve().parents[1] / "container-verify.py"
    spec = spec_from_file_location("container_verify", server_path)
    server = module_from_spec(spec)
    spec.loader.exec_module(server)

    class IOSVerifier(server.Verifier):
        def verify(self, digest, body):
            try:
                return super().verify(digest, body)
            finally:
                if lifetime == "per-request":
                    self.close()

        def exchange(self, timeout, expected, key_state, frame=None):
            if frame is None:
                return super().exchange(timeout, expected, key_state)
            started = monotonic()
            pid = self.child.pid
            outcome = "error"
            try:
                verdict = super().exchange(timeout, expected, key_state, frame)
                outcome = verdict.decode("ascii").strip()
                return verdict
            finally:
                event = dict(atMs=time_ns() // 1_000_000, pid=pid, outcome=outcome,
                             elapsedMs=round((monotonic() - started) * 1000, 2))
                print("ios verifier verdict " + json.dumps(event, separators=(",", ":")),
                      file=sys.stderr, flush=True)

    # Use the existing HTTP server, frame exchange, and timeouts in this test process.
    server.Verifier = IOSVerifier
    server.main()


if __name__ == "__main__":
    main()
