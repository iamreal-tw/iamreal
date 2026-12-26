"""Private HTTP transport for proof verification and revocation tree building."""

import argparse
from contextlib import suppress
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import signal
from socketserver import TCPServer
import struct
import subprocess
import sys
from threading import Timer
from time import monotonic, time_ns

# spec/proof-verification.md. Each entry is (proof bytes, public input count).
CIRCUITS = {
    "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1": (112459, 23),
    "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35": (113003, 40),
}


# After an idle stop, loading a key can take about a minute.
# WARM_TIMEOUT_MS in worker/src/proof-container.ts must stay above this.
KEY_LOAD_TIMEOUT_SECONDS = 120


class Verifier:
    def __init__(self, command, keys, verdict_timeout, threads, report_errors):
        self.command = command
        self.keys = keys
        self.verdict_timeout = verdict_timeout
        self.threads = str(threads)
        self.report_errors = report_errors
        self.child = None
        self.digest = None

    def close(self):
        child = self.child
        self.child = None
        self.digest = None
        if child is not None:
            child.kill()
            child.wait()
            with suppress(BrokenPipeError):
                child.stdin.close()
            child.stdout.close()

    def exchange(self, timeout, expected, key_state, frame=None):
        child = self.child
        started = monotonic()
        stage = "key load" if frame is None else "writing frame"
        timer_sent_kill = False

        def kill_stalled_child():
            nonlocal timer_sent_kill
            if child.poll() is None:
                timer_sent_kill = True
                child.kill()

        # Cover the pipe write as well as the response. Killing a stalled process
        # breaks both pipes and lets the next request start with a clean process.
        timer = Timer(timeout, kill_stalled_child)
        timer.start()
        try:
            if frame is not None:
                child.stdin.write(frame)
                child.stdin.flush()
                stage = "waiting for verdict"
            reply = child.stdout.readline(9)
            if reply in expected:
                return reply
            outcome = "EOF" if not reply else "unexpected response"
        except OSError as error:
            outcome = type(error).__name__
        finally:
            timer.cancel()
            timer.join()
        if timer_sent_kill:
            child.wait()
        raise OSError(
            f"spartan-verify {stage}: {outcome}; key={key_state} pid={child.pid} "
            f"timer_sent_kill={timer_sent_kill} exit={child.poll()} elapsed={monotonic() - started:.3f}s"
        )

    def warm(self, digest, timing):
        proof_bytes, input_count = CIRCUITS[digest]
        key_state = "reused"
        key_load_ms = 0
        try:
            if self.child is None or self.digest != digest or self.child.poll() is not None:
                timing["cold"] = True
                if self.digest is None:
                    key_state = "started"
                else:
                    key_state = "restarted" if self.digest == digest else "switched"
                # Two loaded keys can exceed the memory budget. Reap the old
                # verifier before loading the requested key.
                self.close()
                load_started = monotonic() if timing["detailed"] else 0
                self.child = subprocess.Popen(
                    [self.command, self.keys / (digest + ".vk"), digest,
                     str(proof_bytes), str(input_count)],
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL,
                    env=dict(os.environ, RAYON_NUM_THREADS=self.threads),
                )
                began = monotonic()
                self.exchange(KEY_LOAD_TIMEOUT_SECONDS, (b"ready\n",), key_state)
                self.digest = digest
                if timing["detailed"]:
                    key_load_ms = round((monotonic() - load_started) * 1_000)
                if self.report_errors:
                    print(f"Local verifier: key load ready; key={key_state} digest={digest} "
                          f"pid={self.child.pid} elapsed={monotonic() - began:.3f}s", file=sys.stderr, flush=True)
            if timing["detailed"]:
                timing.update(key_loaded=key_state != "reused", key_load_ms=key_load_ms)
            return key_state
        except OSError:
            self.close()
            raise

    def verify(self, digest, body, timing):
        key_state = self.warm(digest, timing)
        proof_bytes, input_count = CIRCUITS[digest]
        try:
            frame = struct.pack(">II", proof_bytes, input_count) + body
            verify_started = monotonic() if timing["detailed"] else 0
            verdict = self.exchange(self.verdict_timeout, (b"valid\n", b"invalid\n"), key_state, frame)
            if timing["detailed"]:
                timing["verify_ms"] = round((monotonic() - verify_started) * 1_000)
            return verdict
        except OSError:
            self.close()
            raise


KEY_BYTES = 20
MAX_TREE_BYTES = 32 * 1024 * 1024
# G2's tree took up to 36 s on one vCPU.
TREE_TIMEOUT_SECONDS = 100


class ProofServer(HTTPServer):
    def server_bind(self):
        # This private listener binds a numeric address and needs no reverse DNS.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]

    def get_request(self):
        connection = super().get_request()
        if self.report_request_timing:
            self.accepted_ms = time_ns() // 1_000_000
        return connection


class ProofHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(10)
        super().setup()

    def log_message(self, _format, *_args):
        # Requests carry proof and public input bytes. Keep access logs out of
        # the verifier, including for malformed and failed requests.
        pass

    def trace(self, phase, **details):
        if self.request_timing is not None:
            event = dict(phase=phase, atMs=time_ns() // 1_000_000, **self.request_timing, **details)
            print(f"app-backend timing {json.dumps(event, separators=(',', ':'))}", file=sys.stderr, flush=True)

    def handle_one_request(self):
        self.request_timing = None
        self.timing_status = None
        try:
            super().handle_one_request()
        finally:
            if self.request_timing is not None:
                self.trace("python_finished", status=self.timing_status,
                           serviceMs=round((monotonic() - self.timing_started) * 1_000, 2))

    def parse_request(self):
        parsed = super().parse_request()
        if parsed and self.server.report_request_timing:
            identifier = self.headers.get("x-iamreal-test-container-id", "")
            dispatched = self.headers.get("x-iamreal-test-dispatched-ms", "")
            # Only diagnostic numbers and an operation name are logged. The
            # difference includes loopback delivery and time in the accept queue.
            self.request_timing = dict(
                containerId=identifier if identifier.isascii() and identifier.isdecimal() and len(identifier) <= 12 else None,
                operation="tree" if self.path == "/crl-tree" else "proof" if self.path.startswith("/verify/") else "other",
            )
            self.timing_started = monotonic()
            accepted = self.server.accepted_ms
            self.trace("python_received", acceptedAtMs=accepted,
                       dispatchToAcceptMs=accepted - int(dispatched) if dispatched.isascii() and dispatched.isdecimal() and len(dispatched) <= 15 else None)
        return parsed

    def reply(self, status, body=b"", timing=None):
        self.timing_status = status
        self.send_response(status)
        if status != 204:
            self.send_header("Content-Length", str(len(body)))
        if timing and timing.get("cold"):
            self.send_header("X-Iamreal-Verifier-Cold", "1")
        if timing and "key_loaded" in timing:
            value = f"{int(timing['key_loaded'])},{timing['key_load_ms']}"
            if "verify_ms" in timing:
                value += f",{timing['verify_ms']}"
            self.send_header("X-Iamreal-Verifier-Timing", value)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.reply(200 if self.path == "/health" else 404)

    def do_POST(self):
        if self.path == "/crl-tree":
            self.build_tree()
            return
        path = self.path.split("/")
        if len(path) != 3 or path[1] not in ("verify", "warm") or path[2] not in CIRCUITS:
            self.reply(404)
            return
        digest = path[2]
        if path[1] == "warm":
            if (self.headers.get_all("Content-Length") not in (None, ["0"])
                    or self.headers.get("Transfer-Encoding") is not None):
                self.reply(400)
                return
            timing = {"detailed": False}
            try:
                self.server.verifier.warm(digest, timing)
            except OSError:
                self.reply(503, timing=timing)
                return
            self.reply(204, timing=timing)
            return
        proof_bytes, input_count = CIRCUITS[digest]
        expected = proof_bytes + 32 * input_count
        if (self.headers.get_all("Content-Length") != [str(expected)]
                or self.headers.get("Transfer-Encoding") is not None):
            self.reply(400)
            return
        body = self.rfile.read(expected)
        if len(body) != expected:
            self.reply(400)
            return
        self.trace("python_body")
        timing = {"detailed": self.headers.get_all("X-Iamreal-Submit-Timing") == ["1"]}
        try:
            verdict = self.server.verifier.verify(digest, body, timing)
        except OSError as error:
            if self.server.verifier.report_errors:
                print(f"Local verifier: {error}", file=sys.stderr, flush=True)
            self.reply(503, timing=timing)
            return
        self.reply(200, verdict, timing)


    def build_tree(self):
        lengths = self.headers.get_all("Content-Length")
        if (not lengths or len(lengths) != 1
                or not lengths[0].isascii() or not lengths[0].isdecimal()
                or len(lengths[0]) > len(str(MAX_TREE_BYTES))
                or self.headers.get("Transfer-Encoding") is not None):
            self.reply(400)
            return
        size = int(lengths[0])
        if size > MAX_TREE_BYTES or size % KEY_BYTES:
            self.reply(400)
            return
        keys = self.rfile.read(size)
        if len(keys) != size:
            self.reply(400)
            return
        self.trace("python_body")
        try:
            result = subprocess.run(
                [self.server.tree_builder], input=keys, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, timeout=TREE_TIMEOUT_SECONDS, check=True,
            )
        except (OSError, subprocess.SubprocessError):
            self.reply(503)
            return
        if len(result.stdout) != 32:
            self.reply(503)
            return
        self.reply(200, result.stdout)


def stop(_signal, _frame):
    raise SystemExit(0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--listen", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--verifier", default="/usr/local/bin/spartan-verify")
    parser.add_argument("--keys", type=Path, default=Path("/app/vk"))
    parser.add_argument("--tree-builder", default="/usr/local/bin/iamreal-crl-root")
    parser.add_argument("--verdict-timeout", type=int, default=10)
    parser.add_argument("--verifier-threads", type=int, default=1)
    parser.add_argument("--report-verifier-errors", action="store_true")
    parser.add_argument("--report-request-timing", action="store_true")
    args = parser.parse_args()
    if args.verdict_timeout < 1:
        parser.error("--verdict-timeout must be positive")
    if args.verifier_threads < 1:
        parser.error("--verifier-threads must be positive")
    signal.signal(signal.SIGTERM, stop)
    # HTTPServer serializes warm-process requests, including key changes.
    with ProofServer((args.listen, args.port), ProofHandler) as server:
        server.verifier = Verifier(args.verifier, args.keys, args.verdict_timeout, args.verifier_threads,
                                   args.report_verifier_errors)
        server.tree_builder = args.tree_builder
        server.report_request_timing = args.report_request_timing
        try:
            print(server.server_port, flush=True)
            server.serve_forever()
        finally:
            server.verifier.close()


if __name__ == "__main__":
    main()
