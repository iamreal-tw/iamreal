// Which build of a verified commit the test sites may be deployed from (#2129):
// test_build.py against a GET-only fake GitHub and a fake clock.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const folder = fileURLToPath(new URL("../../.github/workflows/", import.meta.url));
const repo = "iamreal-tw/iamreal";
const sha = "a".repeat(40);
const other = "b".repeat(40);
const id = 70;
const list = `workflows/deploy-test-build.yml/runs?branch=main&head_sha=${sha}&per_page=100&page=1`;
const files = `runs/${id}/artifacts?per_page=100&page=1`;
const NAMES = ["worker-build", "proof-page", "proving-keys", "studio-build"];

const run = (over: Record<string, unknown> = {}) => ({
  id, head_sha: sha, head_branch: "main", event: "push", path: ".github/workflows/deploy-test-build.yml",
  repository: { full_name: repo }, head_repository: { full_name: repo }, run_attempt: 1,
  status: "completed", conclusion: "success" as string | null, ...over,
});
const artifact = (name: string, i = 0, over: Record<string, unknown> = {}) => ({
  id: 900 + i, name: `${name}-${sha}-${id}-1`, expired: false, size_in_bytes: 416, workflow_run: { id, head_sha: sha, head_branch: "main" }, ...over,
});
const artifacts = () => NAMES.map((name, i) => artifact(name, i));
const runsPage = (...rows: unknown[]) => ({ total_count: rows.length, workflow_runs: rows });
const filesPage = (rows: unknown[]) => ({ total_count: rows.length, artifacts: rows });

/** Runs the script; each poll of the run list gets the next of `polls`, the last one again after that. */
function find(t: TestContext, polls: unknown[], held: unknown = filesPage(artifacts()), commit = sha) {
  const cwd = mkdtempSync(join(tmpdir(), "test-build-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, "pages.json"), JSON.stringify({ [list]: polls, [files]: [held] }));
  writeFileSync(join(cwd, "output"), "");
  writeFileSync(join(cwd, "gh"), `#!/usr/bin/env python3
import json, os, sys
assert sys.argv[1:6] == ["api", "--hostname", "github.com", "--method", "GET"]
prefix = "repos/${repo}/actions/"
assert len(sys.argv) == 7 and sys.argv[6].startswith(prefix)
key = sys.argv[6][len(prefix):]
answers = json.load(open("pages.json"))[key]
seen = os.path.exists("polls") and open("polls").read() or ""
if "/runs?" in key:
    open("polls", "a").write("x")
answer = answers[min(len(seen) if "/runs?" in key else 0, len(answers) - 1)]
if answer is None:
    sys.exit(1)
print(json.dumps(answer))
`, { mode: 0o755 });
  // The real entry of the script, with a clock that only its own sleep moves. subprocess is imported
  // first, so it keeps the real one: on Linux it sleeps, too, while it waits for gh.
  const clock = `
import json, os, pathlib, re, runpy, subprocess, sys, types
now = [0.0]
def sleep(seconds):
    now[0] += seconds
sys.modules["time"] = types.SimpleNamespace(monotonic=lambda: now[0], sleep=sleep)
runpy.run_path(sys.argv[1], run_name="__main__")
print("slept", int(now[0]))
`;
  const out = spawnSync("python3", ["-I", "-B", "-c", clock, join(folder, "test_build.py")], {
    cwd, encoding: "utf8", env: { PATH: cwd + ":" + process.env.PATH, HOME: cwd, SHA: commit, GITHUB_OUTPUT: join(cwd, "output") },
  });
  assert.equal(out.status, 0, out.stderr);
  return { output: readFileSync(join(cwd, "output"), "utf8"), text: out.stdout, slept: Number(/^slept (\d+)$/m.exec(out.stdout)![1]) };
}

/** Nothing is reused: the output is empty, so the deploy workflows build the commit themselves. */
function rebuilds(t: TestContext, reason: string, polls: unknown[], held?: unknown, commit?: string) {
  const got = find(t, polls, held, commit);
  assert.equal(got.output, "build_run=\n", reason);
  assert.match(got.text, new RegExp(`^::warning::.* \\(${reason}\\)`, "m"));
  return got;
}

test("a complete successful build of the commit on main is reused", (t) => {
  const got = find(t, [runsPage(run())]);
  assert.equal(got.output, `build_run=${id}\n`);
  assert.equal(got.slept, 0);
  assert.doesNotMatch(got.text, /::warning::/);
});

for (const [name, over, reason] of [
  ["another commit", { head_sha: other }, "wrong_source"],
  ["another branch", { head_branch: "topic" }, "wrong_source"],
  ["another workflow", { path: ".github/workflows/checks.yml" }, "wrong_source"],
  ["another repository", { repository: { full_name: "other/iamreal" } }, "wrong_source"],
  ["a fork's commit", { head_repository: { full_name: "other/iamreal" } }, "wrong_source"],
  ["a pull request", { event: "pull_request" }, "wrong_source"],
  ["a start by hand", { event: "workflow_dispatch" }, "wrong_source"],
  ["a second attempt", { run_attempt: 2 }, "wrong_attempt"],
  ["a second attempt still running", { run_attempt: 2, status: "in_progress", conclusion: null }, "wrong_attempt"],
  ["a failure", { conclusion: "failure" }, "build_not_successful"],
  ["a cancelled build", { conclusion: "cancelled" }, "build_not_successful"],
  ["a timed out build", { conclusion: "timed_out" }, "build_not_successful"],
  ["a skipped build", { conclusion: "skipped" }, "build_not_successful"],
  ["an unknown status", { status: "other", conclusion: null }, "build_not_successful"],
] as const) {
  test(`a build is not reused: ${name}`, (t) => {
    assert.equal(rebuilds(t, reason, [runsPage(run(over))]).slept, 0);
  });
}

test("no build, two builds, an unreadable answer or an invalid commit reuse nothing", (t) => {
  rebuilds(t, "no_single_build", [runsPage()]);
  rebuilds(t, "no_single_build", [runsPage(run(), run({ id: 71 }))]);
  rebuilds(t, "api_error", [null]);
  rebuilds(t, "insufficient_evidence", [{}]);
  rebuilds(t, "insufficient_evidence", [runsPage(run({ repository: null }))]);
  rebuilds(t, "invalid_commit", [runsPage(run())], undefined, "main");
});

test("the artifacts must be exactly the five of this run, whole and not expired", (t) => {
  const reused = [runsPage(run())];
  for (let i = 0; i < NAMES.length; i++) {
    rebuilds(t, "wrong_artifacts", reused, filesPage(artifacts().filter((_, j) => j !== i)));
  }
  rebuilds(t, "wrong_artifacts", reused, filesPage([...artifacts(), artifact("extra", 5)]));
  rebuilds(t, "wrong_artifacts", reused, filesPage([...artifacts(), artifact("worker-build", 5)]));
  // Circuit keys the web job kept for later builds are beside the build, not of it (#2179).
  const keys = artifact("keys", 6, { name: "circuit-keys-v1-" + "0".repeat(64) });
  assert.equal(find(t, reused, filesPage([...artifacts(), keys])).output, `build_run=${id}\n`);
  rebuilds(t, "wrong_artifacts", reused, filesPage([...artifacts().slice(1), keys]));
  for (const over of [
    { name: `worker-build-${other}-${id}-1` }, { name: `worker-build-${sha}-71-1` }, { name: `worker-build-${sha}-${id}-2` },
    { expired: true }, { expired: null }, { size_in_bytes: 0 },
    { workflow_run: { id: 71, head_sha: sha, head_branch: "main" } }, { workflow_run: { id, head_sha: other, head_branch: "main" } },
    { workflow_run: { id, head_sha: sha, head_branch: "topic" } },
  ]) {
    rebuilds(t, "wrong_artifacts", reused, filesPage([artifact("worker-build", 0, over), ...artifacts().slice(1)]));
  }
  rebuilds(t, "incomplete_pages", reused, { total_count: 6, artifacts: artifacts() });
  rebuilds(t, "api_error", reused, null);
});

test("a build still running is waited for, ten minutes at most", (t) => {
  const running = runsPage(run({ status: "in_progress", conclusion: null }));
  for (const status of ["queued", "pending", "in_progress", "waiting", "requested"]) {
    const got = find(t, [runsPage(run({ status, conclusion: null })), running, runsPage(run())]);
    assert.equal(got.output, `build_run=${id}\n`, status);
    assert.equal(got.slept, 60);
  }
  rebuilds(t, "build_not_successful", [running, runsPage(run({ conclusion: "failure" }))]);
  assert.equal(rebuilds(t, "still_running", [running]).slept, 600);
});
