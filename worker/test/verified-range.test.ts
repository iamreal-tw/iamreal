// The candidate mode of changed-paths.sh (#1598) against real first-parent histories.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { CHANGED_PATHS_SCRIPT, CIRCUITS_PATHS } from "./workflows.ts";

const script = fileURLToPath(new URL(`../../${CHANGED_PATHS_SCRIPT}`, import.meta.url));

function history(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "candidate-range-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.invalid",
    GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.invalid",
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  function commit(files: Record<string, string>) {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true });
      writeFileSync(join(cwd, path), content);
    }
    git("add", "--all");
    git("commit", "-qm", "change");
    return git("rev-parse", "HEAD");
  }
  const push = () => git("update-ref", "refs/remotes/origin/main", "HEAD");
  const run = (base: string, sha: string, extra = {}) =>
    spawnSync("bash", [script, "candidate", base, sha], { cwd, env: { ...env, ...extra }, encoding: "utf8" });
  function range(base: string, sha: string) {
    const result = run(base, sha);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  return { cwd, git, commit, push, run, range };
}

test("one push includes a failed A and the circuit edit in B even though C undoes B", (t) => {
  const { commit, push, range } = history(t);
  const admin = "worker/admin-ui/accounts.tsx";
  const circuit = "circuits/card-proof/input.circom";
  const v = commit({ [admin]: "old", [circuit]: "old" });
  const a = commit({ [admin]: "failed candidate" });
  const b = commit({ [circuit]: "new" });
  const c = commit({ [circuit]: "old", [admin]: "fixed" });
  push();
  assert.deepEqual(range(v, c), {
    main: c, base: v, sha: c, commits: [a, b, c], paths: [circuit, admin],
    full: true, cold_rebuild: true, reasons: ["circuit-input"],
  });
});

test("the candidate must follow V on origin/main, not merely be reachable from a merge", (t) => {
  const { commit, git, push, range, run } = history(t);
  const v = commit({ "worker/src/admin/a.ts": "old" });
  git("checkout", "-qb", "topic");
  commit({ "circuits/transient": "not on main" });
  git("rm", "circuits/transient");
  const topic = commit({ "worker/admin-ui/a.tsx": "new" });
  git("checkout", "-q", "main");
  const parent = commit({ "worker/src/admin/a.ts": "new" });
  git("merge", "-q", "--no-ff", "-m", "merge", topic);
  const s = git("rev-parse", "HEAD");
  const later = commit({ "circuits/later": "not in S" });
  assert.notEqual(run(v, s).status, 0); // No origin/main yet.
  push();
  assert.deepEqual(range(v, s), {
    main: later, base: v, sha: s, commits: [parent, s], paths: ["worker/admin-ui/a.tsx", "worker/src/admin/a.ts"],
    full: true, cold_rebuild: false, reasons: [],
  });
  for (const [base, candidate] of [
    [v, topic], [topic, s], [later, s], [s, s], [v, "0".repeat(40)], ["0".repeat(40), s],
    [v, "HEAD"], [v, s.slice(0, 8)], ["", s],
  ] as const) {
    const result = run(base, candidate);
    assert.notEqual(result.status, 0, `${base}..${candidate}`);
    assert.equal(result.stdout, "");
  }
});

test("the first round includes the root and all later first-parent paths, even deletions", (t) => {
  const { commit, git, push, range } = history(t);
  const a = commit({ "worker/admin-ui/gone.ts": "old" });
  git("rm", "worker/admin-ui/gone.ts");
  const b = commit({ "worker/admin-ui/new.ts": "new" });
  push();
  assert.deepEqual(range("-", b), {
    main: b, base: null, sha: b, commits: [a, b], paths: ["worker/admin-ui/gone.ts", "worker/admin-ui/new.ts"],
    full: true, cold_rebuild: true, reasons: ["first"],
  });
});

test("deleted inputs and both sides of a rename survive spaces, newlines, tabs and non-ASCII", (t) => {
  const { commit, git, push, range } = history(t);
  const removed = "verifier/vk/old key";
  const from = "circuits/a file";
  const to = "worker/admin-ui/新\n::notice::a\tfile.ts";
  const v = commit({ [from]: "rename", [removed]: "remove", "worker/admin-ui/x.ts": "keep" });
  git("rm", removed);
  git("mv", from, to);
  const s = commit({});
  push();
  const result = range(v, s);
  assert.deepEqual(result.paths, [from, removed, to]);
  assert.deepEqual(result.reasons, ["circuit-input"]);
});

test("every CIRCUITS_PATHS pattern, tools, policy and unknown paths require a cold rebuild", (t) => {
  const { commit, push, range } = history(t);
  let base = commit({ "studio/src/accounts.ts": "old" });
  const cases = [
    ["studio/src/accounts.ts", []],
    ["worker/test/verified-checklist.json", ["tool-or-policy"]],
    [".github/workflows/changed-paths.sh", ["tool-or-policy"]],
    ["device-core/rust-toolchain.toml", ["tool-or-policy"]],
    ["unknown/path", ["unclassified"]],
    ["worker/admin-ui/build.sh", ["unclassified"]],
  ] as const;
  for (const [path, reasons] of cases) {
    const sha = commit({ [path]: "new" });
    push();
    const result = range(base, sha);
    assert.equal(result.full, true);
    assert.equal(result.cold_rebuild, reasons.length > 0, path);
    assert.deepEqual(result.reasons, reasons, path);
    base = sha;
  }
  const inputs = CIRCUITS_PATHS.map((pattern) => pattern.replace("/**", "/input"));
  const sha = commit(Object.fromEntries(inputs.map((file) => [file, ""])));
  push();
  const result = range(base, sha);
  assert.deepEqual(result.paths, inputs.sort());
  assert.deepEqual(result.reasons, ["circuit-input"]);
});

test("a failed comparison cannot return a partial or empty range", (t) => {
  const { cwd, commit, run, push } = history(t);
  const v = commit({ "worker/admin-ui/x.ts": "old" });
  const s = commit({ "worker/admin-ui/x.ts": "new" });
  push();
  writeFileSync(join(cwd, "git"), `#!/bin/sh
if [ "$2" = log ]; then printf 'worker/admin-ui/x.ts\\0'; exit 1; fi
PATH="$ORIGINAL_PATH" exec git "$@"
`, { mode: 0o755 });
  const result = run(v, s, { PATH: cwd + ":" + process.env.PATH, ORIGINAL_PATH: process.env.PATH });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /git log failed/);
  assert.equal(result.stdout, "");
});

test("a shallow boundary cannot stand in for the root on a first run", (t) => {
  const { cwd, commit, push, run } = history(t);
  commit({ "circuits/old": "old" });
  const s = commit({ "worker/admin-ui/item.ts": "new" });
  push();
  writeFileSync(join(cwd, ".git/shallow"), s + "\n");
  const result = run("-", s);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /complete history/);
  assert.equal(result.stdout, "");
});

test("the first-parent range reports every applicable reason once", (t) => {
  const { commit, push, range } = history(t);
  const sha = commit({
    ".github/circuits-paths.json": "rules",
    "worker/test/workflows.ts": "policy",
    "spec/vectors/poseidon2.json": "vector",
    "web/circuits/input": "input",
    "unknown": "unknown",
  });
  push();
  assert.deepEqual(range("-", sha).reasons, ["first", "circuit-input", "tool-or-policy", "unclassified"]);
});
