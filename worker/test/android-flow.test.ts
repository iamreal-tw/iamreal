// android-flow.yml (#911): that what the maintainer's computer asks GitHub
// for (.github/full-flow/full-flow.ts) is this workflow, that a pull request
// that changes what starts the flow, or the copy the app carries, runs it, and android-flow.sh, run as the
// workflow runs it with the flow replaced by a stand-in. The emulator
// (android-emulator.sh) starts only on GitHub's Linux runner; here it is read
// for what it downloads. The workflow's job is checked by test/workflows.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { ANDROID_WORKFLOW, steps } from "../../.github/full-flow/full-flow.ts";
import { WORKER_DIR } from "./build.ts";
import { ANDROID_FLOW_COPY, ANDROID_FLOW_JOBS, ANDROID_FLOW_PATHS, ANDROID_FLOW_WORKFLOW, matchesPaths, type Yaml } from "./workflows.ts";

const REPO = join(WORKER_DIR, "..");
const WORKFLOWS_DIR = join(REPO, ".github", "workflows");

test("the workflow whose runs full-flow.ts asks for is android-flow.yml, and it is there", () => {
  assert.equal(ANDROID_WORKFLOW, `.github/workflows/${ANDROID_FLOW_WORKFLOW}`);
  assert.ok(existsSync(join(REPO, ANDROID_WORKFLOW)));
});

test("the flow android-flow.sh runs is the one full-flow.ts runs with --local-android", () => {
  const script = readFileSync(join(WORKFLOWS_DIR, "android-flow.sh"), "utf8").replaceAll("\\\n", "").replace(/ +/g, " ");
  const here = steps("", { withAndroid: true }).find((s) => s.name === "android")!;
  assert.equal(here.cwd, "web");
  assert.ok(script.includes(`\n${here.command.join(" ")} > "$log" 2>&1\n`), script);
});

/** app-backend.ts and the files of web/test/ it imports, from the repository's root. */
function backendFiles(): string[] {
  const seen = new Set<string>();
  const read = (file: string): void => {
    const path = relative(REPO, file);
    if (seen.has(path) || !path.startsWith("web/test/")) return;
    seen.add(path);
    for (const m of readFileSync(file, "utf8").matchAll(/\bfrom "(\.[^"]+)"/g)) read(join(dirname(file), m[1]!));
  };
  read(join(REPO, "web", "test", "app-backend.ts"));
  return [...seen];
}

test("a pull request that changes app-backend.ts, or a file of web/test/ it imports, runs the flow", () => {
  const seen = backendFiles();
  for (const p of ["web/test/fixtures/certs.ts", "web/test/e2e/worker-site.ts"]) assert.ok(seen.includes(p), `the check found ${p}`);
  assert.deepEqual(seen.filter((p) => !matchesPaths(ANDROID_FLOW_PATHS, p)), []);
});

/** What the code of `source` names of design/copy/, lines of comments left out, written as `"design", "copy", "x.json"` or as `design/copy/x.json`. */
function copyNamed(source: string): string[] {
  const code = source.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  return [...code.replace(/"\s*,\s*"/g, "/").matchAll(/\bdesign\/copy\b([^"'`\s)]*)/g)].map((m) => `design/copy${m[1]!}`);
}

test("a pull request that changes a file of design/ the app carries, or the flow reads, runs the flow; one that changes only the website's copy does not", () => {
  // The app: what it carries of design/, and no other file of design/copy/ named in its build but for the unit tests', which this run does not start.
  const gradle = readFileSync(join(REPO, "android", "app", "build.gradle.kts"), "utf8");
  const resources = /^val designResources = mapOf\(\n([\s\S]*?)^\)/m.exec(gradle)![1]!;
  const carried = [...resources.matchAll(/rootProject\.file\("\.\.\/(design\/[^"]+)"\)/g)].map((m) => m[1]!);
  assert.equal(carried.length, resources.trim().split("\n").length, "every line of designResources was read");
  assert.deepEqual(carried.filter((p) => !matchesPaths(ANDROID_FLOW_PATHS, p)), []);
  const unitTests = /^tasks\.withType<Test>[\s\S]*?^\}/m.exec(gradle)![0];
  assert.deepEqual([...new Set(copyNamed(gradle.replace(unitTests, "")))].sort(), [...ANDROID_FLOW_COPY]);
  // The test and the back end.
  const android = readdirSync(join(REPO, "android", "test")).filter((f) => f.endsWith(".ts")).map((f) => `android/test/${f}`);
  const named = (files: string[]): string[] => [...new Set(files.flatMap((f) => copyNamed(readFileSync(join(REPO, f), "utf8"))))].sort();
  assert.deepEqual(named(android), [...ANDROID_FLOW_COPY]);
  assert.deepEqual(named(backendFiles()), []);
  // And of design/copy/, no more than these.
  for (const p of readdirSync(join(REPO, "design", "copy"), { recursive: true, encoding: "utf8" })) {
    const path = `design/copy/${p}`;
    assert.equal(matchesPaths(ANDROID_FLOW_PATHS, path), ANDROID_FLOW_COPY.includes(path), path);
  }
});

test("android-emulator.sh: everything it downloads has a SHA-256, and the port is the one the test is given", () => {
  const script = readFileSync(join(WORKFLOWS_DIR, "android-emulator.sh"), "utf8");
  const fetched = script.split("\n").filter((l) => /^ *fetch /.test(l));
  assert.equal(fetched.length, 3);
  for (const l of fetched) assert.match(l, /^fetch [0-9a-f]{64} \S+\.zip "\$sdk/);
  // One curl, in fetch(), and what it got is checked before it is unpacked.
  assert.equal(script.match(/\bcurl\b/g)!.length, 1);
  assert.ok(script.indexOf("curl ") < script.indexOf("sha256sum --check --strict") && script.indexOf("sha256sum --check --strict") < script.indexOf("unzip "));
  const port = /^port=(\d+)$/m.exec(script)![1]!;
  const steps = (ANDROID_FLOW_JOBS["android-flow"] as { steps: { env?: Record<string, Yaml> }[] }).steps;
  assert.deepEqual(steps.flatMap((s) => (s.env?.ANDROID_SERIAL === undefined ? [] : [s.env.ANDROID_SERIAL])), [`emulator-${port}`]);
});

test("android-flow.sh: ends with the flow's exit code, and the whole output is in the log and printed", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-android-flow-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  // node, replaced: its arguments, then many lines at once as it ends, on both outputs, as the test prints its checks.
  writeFileSync(join(bin, "node"), '#!/bin/bash\necho "node $*"\nfor i in $(seq 2000); do echo "ok     check $i"; done\necho "the last line" >&2\nexit "$CODE"\n', { mode: 0o755 });
  for (const code of [0, 1, 7]) {
    const log = join(dir, `flow-${code}.log`);
    const r = spawnSync("bash", [join(WORKFLOWS_DIR, "android-flow.sh"), log], { cwd: dir, encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH ?? ""}`, CODE: String(code) } });
    assert.equal(r.status, code, r.stderr);
    const lines = readFileSync(log, "utf8").trimEnd().split("\n");
    assert.equal(lines[0], "node --experimental-strip-types test/app-backend.ts first,refresh,refresh,refresh,switch,first,withdraw -- node --experimental-strip-types ../android/test/card-proof.ts");
    assert.equal(lines.length, 2002);
    assert.equal(lines.at(-1), "the last line");
    assert.ok(r.stdout.startsWith(`${lines.join("\n")}\n`), "everything in the log is printed too");
    assert.match(r.stdout, new RegExp(`\nthe flow ended with ${code} after \\d+ seconds\n$`));
  }
});
