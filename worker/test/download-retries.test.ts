// Checks the Android host package downloads and the iOS runner's wait for GitHub.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";
import { jobsIn } from "./workflows.ts";

/** The first step of the jobs of the iOS check that run on a macOS machine, as checks-ios.yml has it. */
const WAIT_FOR_GITHUB = ((): string => {
  const jobs = jobsIn(readFileSync(join(WORKER_DIR, "..", ".github", "workflows", "checks-ios.yml"), "utf8"));
  const first = ["ios-tests", "ios-builds"].map((job) => (jobs[job]!.steps as Record<string, string>[])[0]!);
  for (const step of first) assert.equal(step.name, "Wait until the runner reaches github.com");
  assert.equal(first[0]!.run, first[1]!.run);
  return first[0]!.run!;
})();

/**
 * Runs a step's line with stand-ins first on PATH. `failing` is the stand-in
 * that fails, `failures` how many of its first runs fail, and `only`, when
 * given, the word its arguments must hold for a run to count and fail.
 * Every stand-in writes its name and arguments to a file, one line a run;
 * sudo and timeout run what they are given (timeout after noting the seconds).
 */
function runLine(line: string, failing: string, failures: number, only = "") {
  const dir = mkdtempSync(join(tmpdir(), "download-retries-"));
  try {
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const standIn = (name: string, body: string): void => {
      writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    };
    const note = `echo "$(basename "$0") $*" >> "${dir}/calls"`;
    standIn("sudo", 'exec "$@"');
    standIn("sleep", note);
    standIn("dpkg", note);
    standIn("sha256sum", `${note}
read -r digest name
echo "digest $digest $name" >> "${dir}/calls"
${failing === "sha256sum" ? "exit 1" : ""}`);
    const curlFailure = failing === "curl" ? "exit 100" : failing === "timeout" ? "exit 28" :
      failing === "http-502" ? "printf 502; exit 22" : "";
    const fails = curlFailure ? `case "$*" in *${only}*) n=$(( $(cat "${dir}/failed" 2>/dev/null || echo 0) + 1 )); if [ "$n" -le ${failures} ]; then echo "$n" > "${dir}/failed"; ${curlFailure}; fi ;; esac` : "";
    standIn("curl", `${note}\n${fails}`);
    const r = spawnSync("bash", ["-e", "-c", line], { cwd: dir, encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH ?? ""}` } });
    let calls: string[] = [];
    try {
      calls = readFileSync(join(dir, "calls"), "utf8").split("\n").filter((l) => l !== "");
    } catch {
      // Nothing was run.
    }
    const count = (start: string): number => calls.filter((c) => c.startsWith(start)).length;
    return { status: r.status, stdout: r.stdout, calls, count, slept: calls.filter((c) => c.startsWith("sleep ")).map((c) => c.slice("sleep ".length)) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const ANDROID_HOST_DEPS = `sh "${join(WORKER_DIR, "../android/install-ci-host-deps.sh")}"`;

test("Android host packages are downloaded from Ubuntu, checked and then installed together", () => {
  const r = runLine(ANDROID_HOST_DEPS, "", 0);
  assert.equal(r.status, 0);
  assert.equal(r.count("curl "), 3);
  assert.equal(r.count("sha256sum --check --strict"), 3);
  const names = r.calls.filter((call) => call.startsWith("digest ")).map((call) => {
    const [, hash, name] = call.split(" ");
    assert.match(hash!, /^[0-9a-f]{64}$/);
    assert.match(name!, /_[^_]+_amd64\.deb$/);
    assert.ok(r.calls.some((download) => download.startsWith("curl ") &&
      download.includes("--connect-timeout 30 --speed-limit 1024 --speed-time 60") &&
      download.includes("https://archive.ubuntu.com/ubuntu/pool/main/") && download.endsWith("/" + name)));
    return name;
  });
  assert.equal(r.calls.at(-1), `dpkg --install ${names.join(" ")}`);
});

test("Android does not install a package on a failed download or checksum", () => {
  for (const failing of ["curl", "sha256sum"]) {
    const r = runLine(ANDROID_HOST_DEPS, failing, 1);
    assert.notEqual(r.status, 0);
    assert.equal(r.count("dpkg"), 0);
    assert.equal(r.count("curl "), 1);
    assert.deepEqual(r.slept, []);
  }
});

test("Android retries a timeout or a transient HTTP failure before verifying the packages", () => {
  for (const failure of ["timeout", "http-502"]) {
    const recovered = runLine(ANDROID_HOST_DEPS, failure, 2, "m4_");
    assert.equal(recovered.status, 0);
    assert.equal(recovered.count("curl "), 5);
    assert.equal(recovered.count("sha256sum "), 3);
    assert.equal(recovered.count("dpkg"), 1);
    assert.deepEqual(recovered.slept, ["5", "10"]);
  }
  const exhausted = runLine(ANDROID_HOST_DEPS, "timeout", 3, "m4_");
  assert.equal(exhausted.status, 28);
  assert.equal(exhausted.count("curl "), 3);
  assert.equal(exhausted.count("sha256sum "), 0);
  assert.equal(exhausted.count("dpkg"), 0);
  assert.deepEqual(exhausted.slept, ["5", "10"]);
});

test("WAIT_FOR_GITHUB: a runner that reaches github.com at once goes on, with no wait", () => {
  const r = runLine(WAIT_FOR_GITHUB, "curl", 0);
  assert.equal(r.status, 0);
  assert.deepEqual(r.calls, ["curl --silent --show-error --head --output /dev/null --max-time 10 https://github.com"]);
});

test("WAIT_FOR_GITHUB: a runner that reaches github.com at the third try goes on, after two waits of 10 seconds", () => {
  const r = runLine(WAIT_FOR_GITHUB, "curl", 2);
  assert.equal(r.status, 0);
  assert.equal(r.count("curl "), 3);
  assert.deepEqual(r.slept, ["10", "10"]);
});

test("WAIT_FOR_GITHUB: 30 tries at most; then the step fails", () => {
  const r = runLine(WAIT_FOR_GITHUB, "curl", 99);
  assert.equal(r.status, 1);
  assert.equal(r.count("curl "), 30);
  assert.equal(r.slept.length, 30);
});
