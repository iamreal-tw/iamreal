"""Private HTTP transport for proof verification and revocation tree building."""

import argparse
from contextlib import suppress
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import signal
from socketserver import TCPServer
import struct
import subprocess
import sys
from threading import Timer
from time import monotonic

# spec/proof-verification.md. Each entry is (proof bytes, public input count).
CIRCUITS = {
    "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1": (112459, 23),
    "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35": (113003, 40),
}


class Verifier:
    def __init__(self, command, keys, verdict_timeout, threads, retry_budget=None):
        self.command = command
        self.keys = keys
        self.verdict_timeout = verdict_timeout
        self.threads = str(threads)
        self.retry_budget = retry_budget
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

    def exchange(self, timeout, deadline, frame=None):
        child = self.child
        stage = "key load" if frame is None else "verdict"
        if deadline is not None:
            timeout = min(timeout, deadline - monotonic())
            if timeout <= 0:
                raise TimeoutError(f"spartan-verify {stage} has no time left")
        # Cover the pipe write as well as the response. Killing a stalled process
        # breaks both pipes and lets the next attempt start with a clean process.
        timed_out = False

        def stop_stalled_child():
            nonlocal timed_out
            timed_out = True
            child.kill()

        timer = Timer(timeout, stop_stalled_child)
        timer.start()
        try:
            if frame is not None:
                child.stdin.write(frame)
                child.stdin.flush()
            reply = child.stdout.readline(9)
        except OSError:
            if not timed_out:
                raise
            reply = b""
        finally:
            timer.cancel()
            timer.join()
        if timed_out:
            raise TimeoutError(f"spartan-verify {stage} timed out")
        return reply

    def verify(self, digest, body):
        # The iOS runner may retry the read-only operation after a lost verdict.
        # Both attempts, including reloading the key, share one deadline.
        deadline = monotonic() + self.retry_budget if self.retry_budget is not None else None
        attempts = 1 if deadline is None else 2
        for attempt in range(attempts):
            try:
                return self.verify_once(digest, body, deadline)
            except OSError as error:
                self.close()
                if attempt + 1 == attempts or monotonic() >= deadline:
                    raise
                print(f"Local verifier: {error}; restarting once", file=sys.stderr, flush=True)

    def verify_once(self, digest, body, deadline):
        proof_bytes, input_count = CIRCUITS[digest]
        if self.child is None or self.digest != digest or self.child.poll() is not None:
            # Two loaded keys can exceed the memory budget. Reap the old
            # verifier before loading the requested key.
            self.close()
            self.child = subprocess.Popen(
                [self.command, self.keys / (digest + ".vk"), digest,
                 str(proof_bytes), str(input_count)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                env=dict(os.environ, RAYON_NUM_THREADS=self.threads),
            )
            if self.exchange(20, deadline) != b"ready\n":
                raise OSError("spartan-verify failed to load the key")
            self.digest = digest
        frame = struct.pack(">II", proof_bytes, input_count) + body
        verdict = self.exchange(self.verdict_timeout, deadline, frame)
        if verdict not in (b"valid\n", b"invalid\n"):
            raise OSError("spartan-verify returned no verdict")
        return verdict


KEY_BYTES = 20
MAX_TREE_BYTES = 32 * 1024 * 1024
TREE_TIMEOUT_SECONDS = 40


class ProofServer(HTTPServer):
    def server_bind(self):
        # This private listener binds a numeric address and needs no reverse DNS.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


class ProofHandler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(10)
        super().setup()

    def log_message(self, _format, *_args):
        # Requests carry proof and public input bytes. Keep access logs out of
        # the verifier, including for malformed and failed requests.
        pass

    def reply(self, status, body=b""):
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.reply(200 if self.path == "/health" else 404)

    def do_POST(self):
        if self.path == "/crl-tree":
            self.build_tree()
            return
        path = self.path.split("/")
        if len(path) != 3 or path[1] != "verify" or path[2] not in CIRCUITS:
            self.reply(404)
            return
        digest = path[2]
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
        try:
            verdict = self.server.verifier.verify(digest, body)
        except OSError as error:
            if self.server.report_verifier_errors:
                print(f"Local verifier: {error}", file=sys.stderr, flush=True)
            self.reply(503)
            return
        self.reply(200, verdict)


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
    parser.add_argument("--local-verifier-retry-budget", type=int)
    parser.add_argument("--report-verifier-errors", action="store_true")
    args = parser.parse_args()
    if args.verdict_timeout < 1:
        parser.error("--verdict-timeout must be positive")
    if args.verifier_threads < 1:
        parser.error("--verifier-threads must be positive")
    if args.local_verifier_retry_budget is not None and args.local_verifier_retry_budget <= args.verdict_timeout:
        parser.error("--local-verifier-retry-budget must exceed --verdict-timeout")
    signal.signal(signal.SIGTERM, stop)
    # HTTPServer serializes warm-process requests, including key changes.
    with ProofServer((args.listen, args.port), ProofHandler) as server:
        server.verifier = Verifier(args.verifier, args.keys, args.verdict_timeout, args.verifier_threads,
                                   args.local_verifier_retry_budget)
        server.report_verifier_errors = args.report_verifier_errors
        server.tree_builder = args.tree_builder
        try:
            print(server.server_port, flush=True)
            server.serve_forever()
        finally:
            server.verifier.close()


if __name__ == "__main__":
    main()
