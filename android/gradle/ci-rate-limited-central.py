#!/usr/bin/env python3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os
import subprocess
from threading import Thread

settings = Path("settings.gradle.kts")
original = settings.read_text()
marker = "/org/jetbrains/kotlin/android/org.jetbrains.kotlin.android.gradle.plugin/2.4.21/org.jetbrains.kotlin.android.gradle.plugin-2.4.21.pom"
requests = []

class RateLimitedCentral(BaseHTTPRequestHandler):
    def do_GET(self):
        self.limit()

    def do_HEAD(self):
        self.limit()

    def limit(self):
        requests.append(self.path)
        self.send_response(429)
        self.send_header("Retry-After", "60")
        self.end_headers()

gradle_home = Path(os.environ["RUNNER_TEMP"]) / "gradle-central-failover"
assert not gradle_home.exists()
assert original.count("mavenCentral()") == 2
with ThreadingHTTPServer(("127.0.0.1", 0), RateLimitedCentral) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    fake = f'maven {{ url = uri("http://127.0.0.1:{server.server_port}"); isAllowInsecureProtocol = true }}'
    settings.write_text(original.replace("mavenCentral()", fake))
    try:
        print(f"Empty GRADLE_USER_HOME={gradle_home}; local Central substitute will respond with HTTP 429.", flush=True)
        subprocess.run(
            ["bash", "../.github/workflows/gradle-retry.sh", "./gradlew", "--no-daemon", "build"],
            env=dict(os.environ, GRADLE_USER_HOME=str(gradle_home), GRADLE_CACHE_RESTORED=""),
            check=True,
        )
        assert marker in requests, requests
        print(f"Cold build succeeded. The blocked Central substitute returned HTTP 429 on {requests.count(marker)} Kotlin marker requests.", flush=True)
    finally:
        settings.write_text(original)
        server.shutdown()
