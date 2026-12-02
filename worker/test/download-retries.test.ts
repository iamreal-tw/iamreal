// The two lines the workflows hold that try a download again (#825), run as
// a step runs them (bash -e), with apt-get, curl, sudo, timeout and sleep
// replaced by stand-ins: APT_INSTALL_LIBCXX, which installs libc++, and
// WAIT_FOR_GITHUB, the first step of the iOS check. The lines are in the
// steps, not in a script (test/workflows.ts says why); that the workflows
// hold exactly these lines is checked by test/workflows.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { APT_INSTALL_LIBCXX, WAIT_FOR_GITHUB } from "./workflows.ts";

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
    standIn("timeout", `echo "timeout $1" >> "${dir}/calls"\nshift\nexec "$@"`);
    standIn("sleep", note);
    for (const name of ["apt-get", "curl"]) {
      const fails = name === failing ? `case "$*" in *${only}*) n=$(( $(cat "${dir}/failed" 2>/dev/null || echo 0) + 1 )); if [ "$n" -le ${failures} ]; then echo "$n" > "${dir}/failed"; exit 100; fi ;; esac` : "";
      standIn(name, `${note}\n${fails}`);
    }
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
test("APT_INSTALL_LIBCXX: apt-get that works is run once, update then install, each stopped after five minutes", () => {
  const r = runLine(APT_INSTALL_LIBCXX, "apt-get", 0);
  assert.equal(r.status, 0);
  assert.deepEqual(r.calls, ["timeout 300", "apt-get update", "timeout 300", "apt-get install --yes --no-install-recommends libc++-dev libc++abi-dev"]);
  assert.equal(r.stdout, "");
});

test("APT_INSTALL_LIBCXX: an install that fails once is run again, update too, after 30 seconds, and the step passes", () => {
  const r = runLine(APT_INSTALL_LIBCXX, "apt-get", 1, "install");
  assert.equal(r.status, 0);
  assert.equal(r.count("apt-get update"), 2);
  assert.equal(r.count("apt-get install"), 2);
  assert.deepEqual(r.slept, ["30"]);
  assert.equal(r.stdout, "::warning::apt-get failed, attempt 1 of 4\n");
});

test("APT_INSTALL_LIBCXX: an update that fails is run again, and nothing is installed from the lists it left", () => {
  const r = runLine(APT_INSTALL_LIBCXX, "apt-get", 2);
  assert.equal(r.status, 0);
  assert.equal(r.count("apt-get update"), 3);
  assert.equal(r.count("apt-get install"), 1);
  assert.deepEqual(r.slept, ["30", "60"]);
});

test("APT_INSTALL_LIBCXX: four tries at most, waiting 30, 60 and 90 seconds; then the step fails", () => {
  const r = runLine(APT_INSTALL_LIBCXX, "apt-get", 99, "install");
  assert.equal(r.status, 1);
  assert.equal(r.count("apt-get install"), 4);
  assert.deepEqual(r.slept, ["30", "60", "90"]);
  assert.match(r.stdout, /^::warning::apt-get failed, attempt 4 of 4$/m);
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
