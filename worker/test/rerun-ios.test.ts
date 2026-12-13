// .github/workflows/rerun-ios.sh, run the way rerun-ios.yml runs it (#869),
// with curl replaced by a stand-in that answers as GitHub's REST API answers
// for a run, its jobs, the runs of checks-ios.yml and a re-run.
// The workflow itself is checked by test/workflows.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";
import { IOS_RUNNER, RERUN_IOS_SCRIPT, jobsIn } from "./workflows.ts";

/** The jobs of the iOS check, as checks-ios.yml has them. */
const IOS_JOBS = jobsIn(readFileSync(join(WORKER_DIR, "..", ".github", "workflows", "checks-ios.yml"), "utf8"));

const SCRIPT = join(WORKER_DIR, "..", ".github", "workflows", RERUN_IOS_SCRIPT);
const API = "https://api.github.com/repos/iamreal-tw/iamreal/actions";
const ID = "46907508236";
const RUN_URL = `${API}/runs/${ID}`;
const JOBS_URL = `${API}/runs/${ID}/attempts/1/jobs?per_page=100`;
const RUNS_URL = `${API}/workflows/checks-ios.yml/runs?event=pull_request&per_page=100`;
const RERUN = `POST ${API}/runs/${ID}/rerun-failed-jobs`;

/**
 * A stand-in for curl, put first on PATH: it writes down each call (method,
 * url, arguments, and what it read from stdin) as a line of JSON, and answers
 * with what ANSWERS (JSON, by "METHOD url") says, nothing for null. A call
 * ANSWERS does not have fails as curl does with --fail on an error of the
 * server (22), with GitHub's answer when --fail-with-body asks for it.
 */
const CURL = String.raw`#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
const stdin = args.includes("@-") ? fs.readFileSync(0, "utf8") : "";
const url = args.find((a) => a.startsWith("https://"));
const method = args.includes("--request") ? args[args.indexOf("--request") + 1] : "GET";
fs.appendFileSync(process.env.CURL_LOG, JSON.stringify({ call: method + " " + url, args, stdin }) + "\n");
const answer = JSON.parse(process.env.ANSWERS)[method + " " + url];
if (answer === undefined) {
  if (args.includes("--fail-with-body")) process.stdout.write(JSON.stringify({ message: "Resource not accessible by integration" }));
  process.stderr.write("curl: (22) The requested URL returned error: 403\n");
  process.exit(22);
}
if (answer !== null) process.stdout.write(JSON.stringify(answer));
`;

type Fields = Record<string, unknown>;

const HTML_URL = `https://github.com/iamreal-tw/iamreal/actions/runs/${ID}`;
/** The run whose job no runner took, with the fields the script reads, as GitHub gave them for run 46907508236, attempt 1. */
const RUN: Fields = { id: Number(ID), path: ".github/workflows/checks-ios.yml", event: "pull_request", status: "completed", conclusion: "failure", run_attempt: 1, run_number: 405, head_branch: "chore/x", head_repository: { id: 1 }, html_url: HTML_URL };
/** Its jobs on macOS machines: cancelled, on no runner. */
const JOB: Fields = { name: "ios-tests", status: "completed", conclusion: "cancelled", runner_id: 0, runner_name: "", steps: [] };
const BUILDS: Fields = { ...JOB, name: "ios-builds" };
const PROOF: Fields = { ...JOB, name: "ios-card-proof" };
const PROOF_PASSED: Fields = { ...PROOF, conclusion: "success", runner_id: 1000006259 };
/** The same job as a runner ended it. */
const on = (job: Fields, conclusion: string | null): Fields => ({ ...job, conclusion, runner_id: 1000006258, runner_name: "GitHub Actions 1000006258" });
/** The job that is the aggregate check, on a Linux machine: failed, because a job did not pass. */
const CHECK: Fields = { ...on(JOB, "failure"), name: "ios" };
/** The job that selects the reverse tests by path (#1084), on a Linux machine: passed. */
const CHANGES: Fields = { ...on(JOB, "success"), name: "changes" };
/** The job that needs it (comment-ios), skipped, with the fields GitHub gave for the one of run 46963625747. */
const SKIPPED: Fields = { name: "comment-ios", status: "completed", conclusion: "skipped", runner_id: null, runner_name: null, steps: [] };

/** Runs the script as the job does, with GitHub's answers: its result and the calls it made. */
function rerun(t: { after: (f: () => void) => void }, given: { run?: Fields; jobs?: Fields[]; runs?: Fields[]; answers?: Fields; args?: string[] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-rerun-ios-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "curl"), CURL, { mode: 0o755 });
  const log = join(dir, "curl.log");
  const summary = join(dir, "summary");
  const run = { ...RUN, ...given.run };
  const answers = {
    [`GET ${RUN_URL}`]: run,
    [`GET ${JOBS_URL}`]: { jobs: given.jobs ?? [CHANGES, JOB, BUILDS, PROOF, CHECK, SKIPPED] },
    [`GET ${RUNS_URL}`]: { workflow_runs: given.runs ?? [run] },
    [RERUN]: {},
    ...given.answers,
  };
  const r = spawnSync("bash", [SCRIPT, ...(given.args ?? [ID])], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: dir,
      CURL_LOG: log,
      ANSWERS: JSON.stringify(answers),
      GH_TOKEN: "ghs_a-token-of-the-test",
      GITHUB_API_URL: "https://api.github.com",
      GITHUB_REPOSITORY: "iamreal-tw/iamreal",
      GITHUB_STEP_SUMMARY: summary,
    },
  });
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { call: string; args: string[]; stdin: string }) : [];
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, summary: existsSync(summary) ? readFileSync(summary, "utf8") : "", calls, reran: calls.some((c) => c.call.startsWith("POST ")) };
}

test("rerun-ios.sh: a check no runner took is run again, once", (t) => {
  const r = rerun(t);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(r.calls.map((c) => c.call), [`GET ${RUN_URL}`, `GET ${JOBS_URL}`, `GET ${RUNS_URL}`, RERUN]);
  assert.ok(r.summary.includes(HTML_URL), r.summary);
  // Only the reads are tried again by curl: a re-run GitHub took and did not answer would be refused the second time.
  assert.deepEqual(r.calls.map((c) => c.args.includes("--retry")), [true, true, true, false]);
  for (const c of r.calls) {
    // The token goes to curl through stdin, as a header, never on its command line.
    assert.ok(!c.args.join(" ").includes("ghs_a-token-of-the-test"));
    assert.match(c.stdin, /^Authorization: Bearer ghs_a-token-of-the-test$/m);
  }
});

test("rerun-ios.sh: one job no runner took, the other passed: what did not pass is run again", (t) => {
  for (const jobs of [
    [on(JOB, "success"), BUILDS, CHECK, SKIPPED],
    [JOB, on(BUILDS, "success"), CHECK, SKIPPED],
    // No runner took the aggregate check either.
    [on(JOB, "success"), BUILDS, { ...JOB, name: "ios" }, SKIPPED],
  ]) {
    const r = rerun(t, { jobs: [...jobs, PROOF_PASSED] });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.calls.at(-1)!.call, RERUN, JSON.stringify(jobs));
  }
});

test("rerun-ios.sh: an untaken proof job can be retried, a missing or failed proof job cannot", (t) => {
  const suitePassed = on(JOB, "success");
  const buildsPassed = on(BUILDS, "success");
  assert.equal(rerun(t, { jobs: [CHANGES, suitePassed, buildsPassed, PROOF, CHECK, SKIPPED] }).reran, true);
  assert.equal(rerun(t, { jobs: [CHANGES, JOB, buildsPassed, CHECK, SKIPPED] }).reran, false);
  assert.equal(rerun(t, { jobs: [CHANGES, JOB, buildsPassed, on(PROOF, "failure"), CHECK, SKIPPED] }).reran, false);
});

test("rerun-ios.sh: the aggregate and comment are ignored, but the Linux verifier result is counted", (t) => {
  assert.deepEqual(Object.entries(IOS_JOBS).filter(([, job]) => job["runs-on"] !== IOS_RUNNER).map(([name]) => name), ["changes", "ios-card-proof-verify", "ios", "comment-ios"]);
  assert.match(readFileSync(SCRIPT, "utf8"), /map\(select\(\.name != "ios" and \.name != "comment-ios"\) \|/);
  const jobs = [CHANGES, JOB, on(BUILDS, "success"), PROOF_PASSED, { ...on(JOB, "failure"), name: "ios-card-proof-verify" }, CHECK, SKIPPED];
  assert.equal(rerun(t, { jobs }).reran, false);
});

test("rerun-ios.sh: retries untaken jobs in the split proof flow and preserves real failures", (t) => {
  assert.deepEqual(Object.entries(IOS_JOBS).filter(([, job]) => job["runs-on"] === IOS_RUNNER).map(([name]) => name),
    ["ios-tests", "ios-builds", "ios-card-proof-build", "ios-card-proof"]);
  const common = [CHANGES, on(JOB, "success"), on(BUILDS, "success"), CHECK, SKIPPED];
  const proofBuild = { ...JOB, name: "ios-card-proof-build" };
  const proofSkipped = { ...SKIPPED, name: "ios-card-proof" };
  const verifierSkipped = { ...SKIPPED, name: "ios-card-proof-verify" };
  assert.equal(rerun(t, { jobs: [...common, proofBuild, proofSkipped, verifierSkipped] }).reran, true);
  assert.equal(rerun(t, { jobs: [...common, on(proofBuild, "success"), PROOF, verifierSkipped] }).reran, true);
  assert.equal(rerun(t, { jobs: [...common, proofBuild, proofSkipped] }).reran, false);
  assert.equal(rerun(t, { jobs: [...common, proofBuild, proofSkipped, on(verifierSkipped, "failure")] }).reran, false);
  assert.equal(rerun(t, { jobs: [...common, on(proofBuild, "cancelled"), proofSkipped, verifierSkipped] }).reran, false);
  assert.equal(rerun(t, { jobs: [...common, on(proofBuild, "success"), proofSkipped, verifierSkipped] }).reran, false);
});

test("rerun-ios.sh: a missing runner for the shared simulator build blocks both consumers (#1379)", (t) => {
  const build = { ...JOB, name: "ios-card-proof-build" };
  const blocked = ["ios-tests", "ios-builds", "ios-card-proof", "ios-card-proof-verify"].map(name => ({ ...SKIPPED, name }));
  const jobs = [CHANGES, CHECK, SKIPPED, ...blocked];
  assert.equal(rerun(t, { jobs: [...jobs, build] }).reran, true);
  for (const conclusion of ["failure", "cancelled", "success"]) {
    assert.equal(rerun(t, { jobs: [...jobs, on(build, conclusion)] }).reran, false);
  }
  for (const job of [CHANGES, ...blocked]) {
    assert.equal(rerun(t, { jobs: [...jobs.filter(j => j !== job), build] }).reran, false);
    assert.equal(rerun(t, { jobs: [...jobs.map(j => j === job ? on(j, "failure") : j), build] }).reran, false);
  }
});

test("rerun-ios.sh: any other run is left as it is", (t) => {
  for (const [what, given] of Object.entries<Parameters<typeof rerun>[1]>({
    "already run again": { run: { run_attempt: 2 } },
    "running again": { run: { status: "in_progress", conclusion: null } },
    "replaced by a newer push, or cancelled by hand": { run: { conclusion: "cancelled" } },
    passed: { run: { conclusion: "success" } },
    "another workflow, whatever its name": { run: { path: ".github/workflows/upload-ios.yml" } },
    "not a pull request's": { run: { event: "workflow_dispatch" } },
    "the tests failed, the builds passed": { jobs: [on(JOB, "failure"), on(BUILDS, "success"), CHECK, SKIPPED, PROOF_PASSED] },
    "both failed": { jobs: [on(JOB, "failure"), on(BUILDS, "failure"), CHECK, SKIPPED, PROOF_PASSED] },
    "the tests failed, and no runner took the builds": { jobs: [on(JOB, "failure"), BUILDS, CHECK, SKIPPED, PROOF_PASSED] },
    "the builds failed, and no runner took the tests": { jobs: [JOB, on(BUILDS, "failure"), CHECK, SKIPPED, PROOF_PASSED] },
    "the tests ran out of time, and no runner took the builds": { jobs: [on(JOB, "timed_out"), BUILDS, CHECK, SKIPPED, PROOF_PASSED] },
    "the tests were cancelled on a runner, and no runner took the builds": { jobs: [on(JOB, "cancelled"), BUILDS, CHECK, SKIPPED, PROOF_PASSED] },
    "the tests have no result, and no runner took the builds": { jobs: [on(JOB, null), BUILDS, CHECK, SKIPPED, PROOF_PASSED] },
    "the tests were skipped, and no runner took the builds": { jobs: [{ ...JOB, conclusion: "skipped" }, BUILDS, CHECK, SKIPPED, PROOF_PASSED] },
    "no runner took the builds, and the tests are not there": { jobs: [BUILDS, CHECK, SKIPPED, PROOF_PASSED] },
    "no runner took the tests, and the builds are not there, only a job with a longer name": { jobs: [JOB, { ...BUILDS, name: "ios-builds-2" }, CHECK, SKIPPED, PROOF_PASSED] },
    "the changes job failed, so the builds were skipped, and no runner took the tests": { jobs: [on(CHANGES, "failure"), JOB, { ...BUILDS, conclusion: "skipped" }, CHECK, SKIPPED, PROOF_PASSED] },
    "no job": { jobs: [] },
    "every job skipped": { jobs: [SKIPPED] },
    "both passed and no runner took the aggregate check": { jobs: [on(JOB, "success"), on(BUILDS, "success"), { ...JOB, name: "ios" }, SKIPPED, PROOF_PASSED] },
    "all passed and no runner took the one that comments": { jobs: [on(JOB, "success"), on(BUILDS, "success"), on({ ...JOB, name: "ios" }, "success"), { ...JOB, name: "comment-ios" }, PROOF_PASSED] },
    "a newer run of the same branch, which the re-run would cancel": { runs: [{ ...RUN, id: 8, run_number: 406 }, RUN] },
  })) {
    const r = rerun(t, given);
    assert.equal(r.status, 0, `${what}: ${r.stdout}${r.stderr}`);
    assert.equal(r.reran, false, what);
    assert.match(r.stdout, /^Not run again: /m, what);
    assert.equal(r.summary, "", what);
  }
});

test("rerun-ios.sh: newer runs of other branches, and older ones of the same, do not keep it from running again", (t) => {
  const runs = [
    { ...RUN, id: 8, run_number: 406, head_branch: "chore/y" },
    { ...RUN, id: 9, run_number: 407, head_repository: { id: 2 } },
    RUN,
    { ...RUN, id: 6, run_number: 404 },
  ];
  const r = rerun(t, { runs });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.reran, true);
});

test("rerun-ios.sh: when GitHub does not answer, or answers something else, it fails and runs nothing again", (t) => {
  for (const call of [`GET ${RUN_URL}`, `GET ${JOBS_URL}`, `GET ${RUNS_URL}`]) {
    for (const answer of [undefined, null, { message: "Not Found" }]) {
      const r = rerun(t, { answers: { [call]: answer } });
      const what = `${call} ${JSON.stringify(answer)}`;
      assert.notEqual(r.status, 0, what);
      assert.match(r.stdout, /^::error::/m, what);
      assert.equal(r.reran, false, what);
    }
  }
  const refused = rerun(t, { answers: { [RERUN]: undefined } });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout, /^::error::/m);
  assert.match(refused.stderr, /Resource not accessible by integration/);
  assert.equal(refused.summary, "");
});

test("rerun-ios.sh: without a run's number it asks nothing", (t) => {
  for (const args of [[], [""], ["x"], ["1/../2"], [`${ID}\n::warning::y`], [ID, "more"]]) {
    const r = rerun(t, { args });
    assert.notEqual(r.status, 0, JSON.stringify(args));
    assert.deepEqual(r.calls, [], JSON.stringify(args));
    assert.ok(!r.stdout.split("\n").some((l) => l.startsWith("::warning::")), r.stdout);
  }
});
