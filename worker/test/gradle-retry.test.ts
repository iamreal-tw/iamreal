// .github/workflows/gradle-retry.sh, run as the android check and the two
// Android uploads run it (#573), and as the android check runs it when
// Gradle's cache was restored (#825), with Gradle replaced by a stand-in
// that fails as told, and sleep by one that only notes how long it was asked
// to wait. The workflows themselves are checked by test/workflows.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../.github/workflows/gradle-retry.sh", import.meta.url));

/** Gradle's plugin resolution failure on GitHub's runner (run 46045709756, #573). */
const PLUGIN_NOT_FOUND = `FAILURE: Build failed with an exception.

* Where:
Build file '/home/runner/work/iamreal/iamreal/android/build.gradle.kts' line: 2

* What went wrong:
Plugin [id: 'org.jetbrains.kotlin.android', version: '2.4.21', apply: false] was not found in any of the following sources:

- Gradle Core Plugins (plugin is not in 'org.gradle' namespace)
- Included Builds (No included builds contain this plugin)
- Plugin Repositories (could not resolve plugin artifact 'org.jetbrains.kotlin.android:org.jetbrains.kotlin.android.gradle.plugin:2.4.21')
  Searched in the following repositories:
    Google
    MavenRepo
`;
const COULD_NOT_RESOLVE = `* What went wrong:
Execution failed for task ':app:checkDebugAarMetadata'.
> Could not resolve all files for configuration ':app:debugRuntimeClasspath'.
   > Could not resolve androidx.core:core-ktx:1.17.0.
      > Could not get resource 'https://dl.google.com/dl/android/maven2/androidx/core/core-ktx/1.17.0/core-ktx-1.17.0.pom'.
         > Could not GET 'https://dl.google.com/dl/android/maven2/androidx/core/core-ktx/1.17.0/core-ktx-1.17.0.pom'.
            > Connection reset
`;
/** What Gradle prints when a library's file could not be fetched, with no "Could not resolve" above it. */
const failedTo = (verb: string): string => `* What went wrong:
Execution failed for task ':app:mergeDebugNativeLibs'.
> ${verb} 'https://repo.maven.apache.org/maven2/net/java/dev/jna/jna/5.18.1/jna-5.18.1.aar'.
   > Connection reset
`;
const COMPILE_ERROR = `e: file:///home/runner/work/iamreal/iamreal/android/app/src/main/kotlin/tw/iamreal/app/Main.kt:3:5 Unresolved reference 'x'.

FAILURE: Build failed with an exception.

* What went wrong:
Execution failed for task ':app:compileDebugKotlin'.
> Compilation error. See log for more details
`;
/** What Gradle prints with --offline for a library that is not in its cache. */
const NOT_IN_THE_CACHE = `* What went wrong:
Execution failed for task ':app:checkDebugAarMetadata'.
> Could not resolve all files for configuration ':app:debugRuntimeClasspath'.
   > Could not resolve androidx.core:core-ktx:1.17.0.
      > No cached version of androidx.core:core-ktx:1.17.0 available for offline mode.
`;
const VERIFICATION_FAILED = `* What went wrong:
Execution failed for task ':app:checkDebugAarMetadata'.
> Could not resolve all files for configuration ':app:debugRuntimeClasspath'.
   > Dependency verification failed for configuration ':app:debugRuntimeClasspath'
     One artifact failed verification: core-ktx-1.17.0.aar (androidx.core:core-ktx:1.17.0) from repository Google
`;

/** One run of the stand-in Gradle: what it prints on stderr, and its exit status. */
interface Run {
  readonly stderr: string;
  readonly status: number;
}

/**
 * Runs gradle-retry.sh in a directory of its own, on a stand-in ./gradlew
 * that does on its n-th run what runs[n-1] says (the last one again after
 * that), and that writes its arguments to a file, one line a run. `env` is
 * added to the script's environment.
 */
function retry(runs: readonly Run[], args: readonly string[] = ["--no-daemon", "build"], env: Readonly<Record<string, string>> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gradle-retry-"));
  try {
    runs.forEach((r, i) => writeFileSync(join(dir, `run-${i + 1}`), r.stderr));
    const bin = join(dir, "bin");
    const gradlew = join(dir, "gradlew");
    writeFileSync(
      gradlew,
      `#!/usr/bin/env bash
n=$(( $(cat "${dir}/count" 2>/dev/null || echo 0) + 1 ))
echo "$n" > "${dir}/count"
{ printf '%s' "$#"; printf '|%s' "$@"; echo; } >> "${dir}/args"
last=${runs.length}
i=$(( n < last ? n : last ))
echo "> Task :app:preBuild (run $n)"
cat "${dir}/run-$i" >&2
case $i in ${runs.map((r, k) => `${k + 1}) exit ${r.status} ;;`).join(" ")} esac
`,
    );
    chmodSync(gradlew, 0o755);
    mkdirSync(bin);
    writeFileSync(join(bin, "sleep"), `#!/usr/bin/env bash\nprintf '%s\\n' "$1" >> "${dir}/slept"\n`);
    chmodSync(join(bin, "sleep"), 0o755);
    const r = spawnSync("bash", [SCRIPT, "./gradlew", ...args], { cwd: dir, encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH ?? ""}`, ...env } });
    const lines = (f: string): string[] => {
      try {
        return readFileSync(join(dir, f), "utf8").split("\n").filter((l) => l !== "");
      } catch {
        return [];
      }
    };
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, args: lines("args"), slept: lines("slept") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ok: Run = { stderr: "", status: 0 };

test("gradle-retry.sh: a plugin Gradle could not find runs Gradle again, after a wait, and says why", () => {
  const r = retry([{ stderr: PLUGIN_NOT_FOUND, status: 1 }, ok]);
  assert.equal(r.status, 0);
  assert.equal(r.args.length, 2);
  assert.deepEqual(r.slept, ["60"]);
  assert.match(r.stdout, /^::warning::gradle-retry: attempt 1 of 4 failed resolving a plugin or a library \(Gradle printed "was not found in any of the following sources"\); running it again in 60 seconds$/m);
});

test("gradle-retry.sh: a library Gradle could not resolve is retried too", () => {
  const r = retry([{ stderr: COULD_NOT_RESOLVE, status: 1 }, ok]);
  assert.equal(r.status, 0);
  assert.equal(r.args.length, 2);
  assert.match(r.stdout, /^::warning::gradle-retry: attempt 1 of 4 failed resolving a plugin or a library \(Gradle printed "Could not resolve"\); running it again in 60 seconds$/m);
});

test("gradle-retry.sh: a file Gradle could not GET, HEAD or download is retried, each on its own", () => {
  for (const verb of ["Could not GET", "Could not HEAD", "Could not download"]) {
    const r = retry([{ stderr: failedTo(verb), status: 1 }, ok]);
    assert.equal(r.status, 0, verb);
    assert.equal(r.args.length, 2, verb);
    assert.ok(r.stdout.includes(`(Gradle printed "${verb}"); running it again in 60 seconds\n`), verb);
  }
});

test("gradle-retry.sh: the messages count only in Gradle's account of the failure, not in the build's own output above it", () => {
  // A unit test that printed the words, then a compile error: not retried.
  const r = retry([{ stderr: `Could not resolve host: example.invalid\nwas not found in any of the following sources\n${COMPILE_ERROR}`, status: 1 }, ok]);
  assert.equal(r.status, 1);
  assert.equal(r.args.length, 1);
  assert.deepEqual(r.slept, []);
  // Gradle stopped with no account at all (killed, or out of memory): not retried either.
  const killed = retry([{ stderr: "Could not resolve all files for configuration ':app:debugRuntimeClasspath'.\n", status: 137 }, ok]);
  assert.equal(killed.status, 137);
  assert.equal(killed.args.length, 1);
});

test("gradle-retry.sh: four runs at most, waiting 60 seconds, then 120, then 180; the last failure ends it with Gradle's exit status", () => {
  const r = retry([{ stderr: PLUGIN_NOT_FOUND, status: 1 }, { stderr: COULD_NOT_RESOLVE, status: 1 }, { stderr: PLUGIN_NOT_FOUND, status: 1 }, { stderr: PLUGIN_NOT_FOUND, status: 5 }]);
  assert.equal(r.status, 5);
  assert.deepEqual(r.args, [
    "2|--no-daemon|build",
    "5|--no-daemon|build|-Piamreal.mavenCentralMirror=true|--info|--console=plain",
    "4|--no-daemon|build|--info|--console=plain",
    "5|--no-daemon|build|-Piamreal.mavenCentralMirror=true|--info|--console=plain",
  ]);
  assert.deepEqual(r.slept, ["60", "120", "180"]);
  assert.match(r.stdout, /^::warning::gradle-retry: attempt 2 of 4 failed resolving a plugin or a library \(Gradle printed "Could not resolve"\); running it again in 120 seconds$/m);
  assert.match(r.stdout, /^::warning::gradle-retry: attempt 4 of 4 failed resolving a plugin or a library \(Gradle printed "was not found in any of the following sources"\); not running it again$/m);
});

test("gradle-retry.sh: the fourth run passing ends it with success", () => {
  const failed: Run = { stderr: PLUGIN_NOT_FOUND, status: 1 };
  const r = retry([failed, failed, failed, ok]);
  assert.equal(r.status, 0);
  assert.equal(r.args.length, 4);
  assert.deepEqual(r.slept, ["60", "120", "180"]);
});

const RESTORED = { GRADLE_CACHE_RESTORED: "true" };

test("gradle-retry.sh: with the cache restored Gradle is run once, with --offline after its arguments", () => {
  const r = retry([ok], ["--no-daemon", "build"], RESTORED);
  assert.equal(r.status, 0);
  assert.deepEqual(r.args, ["3|--no-daemon|build|--offline"]);
  assert.deepEqual(r.slept, []);
  assert.doesNotMatch(r.stdout, /gradle-retry/);
});

test("gradle-retry.sh: without the cache restored, or with any other value, Gradle is not run with --offline", () => {
  const others: Readonly<Record<string, string>>[] = [{}, { GRADLE_CACHE_RESTORED: "" }, { GRADLE_CACHE_RESTORED: "false" }, { GRADLE_CACHE_RESTORED: "True" }];
  for (const env of others) {
    const r = retry([ok], ["--no-daemon", "build"], env);
    assert.equal(r.status, 0);
    assert.deepEqual(r.args, ["2|--no-daemon|build"]);
  }
});

test("gradle-retry.sh: a cache filled by the mirror can be used without the network", () => {
  const r = retry([{ stderr: PLUGIN_NOT_FOUND, status: 1 }, ok], ["--no-daemon", "build"], RESTORED);
  assert.equal(r.status, 0);
  assert.deepEqual(r.args, [
    "3|--no-daemon|build|--offline",
    "4|--no-daemon|build|--offline|-Piamreal.mavenCentralMirror=true",
  ]);
  assert.deepEqual(r.slept, []);
  assert.doesNotMatch(r.stdout, /running it with the network/);
});

test("gradle-retry.sh: when neither endpoint's offline cache is complete, the network runs first with Central", () => {
  for (const missing of [NOT_IN_THE_CACHE, PLUGIN_NOT_FOUND]) {
    const r = retry([{ stderr: missing, status: 1 }, { stderr: missing, status: 1 }, { stderr: PLUGIN_NOT_FOUND, status: 1 }, ok], ["--no-daemon", "build"], RESTORED);
    assert.equal(r.status, 0);
    assert.deepEqual(r.args, [
      "3|--no-daemon|build|--offline",
      "4|--no-daemon|build|--offline|-Piamreal.mavenCentralMirror=true",
      "2|--no-daemon|build",
      "5|--no-daemon|build|-Piamreal.mavenCentralMirror=true|--info|--console=plain",
    ]);
    // Neither offline attempt waits before trying the next endpoint.
    assert.deepEqual(r.slept, ["60"]);
    assert.match(r.stdout, /^::warning::gradle-retry: with --offline Gradle did not find a plugin or a library in the restored cache \(Gradle printed "[^"]+"\); running it with the network$/m);
    assert.match(r.stdout, /^::warning::gradle-retry: attempt 1 of 4 failed resolving/m);
  }
});

test("gradle-retry.sh: with --offline any other failure, and a failed dependency verification, end it at once", () => {
  for (const stderr of [COMPILE_ERROR, VERIFICATION_FAILED]) {
    const r = retry([{ stderr, status: 1 }, ok], ["--no-daemon", "build"], RESTORED);
    assert.equal(r.status, 1);
    assert.deepEqual(r.args, ["3|--no-daemon|build|--offline"]);
    assert.doesNotMatch(r.stdout, /gradle-retry/);
  }
});

test("gradle-retry.sh: a dependency verification failure in the mirror's offline cache is terminal", () => {
  const r = retry([{ stderr: NOT_IN_THE_CACHE, status: 1 }, { stderr: VERIFICATION_FAILED, status: 7 }, ok], ["--no-daemon", "build"], RESTORED);
  assert.equal(r.status, 7);
  assert.deepEqual(r.args, [
    "3|--no-daemon|build|--offline",
    "4|--no-daemon|build|--offline|-Piamreal.mavenCentralMirror=true",
  ]);
  assert.deepEqual(r.slept, []);
});

test("gradle-retry.sh: any other failure ends it at once, with Gradle's exit status, and prints no warning", () => {
  for (const status of [1, 2, 130]) {
    const r = retry([{ stderr: COMPILE_ERROR, status }, ok]);
    assert.equal(r.status, status);
    assert.equal(r.args.length, 1);
    assert.deepEqual(r.slept, []);
    assert.doesNotMatch(r.stdout, /gradle-retry/);
  }
});

test("gradle-retry.sh: a failed dependency verification is not retried, though Gradle also printed Could not resolve", () => {
  const r = retry([{ stderr: VERIFICATION_FAILED, status: 1 }, ok]);
  assert.equal(r.status, 1);
  assert.equal(r.args.length, 1);
  assert.deepEqual(r.slept, []);
});

test("gradle-retry.sh: Gradle keeps its build arguments when the retry adds the mirror and diagnostic flags", () => {
  const args = ["--no-daemon", "bundleRelease", "-Piamreal.versionName=2026.11.28", "-Piamreal.versionCode=7", "a b"];
  const r = retry([{ stderr: PLUGIN_NOT_FOUND, status: 1 }, ok], args);
  // The number of arguments, then each: "a b" stays one argument.
  assert.deepEqual(r.args, ["5|--no-daemon|bundleRelease|-Piamreal.versionName=2026.11.28|-Piamreal.versionCode=7|a b", "8|--no-daemon|bundleRelease|-Piamreal.versionName=2026.11.28|-Piamreal.versionCode=7|a b|-Piamreal.mavenCentralMirror=true|--info|--console=plain"]);
  assert.ok(r.stdout.includes(`> Task :app:preBuild (run 1)\n${PLUGIN_NOT_FOUND}`));
  assert.ok(r.stdout.includes("> Task :app:preBuild (run 2)\n"));
  assert.equal(r.stderr, "");
});

test("gradle-retry.sh: retries report the failed module's repository URLs and HTTP errors without dumping info output", () => {
  const marker = "org/jetbrains/kotlin/android/org.jetbrains.kotlin.android.gradle.plugin/2.4.21/org.jetbrains.kotlin.android.gradle.plugin-2.4.21.pom";
  const google = `https://dl.google.com/dl/android/maven2/${marker}`;
  const central = `https://repo.maven.apache.org/maven2/${marker}`;
  const mirror = `https://maven-central.storage-download.googleapis.com/maven2/${marker}`;
  const http = `Failed to get resource: GET. [HTTP 503: ${mirror})]`;
  const connection = "I/O exception (java.net.SocketException) caught when processing request to {s}->https://repo.maven.apache.org:443: Connection reset by peer";
  const missing = `Resource missing. [HTTP GET: ${google}]`;
  const recovered = `Downloading ${central} to /tmp/gradle_download`;
  const r = retry([
    { stderr: PLUGIN_NOT_FOUND, status: 1 },
    { stderr: `Starting process 'Gradle build daemon'\n${http}\n${http}\n${connection}\n${PLUGIN_NOT_FOUND}`, status: 1 },
    { stderr: `Resource missing. [HTTP GET: https://dl.google.com/dl/android/maven2/unrelated.pom]\n${missing}\n${recovered}\nBUILD SUCCESSFUL in 8s\n`, status: 0 },
  ]);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.split(http).length, 2);
  assert.ok(r.stdout.includes(connection));
  assert.ok(r.stdout.includes(missing));
  assert.ok(r.stdout.includes(`Downloading ${central}`));
  assert.ok(r.stdout.includes("BUILD SUCCESSFUL in 8s"));
  assert.doesNotMatch(r.stdout, /Starting process|unrelated\.pom|\/tmp\/gradle_download/);
});

test("gradle-retry.sh: a non-resolution failure after recovery retains the build error and exit status", () => {
  const compilerError = "Example.java:42: error: cannot find symbol";
  const testError = "CardTest > rejectsFakeCard FAILED";
  const r = retry([
    { stderr: PLUGIN_NOT_FOUND, status: 1 },
    { stderr: `Transforming dependency with an artifact transform\n${compilerError}\n${testError}\n${COMPILE_ERROR}`, status: 7 },
  ]);
  assert.equal(r.status, 7);
  assert.ok(r.stdout.includes(compilerError));
  assert.ok(r.stdout.includes(testError));
  assert.doesNotMatch(r.stdout, /Transforming dependency/);
  assert.deepEqual(r.slept, ["60"]);
});

test("gradle-retry.sh: with no command it says how to use it and runs nothing", () => {
  const r = spawnSync("bash", [SCRIPT], { encoding: "utf8", env: { PATH: process.env.PATH ?? "" } });
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /^usage: gradle-retry\.sh <command>/);
});

test("gradle-retry.sh: a run that succeeds at once is run once, with no wait", () => {
  const r = retry([ok]);
  assert.equal(r.status, 0);
  assert.equal(r.args.length, 1);
  assert.deepEqual(r.slept, []);
});
