"""Private HTTP transport for the spartan-verify framed protocol."""

import argparse
from contextlib import suppress
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import struct
import subprocess
from threading import Timer

# spec/proof-verification.md. Each entry is (proof bytes, public input count).
CIRCUITS = {
    "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1": (112459, 23),
    "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35": (113003, 40),
}


class Verifier:
    def __init__(self, command, keys):
        self.command = command
        self.keys = keys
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

    def exchange(self, timeout, frame=None):
        child = self.child
        # Cover the pipe write as well as the response. Killing a stalled process
        # breaks both pipes and lets the next request start with a clean process.
        timer = Timer(timeout, child.kill)
        timer.start()
        try:
            if frame is not None:
                child.stdin.write(frame)
                child.stdin.flush()
            return child.stdout.readline(9)
        finally:
            timer.cancel()
            timer.join()

    def verify(self, digest, body):
        proof_bytes, input_count = CIRCUITS[digest]
        try:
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
                    env=dict(os.environ, RAYON_NUM_THREADS="1"),
                )
                if self.exchange(20) != b"ready\n":
                    raise OSError("spartan-verify failed to load the key")
                self.digest = digest
            verdict = self.exchange(10, struct.pack(">II", proof_bytes, input_count) + body)
            if verdict not in (b"valid\n", b"invalid\n"):
                raise OSError("spartan-verify returned no verdict")
            return verdict
        except OSError:
            self.close()
            raise


class VerifyHandler(BaseHTTPRequestHandler):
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
        except OSError:
            self.reply(503)
            return
        self.reply(200, verdict)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--listen", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--verifier", default="/usr/local/bin/spartan-verify")
    parser.add_argument("--keys", type=Path, default=Path("/app/vk"))
    args = parser.parse_args()
    # HTTPServer serializes warm-process requests, including key changes.
    with HTTPServer((args.listen, args.port), VerifyHandler) as server:
        server.verifier = Verifier(args.verifier, args.keys)
        try:
            print(server.server_port, flush=True)
            server.serve_forever()
        finally:
            server.verifier.close()


if __name__ == "__main__":
    main()
