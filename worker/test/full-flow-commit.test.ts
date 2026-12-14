// .github/workflows/full-flow-commit.sh, run the way the first job of the
// four upload workflows runs it (#837): with curl replaced by a stand-in
// that answers as GitHub's REST API answers "List commit statuses for a
// reference". The workflows themselves are checked by
// test/workflows.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";
import { FULL_FLOW_COMMIT_SCRIPT } from "./workflows.ts";

const SCRIPT = join(WORKER_DIR, "..", ".github", "workflows", FULL_FLOW_COMMIT_SCRIPT);
const SHA = "0123456789abcdef0123456789abcdef01234567";

/**
 * A stand-in for curl, put first on PATH: it writes down each call (its
 * arguments, and what it read from stdin) as a line of JSON, and answers
 * with the file FAKE_ANSWER, or, when FAKE_EXIT is set, with GitHub's answer
 * to a token that may not read the statuses and curl's exit code for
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

/** A status as the API lists it, with the fields the script reads. */
const round = "https://github.com/iamreal-tw/iamreal/actions/runs/42/attempts/1";
const status = (id: number, state: string, more: Record<string, unknown> = {}) => ({ id, state, context: "full-flow", description: "", target_url: round, ...more });

/** Runs the script as the job does, with curl replaced (answering with these statuses, or with `answer` as it is): its result, what it wrote to the run's summary and the calls it made. */
function check(t: { after: (f: () => void) => void }, args: string[], statuses: unknown[], fakeExit = "", answer = JSON.stringify(statuses)) {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-full-flow-commit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "curl"), CURL, { mode: 0o755 });
  const log = join(dir, "curl.log");
  const summary = join(dir, "summary");
  writeFileSync(join(dir, "answer"), answer);
  const r = spawnSync("bash", [SCRIPT, ...args], {
    cwd: dir,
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
      GITHUB_STEP_SUMMARY: summary,
    },
  });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Call) : [];
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, summary: existsSync(summary) ? readFileSync(summary, "utf8") : "", calls };
}

test("full-flow-commit.sh: a commit whose latest full-flow status is success goes on", (t) => {
  // The latest is the one with the greatest id, wherever it is in the answer; statuses of other contexts do not count.
  for (const statuses of [[status(3, "success")], [status(9, "success"), status(5, "failure"), status(4, "pending")], [status(5, "failure"), status(9, "success")], [status(12, "failure", { context: "other" }), status(9, "success")]]) {
    const r = check(t, [SHA], statuses);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`full-flow is success on ${SHA}`));
    assert.match(r.summary, new RegExp(SHA));
    // One call: the statuses of that commit.
    assert.equal(r.calls.length, 1);
    const url = new URL(r.calls[0]!.url);
    assert.equal(url.origin + url.pathname, `https://api.github.com/repos/iamreal-tw/iamreal/commits/${SHA}/statuses`);
    // The token goes to curl through stdin, as a header, never on its command line.
    assert.ok(!r.calls[0]!.args.join(" ").includes("ghs_a-token-of-the-test"));
    assert.match(r.calls[0]!.stdin, /^Authorization: Bearer ghs_a-token-of-the-test$/m);
  }
});

test("full-flow-commit.sh: the latest success must link to the verified round, even if an earlier one did", (t) => {
  for (const target_url of [
    "https://github.com/iamreal-tw/iamreal/blob/main/.github/full-flow/README.md",
    null, round.replace("iamreal-tw", "another"), round.replace("attempts/1", "attempts/2"), round + "\n",
  ]) {
    const r = check(t, [SHA], [status(9, "success", { target_url }), status(5, "success")]);
    assert.equal(r.status, 1, String(target_url));
    assert.match(r.stdout, /verified round/);
    assert.equal(r.summary, "");
  }
});

test("full-flow-commit.sh: a commit with no full-flow status stops, saying so", (t) => {
  for (const statuses of [[], [status(3, "success", { context: "other" })], [status(3, "success", { context: "full-flow-2" })]]) {
    const r = check(t, [SHA], statuses);
    assert.equal(r.status, 1, JSON.stringify(statuses));
    assert.match(r.stdout, new RegExp(`^::error::${SHA} has no full-flow status`, "m"));
    assert.equal(r.summary, "");
  }
});

test("full-flow-commit.sh: a commit whose latest full-flow status is not success stops, saying which", (t) => {
  for (const state of ["failure", "error", "pending"]) {
    const r = check(t, [SHA], [status(9, state), status(5, "success")]);
    assert.equal(r.status, 1, state);
    assert.match(r.stdout, new RegExp(`^::error::full-flow is ${state} on ${SHA}, not success`, "m"));
    assert.equal(r.summary, "");
  }
});

test("full-flow-commit.sh: what a status carries starts no workflow command", (t) => {
  const r = check(t, [SHA], [status(9, "failure\n::add-mask::x", { target_url: "x\n::warning::y", description: "\n::warning::z" })]);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.split("\n").filter((l) => l.startsWith("::")).map((l) => l.split("::")[1]), ["error"], r.stdout);
  assert.doesNotMatch(r.stdout, /add-mask|warning/);
});

test("full-flow-commit.sh: what is not a whole SHA stops before GitHub is asked", (t) => {
  for (const commit of ["", "main", "HEAD", SHA.slice(0, 7), SHA.toUpperCase(), `${SHA}0`, `${SHA}\n::add-mask::x`, `${SHA}/../x`]) {
    const r = check(t, [commit], [status(3, "success")]);
    assert.equal(r.status, 1, JSON.stringify(commit));
    assert.deepEqual(r.stdout.split("\n").filter((l) => l.startsWith("::")).map((l) => l.split("::")[1]), ["error"], r.stdout);
    assert.equal(r.calls.length, 0, JSON.stringify(commit));
  }
  for (const args of [[], [SHA, "more"]]) {
    const r = check(t, args, [status(3, "success")]);
    assert.equal(r.status, 2, JSON.stringify(args));
    assert.equal(r.calls.length, 0);
  }
});

test("full-flow-commit.sh: an answer of GitHub that is not a list of statuses stops, with the answer", (t) => {
  const r = check(t, [SHA], [], "", JSON.stringify({ message: "Not Found" }));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^::error::GitHub's answer for the statuses of [0-9a-f]{40} is not a list of statuses/m);
  assert.match(r.stderr, /^  \{"message":"Not Found"\}$/m);
});

test("full-flow-commit.sh: when GitHub does not answer, it stops, with GitHub's answer", (t) => {
  const r = check(t, [SHA], [], "22");
  assert.notEqual(r.status, 0);
  assert.match(r.stdout, /^::error::could not read the statuses of [0-9a-f]{40}/m);
  assert.match(r.stdout + r.stderr, /Resource not accessible by integration/);
  assert.equal(r.summary, "");
});
