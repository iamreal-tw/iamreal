// .github/workflows/tested-commit.sh, run the way the first job of
// upload-android.yml and upload-ios.yml runs it (#641, ADR-0040): in a git repository made here,
// with main and a branch off it, and with curl replaced by a stand-in that
// answers as GitHub's REST API answers "List workflow runs for a workflow".
// The workflows themselves are checked by test/workflows.test.ts.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";
import { TESTED_COMMIT_SCRIPT } from "./workflows.ts";

const SCRIPT = join(WORKER_DIR, "..", ".github", "workflows", TESTED_COMMIT_SCRIPT);

/**
 * A stand-in for curl, put first on PATH: it writes down each call (its
 * arguments, and what it read from stdin) as a line of JSON, and answers
 * with the file FAKE_ANSWER, or, when FAKE_EXIT is set, with GitHub's answer
 * to a token that may not read the runs and curl's exit code for
 * --fail-with-body (22).
 */
const CURL = String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const stdin = args.includes("@-") ? fs.readFileSync(0, "utf8") : "";
const url = args.find((a) => a.startsWith("https://"));
fs.appendFileSync(process.env.CURL_LOG, JSON.stringify({ args, stdin, url }) + "\n");
if (process.env.FAKE_EXIT) {
  process.stdout.write(JSON.stringify({ message: "Resource not accessible by integration", status: "403" }));
  process.exit(Number(process.env.FAKE_EXIT));
}
process.stdout.write(fs.readFileSync(process.env.FAKE_ANSWER, "utf8"));
`;

type Call = { args: string[]; stdin: string; url: string };

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.com", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.com" } }).trim();

/**
 * A repository as the job checks it out: main with two commits, HEAD at the
 * second (where the run started), and a commit on a branch off the first,
 * which is not in main's history.
 */
function repository(t: { after: (f: () => void) => void }): { dir: string; first: string; head: string; branch: string } {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-tested-commit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo");
  mkdirSync(repo);
  git(repo, "init", "--quiet", "--initial-branch=main");
  const commit = (message: string): string => {
    writeFileSync(join(repo, "file"), message);
    git(repo, "add", "file");
    git(repo, "commit", "--quiet", "-m", message);
    return git(repo, "rev-parse", "HEAD");
  };
  const first = commit("first");
  git(repo, "switch", "--quiet", "-c", "elsewhere");
  const branch = commit("on a branch");
  git(repo, "switch", "--quiet", "main");
  const head = commit("second");
  return { dir, first, head, branch };
}

/** A run as the API lists it, with the fields the script reads. */
const run = (headSha: string, more: Record<string, unknown> = {}) => ({
  id: 7,
  head_sha: headSha,
  head_branch: "main",
  event: "workflow_dispatch",
  status: "completed",
  conclusion: "success",
  html_url: "https://github.com/iamreal-tw/iamreal/actions/runs/7",
  ...more,
});

/** Runs the script as the job does, in the repository, with curl replaced (answering with these runs, or with `answer` as it is): its result, what it wrote to GITHUB_OUTPUT and the calls it made. */
function check(dir: string, args: string[], runs: unknown[], fakeExit = "", answer = JSON.stringify({ total_count: runs.length, workflow_runs: runs })) {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "curl"), CURL, { mode: 0o755 });
  const log = join(dir, "curl.log");
  const output = join(dir, "output");
  const summary = join(dir, "summary");
  for (const f of [log, output, summary]) rmSync(f, { force: true });
  writeFileSync(join(dir, "answer"), answer);
  const r = spawnSync("bash", [SCRIPT, ...args], {
    cwd: join(dir, "repo"),
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: dir,
      CURL_LOG: log,
      FAKE_ANSWER: join(dir, "answer"),
      FAKE_EXIT: fakeExit,
      GH_TOKEN: "ghs_a-token-of-the-test",
      GITHUB_API_URL: "https://api.github.com",
      GITHUB_REPOSITORY: "iamreal-tw/iamreal",
      GITHUB_OUTPUT: output,
      GITHUB_STEP_SUMMARY: summary,
    },
  });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Call) : [];
  const read = (f: string): string => (existsSync(f) ? readFileSync(f, "utf8") : "");
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, output: read(output), summary: read(summary), calls };
}

test("tested-commit.sh: a commit of main that the test app's upload succeeded on is handed on, in full", (t) => {
  const { dir, head, first } = repository(t);
  const r = check(dir, ["upload-android-test.yml", head], [run(head)]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.output, `commit=${head}\n`);
  assert.match(r.stdout, new RegExp(`${head}.*upload-android-test\\.yml.*https://github\\.com/iamreal-tw/iamreal/actions/runs/7`));
  assert.match(r.summary, new RegExp(head));
  // One call: the runs of the test app's upload on main, for that commit, that succeeded.
  assert.equal(r.calls.length, 1);
  const url = new URL(r.calls[0]!.url);
  assert.equal(url.origin + url.pathname, "https://api.github.com/repos/iamreal-tw/iamreal/actions/workflows/upload-android-test.yml/runs");
  assert.equal(url.searchParams.get("head_sha"), head);
  assert.equal(url.searchParams.get("branch"), "main");
  assert.equal(url.searchParams.get("status"), "success");
  // The token goes to curl through stdin, as a header, never on its command line.
  assert.ok(!r.calls[0]!.args.join(" ").includes("ghs_a-token-of-the-test"));
  assert.match(r.calls[0]!.stdin, /^Authorization: Bearer ghs_a-token-of-the-test$/m);

  // An older commit of main, given abbreviated as GitHub shows it: the whole SHA is what is looked up and handed on.
  const older = check(dir, ["upload-ios-test.yml", first.slice(0, 7)], [run(first)]);
  assert.equal(older.status, 0, older.stdout + older.stderr);
  assert.equal(older.output, `commit=${first}\n`);
  assert.equal(new URL(older.calls[0]!.url).searchParams.get("head_sha"), first);
  assert.match(older.calls[0]!.url, /\/actions\/workflows\/upload-ios-test\.yml\/runs\?/);
});

test("tested-commit.sh: a commit that is not in main's history stops before GitHub is asked, saying so", (t) => {
  const { dir, branch } = repository(t);
  const r = check(dir, ["upload-android-test.yml", branch], [run(branch)]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, new RegExp(`^::error::${branch} is not in main's history`, "m"));
  assert.equal(r.output, "");
  assert.equal(r.calls.length, 0);
});

test("tested-commit.sh: a commit of main the test app's upload has not succeeded on stops, saying so", (t) => {
  const { dir, head, first } = repository(t);
  for (const runs of [
    [],
    // What the API was asked to leave out, if it did not: another commit, a run that failed, one off main.
    [run(first)],
    [run(head, { conclusion: "failure" })],
    [run(head, { conclusion: null, status: "in_progress" })],
    [run(head, { head_branch: "elsewhere" })],
  ]) {
    const r = check(dir, ["upload-android-test.yml", head], runs);
    assert.equal(r.status, 1, JSON.stringify(runs));
    assert.match(r.stdout, new RegExp(`^::error::upload-android-test\\.yml has not succeeded on ${head}`, "m"), JSON.stringify(runs));
    assert.equal(r.output, "", JSON.stringify(runs));
  }
});

test("tested-commit.sh: what is not a commit's SHA, or no commit of the repository, stops before git or GitHub is asked about it", (t) => {
  const { dir, head } = repository(t);
  for (const commit of ["", "main", "HEAD", "HEAD~1", "--all", head.toUpperCase(), head.slice(0, 6), `${head}0`, `${head.slice(0, 7)} `, "0123456789abcdef0123456789abcdef01234567"]) {
    const r = check(dir, ["upload-android-test.yml", commit], [run(head)]);
    assert.equal(r.status, 1, JSON.stringify(commit));
    assert.match(r.stdout, /^::error::/m, JSON.stringify(commit));
    assert.equal(r.output, "", JSON.stringify(commit));
    assert.equal(r.calls.length, 0, JSON.stringify(commit));
  }
  assert.match(check(dir, ["upload-android-test.yml", "main"], []).stdout, /^::error::not a commit's SHA: main/m);
  assert.match(check(dir, ["upload-android-test.yml", "0123456789abcdef0123456789abcdef01234567"], []).stdout, /^::error::no commit 0123456789abcdef0123456789abcdef01234567 in this repository/m);
  // What whoever started the run gave is quoted in the one line of the stop: a newline in it starts no workflow command.
  for (const args of [["upload-android-test.yml", `${head}\n::add-mask::x`], [`x\n::warning::y`, head]]) {
    const r = check(dir, args, [run(head)]);
    assert.notEqual(r.status, 0);
    assert.deepEqual(r.stdout.split("\n").filter((l) => l.startsWith("::")).map((l) => l.split("::")[1]), ["error"], r.stdout);
  }
});

test("tested-commit.sh: an answer of GitHub that is not a list of runs stops, saying so, with the answer", (t) => {
  const { dir, head } = repository(t);
  const r = check(dir, ["upload-android-test.yml", head], [], "", JSON.stringify({ message: "Not Found" }));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^::error::GitHub's answer for the runs of upload-android-test\.yml is not a list of runs/m);
  assert.match(r.stderr, /^  \{"message":"Not Found"\}$/m);
  assert.equal(r.output, "");
});

test("tested-commit.sh: when GitHub does not answer, it stops, with GitHub's answer, and hands nothing on", (t) => {
  const { dir, head } = repository(t);
  const r = check(dir, ["upload-android-test.yml", head], [], "22");
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /^::error::could not read the runs of upload-android-test\.yml/m);
  assert.match(r.stdout + r.stderr, /Resource not accessible by integration/);
  assert.equal(r.output, "");
});

test("tested-commit.sh: without its two arguments, or with a workflow that is not a test app's upload, it asks nothing", (t) => {
  const { dir, head } = repository(t);
  for (const args of [[], ["upload-android-test.yml"], ["upload-android-test.yml", head, "more"], ["upload-android.yml", head], ["../x.yml", head], ["upload-android-test.yml?x=1", head]]) {
    const r = check(dir, args, [run(head)]);
    assert.notEqual(r.status, 0, JSON.stringify(args));
    assert.equal(r.output, "", JSON.stringify(args));
    assert.equal(r.calls.length, 0, JSON.stringify(args));
  }
});
