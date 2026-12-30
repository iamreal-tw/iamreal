// The production gate (#1607) against a GET-only fake GitHub and a real
// repository with an activation merge: fake tags and receipts, no upload. The
// clock is fake too: only the script's own sleep moves it (#2135).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const folder = ".github/workflows";
const repo = "iamreal-tw/iamreal";
const fullPath = folder + "/checks-verified-main.yml";
const pairPath = folder + "/deploy-verified-test.yml";
// Every commit of the fixture has this time, so the listing window is fixed.
const date = "2026-12-01T10:00:00Z";
const pairList = "workflows/deploy-verified-test.yml/runs?branch=main&created=2026-12-01T10:00:00Z..2026-12-08T10:00:00Z";
const web = "0f1e2d3c-4b5a-4968-8776-655443322110";
const studio = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const done = { status: "completed", conclusion: "success" as string | null };
const running = { status: "in_progress", conclusion: null };
const python = execFileSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).trim();
/**
 * Runs a script with a clock that its sleep moves by STEP, counting the sleeps in the file "waits".
 * subprocess is imported first, so it keeps the real one: on Linux it sleeps, too, while it waits for gh.
 */
const CLOCK = `
import json, os, pathlib, re, runpy, subprocess, sys, time, types
start, now, waits = time.time(), [0], [0]
def sleep(seconds):
    assert seconds == 60
    now[0] += int(os.environ["STEP"])
    waits[0] += 1
    pathlib.Path("waits").write_text(str(waits[0]))
sys.modules["time"] = types.SimpleNamespace(**{**vars(time), "monotonic": lambda: now[0], "time": lambda: start + now[0], "sleep": sleep})
runpy.run_path(sys.argv[1], run_name="__main__")
`;

function round(sha: string, id = 10, over: Record<string, unknown> = {}) {
  return {
    id, head_sha: sha, head_branch: "main", event: "push", workflow_id: 42, path: fullPath,
    repository: { full_name: repo }, head_repository: { full_name: repo }, actor: { login: "alice" },
    display_title: "Verify main", created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T11:00:00Z",
    run_attempt: 1, ...done, ...over,
  };
}
type Run = Record<string, unknown> & { id: number; head_sha: string };
const job = (r: Run, id: number, name: string, over: Record<string, unknown> = {}) => ({
  id, name, run_id: r.id, run_attempt: 1, head_branch: "main", head_sha: r.head_sha,
  completed_at: "2026-12-02T10:30:00Z", steps: [], ...done, ...over,
});

function pairing(id: number, head: string, over: Record<string, unknown> = {}): Run {
  return {
    id, head_sha: head, head_branch: "main", event: "workflow_run", path: pairPath,
    repository: { full_name: repo }, head_repository: { full_name: repo }, run_attempt: 1,
    created_at: `2026-12-02T10:${String(id % 60).padStart(2, "0")}:00Z`, ...done, ...over,
  };
}

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "production-evidence-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    PATH: cwd + ":" + process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.invalid", GIT_COMMITTER_NAME: "a",
    GIT_COMMITTER_EMAIL: "a@example.invalid", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  const write = (p: string, s: string) => writeFileSync(join(cwd, p), s, { mode: 0o755 });
  const commit = (message: string) => {
    git("add", "-A", folder);
    git("commit", "-qm", message, "--allow-empty");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  mkdirSync(join(cwd, folder), { recursive: true });
  // The scripts are in every commit, so a commit outside the range runs them too.
  for (const f of ["test-deploy-succeeded.sh", "production_evidence.py"]) copyFileSync(join(root, folder, f), join(cwd, folder, f));
  write(folder + "/verified_commit.py",
    readFileSync(join(root, folder, "verified_commit.py"), "utf8").replace(/^FULL_ID = .*$/m, "FULL_ID = 42"));
  const before = commit("before");
  git("switch", "-qc", "switch");
  write(pairPath, "name: switch\n");
  const side = commit("switch");
  git("switch", "-q", "main");
  git("merge", "--no-ff", "-qm", "activate", "switch");
  const boundary = git("rev-parse", "HEAD");
  const S = commit("S");
  const T = commit("T");
  git("update-ref", "refs/remotes/origin/main", T);
  // What the script fetches: this repository's own main.
  git("remote", "add", "origin", ".");
  write("clock.py", CLOCK);
  // Only the script under test, run with -I -B, gets the clock; the fake gh does not.
  write("python3", `#!/bin/sh
if [ "$1" = -I ]; then exec "${python}" -I -B -c "$(cat clock.py)" "$3"; fi
exec "${python}" "$@"
`);
  write("gh", `#!/usr/bin/env python3
import json,os,sys
assert sys.argv[1:6] == ["api","--hostname","github.com","--method","GET"]
prefix = "repos/iamreal-tw/iamreal/actions/"
assert len(sys.argv) == 7 and sys.argv[6].startswith(prefix)
waits = int(open("waits").read())
with open("pages.json") as f:
    polls = json.load(f)
print(json.dumps(polls[min(waits, len(polls) - 1)][sys.argv[6][len(prefix):]]))
`);
  const pages: Record<string, unknown> = {};
  /** One complete page, at the address verified_commit.pages() asks for. */
  const one = (key: string, rows: unknown[]) => {
    pages[key + (key.includes("?") ? "&" : "?") + "per_page=100&page=1"] = { total_count: rows.length, [key.endsWith("/jobs") ? "jobs" : "workflow_runs"]: rows };
  };
  /** S's verification rounds and their "verified" jobs. */
  const verify = (sha: string, rounds: Run[], verified = (r: Run) => [job(r, 1, "verified", { steps: [{ name: "Complete verified round", ...done }] })]) => {
    one("workflows/42/runs?branch=main&head_sha=" + sha, rounds);
    for (const r of rounds) one(`runs/${r.id}/attempts/1/jobs`, verified(r));
  };
  /** The pairing runs in S's window and their jobs. */
  const pair = (runs: [Run, unknown[]][]) => {
    one(pairList, runs.map(([r]) => r));
    for (const [r, jobs] of runs) one(`runs/${r.id}/attempts/1/jobs`, jobs);
  };
  /** What GitHub answers now, for one of the `polls`. */
  const now = () => structuredClone(pages);
  /** Each poll reads the next of `polls`, the last one again after that. By default the first wait reaches the limit. */
  const check = (head = S, tag = "refs/tags/v2026.12.12.1", polls = [pages], step = 3600) => {
    git("checkout", "-q", "--detach", head);
    write("pages.json", JSON.stringify(polls));
    write("waits", "0");
    write("summary", "");
    const out = spawnSync("bash", [folder + "/test-deploy-succeeded.sh"], {
      cwd, encoding: "utf8",
      env: { ...env, STEP: String(step), GH_TOKEN: "fake-token", GITHUB_REF: tag, GITHUB_STEP_SUMMARY: join(cwd, "summary") },
    });
    const last = out.stdout.trim().split("\n").find((l) => l.startsWith("{"));
    return { status: out.status, text: out.stdout + out.stderr, result: last ? JSON.parse(last) : undefined, summary: readFileSync(join(cwd, "summary"), "utf8"), waits: Number(readFileSync(join(cwd, "waits"), "utf8")) };
  };
  return { S, T, before, side, boundary, git, commit, pages, one, verify, pair, now, check };
}

const pairJobs = (r: Run, sha: string, over: Record<string, unknown> = {}) =>
  [job(r, 1, "plan"), job(r, 7, `Pair ${sha} ${web} ${studio}`, over)];

function refused(f: ReturnType<typeof fixture>, reason: RegExp, head?: string, polls?: Record<string, unknown>[], waits?: number) {
  const out = f.check(head, undefined, polls, polls && 60);
  assert.equal(out.status, 1, out.text);
  assert.equal(out.result?.state, "refused", out.text);
  assert.match(out.result.reason, reason, out.text);
  // Only evidence that can still come is waited for; anything else is refused where it is seen.
  assert.equal(out.waits, waits ?? (out.result.reason.startsWith("timed_out:") ? 1 : 0), out.text);
  assert.match(out.text, /::error::production evidence refused/);
}

test("S is released from its own verification and pairing while main has moved to T", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  // T's own round is still running: it neither replaces nor blocks S.
  f.verify(f.T, [round(f.T, 11, { status: "in_progress", conclusion: null })]);
  // The pairing ran when main was at T; its Pair job names S.
  const r = pairing(20, f.T);
  f.pair([[r, pairJobs(r, f.S)]]);
  const out = f.check();
  assert.equal(out.status, 0, out.text);
  assert.equal(out.result.state, "success");
  assert.equal(out.result.sha, f.S);
  assert.equal(out.result.main, f.T);
  assert.deepEqual(out.result.verification.sources.map((s: { run_id: number }) => s.run_id), [10]);
  assert.deepEqual(out.result.pair, {
    run_id: 20, attempt: 1, url: `https://github.com/${repo}/actions/runs/20/attempts/1`,
    head_sha: f.T, web_version: web, studio_version: studio, completed_at: "2026-12-02T10:30:00Z",
  });
  assert.equal(out.result.tag, "refs/tags/v2026.12.12.1");
  assert.match(out.result.checked_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.match(out.summary, /Re-run all jobs if approval comes long after checked_at/);
  assert.ok(out.summary.includes(`"web_version": "${web}"`) && out.summary.includes(`"checked_at"`));
});

test("a first failed round of S retried once after classification still qualifies", (t) => {
  const f = fixture(t);
  const first = round(f.S, 10, { status: "completed", conclusion: "failure" });
  const retry = round(f.S, 12, { event: "workflow_dispatch", display_title: "Retry 10 infrastructure",
    created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T13:00:00Z" });
  f.verify(f.S, [first, retry], (r) => r.id === 10
    ? [job(r, 1, "browser-tests", { conclusion: "failure" })]
    : [job(r, 1, "verified", { steps: [{ name: "Complete verified round", ...done }] })]);
  const r = pairing(20, f.S, { event: "workflow_dispatch" });
  f.pair([[r, pairJobs(r, f.S)]]);
  const out = f.check();
  assert.equal(out.status, 0, out.text);
  assert.deepEqual(out.result.verification.retry, { previous: { run_id: 10, attempt: 1, url: `https://github.com/${repo}/actions/runs/10/attempts/1` }, actor: "alice", reason: "infrastructure" });
});

test("a tag that is not a date version is refused before any lookup", (t) => {
  const f = fixture(t);
  for (const tag of ["refs/heads/main", "refs/tags/v1", "refs/tags/v2026.99.99"]) {
    const out = f.check(undefined, tag);
    assert.equal(out.status, 1);
    assert.match(out.text, /expected a date version tag/);
  }
});

test("S outside main's first-parent chain after activation is refused", (t) => {
  const f = fixture(t);
  for (const head of [f.before, f.side]) {
    f.verify(head, [round(head)]);
    refused(f, /outside_activation/, head);
  }
});

test("S without a valid full verification is refused, whatever the pairing shows", (t) => {
  const f = fixture(t);
  const r = pairing(20, f.T);
  f.pair([[r, pairJobs(r, f.S)]]);
  const cases: [Run[], RegExp][] = [
    [[], /^timed_out:verification_unverified:no_round$/],
    [[round(f.S, 10, { conclusion: "failure" })], /verification_failure:round_failure/],
    [[round(f.S, 10, { status: "in_progress", conclusion: null })], /^timed_out:verification_in_progress:unfinished$/],
    [[round(f.S, 10, { conclusion: "cancelled" })], /verification_unverified:cancelled/],
    // A second round after success: the verification is in question.
    [[round(f.S), round(f.S, 12, { event: "workflow_dispatch", display_title: "Retry 10 flaky-test" })], /invalid_retry/],
    [[round(f.S), round(f.S, 12), round(f.S, 13)], /conflicting_runs/],
  ];
  for (const [rounds, reason] of cases) {
    f.verify(f.S, rounds);
    refused(f, reason);
  }
});

test("only the reviewed pairing entry on main counts as evidence", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  const sources: Record<string, unknown>[] = [
    { head_repository: { full_name: "mallory/iamreal" } },
    { repository: { full_name: "mallory/iamreal" } },
    { event: "pull_request" },
    { event: "push" },
    { path: folder + "/deploy-test.yml" },
    { head_branch: "other" },
    { head_sha: f.before },
    { head_sha: f.side },
  ];
  for (const over of sources) {
    const r = pairing(20, f.T, over);
    f.pair([[r, pairJobs(r, f.S)]]);
    refused(f, /^timed_out:no_pair$/);
  }
  // Only T's pairing: T's evidence never stands in for S.
  const r = pairing(20, f.T);
  f.pair([[r, pairJobs(r, f.T)]]);
  refused(f, /^timed_out:no_pair$/);
  f.pair([]);
  refused(f, /^timed_out:no_pair$/);
});

test("a Pair job without an upload and effective version of both sites is refused", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  const r = pairing(20, f.T);
  const bad: unknown[][] = [
    [job(r, 7, `Pair ${f.S} ${web} ${studio}`, { conclusion: "failure" })],
    [job(r, 7, `Pair ${f.S} ${web} ${studio}`, { conclusion: "skipped" })],
    // A site did not upload: its version output is empty.
    [job(r, 7, `Pair ${f.S} ${web} `)],
    [job(r, 7, `Pair ${f.S}  ${studio}`)],
    [job(r, 7, `Pair ${f.S}`)],
    [job(r, 7, `Pair ${f.S} web-version studio-version`)],
    [job(r, 7, `Pair ${f.S} ${web} ${studio} extra`)],
  ];
  for (const jobs of bad) {
    f.pair([[r, jobs]]);
    refused(f, /latest_pair_not_success/);
  }
  // Contrary results: the Pair job passed but the run did not.
  const failed = pairing(20, f.T, { conclusion: "failure" });
  f.pair([[failed, pairJobs(failed, f.S)]]);
  refused(f, /latest_pair_not_success/);
  // Two Pair jobs for S in one run.
  f.pair([[r, [...pairJobs(r, f.S), job(r, 8, `Pair ${f.S} ${studio} ${web}`)]]]);
  refused(f, /conflicting_pairs/);
});

test("a later failed pairing of S blocks the earlier success until S is paired again", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  const ok = pairing(20, f.S);
  const later = pairing(21, f.T, { event: "workflow_dispatch", conclusion: "failure" });
  // The API order is not trusted: the newest by creation time decides.
  f.pair([[later, [job(later, 7, `Pair ${f.S} ${web} `, { conclusion: "failure" })]], [ok, pairJobs(ok, f.S)]]);
  refused(f, /latest_pair_not_success/);
  const again = pairing(22, f.T, { event: "workflow_dispatch" });
  f.pair([[ok, pairJobs(ok, f.S)], [later, [job(later, 7, `Pair ${f.S} ${web} `, { conclusion: "failure" })]], [again, pairJobs(again, f.S)]]);
  assert.equal(f.check().status, 0);
});

test("a re-run or a still running pairing of S cannot hide its first attempt", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  const ok = pairing(20, f.S);
  // The listing shows the latest attempt; the entry deploys only at attempt 1,
  // whose failed Pair job is read from attempts/1.
  const rerun = pairing(21, f.T, { event: "workflow_dispatch", run_attempt: 2 });
  f.pair([[ok, pairJobs(ok, f.S)], [rerun, [job(rerun, 7, `Pair ${f.S} ${web} `, { conclusion: "failure" })]]]);
  refused(f, /latest_pair_not_success/);
  // A re-run of the only success: its listed result is not attempt 1's.
  const again = pairing(20, f.S, { run_attempt: 2 });
  f.pair([[again, pairJobs(again, f.S)]]);
  refused(f, /latest_pair_not_success/);
  // A newer pairing of S still running.
  const newer = pairing(22, f.T, running);
  f.pair([[ok, pairJobs(ok, f.S)], [newer, pairJobs(newer, f.S, running)]]);
  refused(f, /^timed_out:pair_in_progress$/);
  // A newer run still in its plan job has no Pair job yet: the success stands.
  f.pair([[ok, pairJobs(ok, f.S)], [newer, [job(newer, 1, "plan", running)]]]);
  assert.equal(f.check().status, 0);
});

test("missing pages, duplicates and failed requests are refused", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  const r = pairing(20, f.T);
  const fork = (id: number) => pairing(id, f.T, { head_repository: { full_name: "mallory/iamreal" } });
  const others = Array.from({ length: 100 }, (_, i) => fork(1000 + i));
  // The pairing is on the second page: both pages are read.
  f.pages[pairList + "&per_page=100&page=1"] = { total_count: 101, workflow_runs: others };
  f.pages[pairList + "&per_page=100&page=2"] = { total_count: 101, workflow_runs: [r] };
  f.one(`runs/20/attempts/1/jobs`, pairJobs(r, f.S));
  assert.equal(f.check().status, 0);
  // The second page is short of the count.
  f.pages[pairList + "&per_page=100&page=2"] = { total_count: 102, workflow_runs: [r] };
  refused(f, /incomplete_pages/);
  // The count changed between pages.
  f.pages[pairList + "&per_page=100&page=2"] = { total_count: 100, workflow_runs: [r] };
  refused(f, /incomplete_pages/);
  // A short first page.
  f.pages[pairList + "&per_page=100&page=1"] = { total_count: 2, workflow_runs: [r] };
  refused(f, /incomplete_pages/);
  // The listing limit.
  f.pages[pairList + "&per_page=100&page=1"] = { total_count: 1000, workflow_runs: others };
  refused(f, /incomplete_pages/);
  // A duplicated run.
  f.pages[pairList + "&per_page=100&page=1"] = { total_count: 2, workflow_runs: [r, r] };
  refused(f, /duplicate_id/);
  // The jobs of the run cannot be read.
  f.pair([[r, pairJobs(r, f.S)]]);
  delete f.pages["runs/20/attempts/1/jobs?per_page=100&page=1"];
  refused(f, /api_error/);
  // A job of another attempt in the listing.
  f.pair([[r, [job(r, 7, `Pair ${f.S} ${web} ${studio}`, { run_attempt: 2 })]]]);
  refused(f, /wrong_attempt/);
  // No listing at all.
  delete f.pages[pairList + "&per_page=100&page=1"];
  refused(f, /api_error/);
});

test("a tag pushed right after the merge waits for S's verification and pairing", (t) => {
  const f = fixture(t);
  const polls: Record<string, unknown>[] = [];
  const poll = () => polls.push(f.now());
  f.verify(f.S, []);
  poll();
  for (const status of ["requested", "waiting", "queued", "pending", "in_progress"]) {
    f.verify(f.S, [round(f.S, 10, { status, conclusion: null })]);
    poll();
  }
  // Verified; the pairing has not started, then is in its plan job, then in its Pair job.
  f.verify(f.S, [round(f.S)]);
  f.pair([]);
  poll();
  for (const status of ["queued", "in_progress"]) {
    const r = pairing(20, f.T, { status, conclusion: null });
    f.pair([[r, [job(r, 1, "plan", { status, conclusion: null })]]]);
    poll();
  }
  const r = pairing(20, f.T, running);
  f.pair([[r, pairJobs(r, f.S, running)]]);
  poll();
  // The Pair job has passed; its run is not over yet.
  f.pair([[r, pairJobs(r, f.S)]]);
  poll();
  const over = pairing(20, f.T);
  f.pair([[over, pairJobs(over, f.S)]]);
  poll();
  const out = f.check(undefined, undefined, polls, 60);
  assert.equal(out.status, 0, out.text);
  assert.equal(out.waits, polls.length - 1);
  assert.equal(out.result.pair.run_id, 20);
});

test("what fails while waiting is refused at once, not waited out", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S, 10, running)]);
  const waiting = f.now();
  for (const [over, reason] of [
    [{ conclusion: "failure" }, /^verification_failure:round_failure$/],
    [{ conclusion: "timed_out" }, /^verification_failure:round_failure$/],
    [{ conclusion: "cancelled" }, /^verification_unverified:cancelled$/],
    [{ conclusion: "skipped" }, /^unsuccessful_round$/],
    [{ status: "other", conclusion: null }, /^unknown_status$/],
  ] as const) {
    f.verify(f.S, [round(f.S, 10, over)]);
    refused(f, reason, undefined, [waiting, f.now()], 1);
  }
  f.verify(f.S, [round(f.S)]);
  // The Pair job fails when either site's deployment did, before its run is over or after.
  for (const run of [running, { conclusion: "failure" }, { conclusion: "cancelled" }]) {
    for (const conclusion of ["failure", "cancelled", "timed_out", "skipped"]) {
      const r = pairing(20, f.T, run);
      f.pair([[r, [job(r, 7, `Pair ${f.S}  `, { conclusion })]]]);
      refused(f, /^latest_pair_not_success$/, undefined, [waiting, f.now()], 1);
    }
  }
  // A status not known to be unfinished, and an answer that cannot be read.
  const r = pairing(20, f.T, running);
  f.pair([[r, pairJobs(r, f.S, { status: "other", conclusion: null })]]);
  refused(f, /^latest_pair_not_success$/, undefined, [waiting, f.now()], 1);
  refused(f, /^api_error$/, undefined, [waiting, {}], 1);
});

test("a pairing run that ended before it chose a commit is waited out, and refused", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  for (const conclusion of ["failure", "cancelled"]) {
    const r = pairing(20, f.S, { conclusion });
    f.pair([[r, [job(r, 1, "plan", { conclusion }), job(r, 7, "Pair ${{ needs.plan.outputs.sha }}", { conclusion: "skipped" })]]]);
    refused(f, /^timed_out:no_pair$/);
  }
});

test("the wait ends after an hour", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S, 10, running)]);
  const waiting = f.now();
  f.verify(f.S, [round(f.S)]);
  const r = pairing(20, f.T);
  f.pair([[r, pairJobs(r, f.S)]]);
  // Still waiting after 3597 seconds, and not after 3600.
  assert.equal(f.check(undefined, undefined, [waiting, waiting, waiting, waiting, f.now()], 1199).status, 0);
  const out = f.check(undefined, undefined, [waiting, waiting, waiting, waiting, f.now()], 1200);
  assert.equal(out.status, 1);
  assert.equal(out.waits, 3);
  assert.equal(out.result.reason, "timed_out:verification_in_progress:unfinished");
});

test("a pairing run at a commit that reached main during the wait is found", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  f.pair([]);
  const waiting = f.now();
  f.git("switch", "-q", "main");
  const U = f.commit("U");
  const r = pairing(20, U);
  f.pair([[r, pairJobs(r, f.S)]]);
  const out = f.check(undefined, undefined, [waiting, f.now()], 60);
  assert.equal(out.status, 0, out.text);
  assert.equal(out.result.main, U);
  assert.equal(out.result.pair.head_sha, U);
  // A main that was rewritten meanwhile is not followed.
  f.git("update-ref", "refs/heads/main", f.before);
  refused(f, /^insufficient_evidence$/, undefined, [waiting, f.now()], 1);
});

test("the jobs of a completed run without a pairing of S are read once", (t) => {
  const f = fixture(t);
  f.verify(f.S, [round(f.S)]);
  const old = pairing(19, f.T);
  const oldJobs = `runs/${old.id}/attempts/1/jobs?per_page=100&page=1`;
  f.pair([[old, pairJobs(old, f.T)]]);
  const waiting = f.now();
  const r = pairing(20, f.T);
  f.pair([[old, pairJobs(old, f.T)], [r, pairJobs(r, f.S)]]);
  const later = f.now();
  // Reading them again would be an api_error.
  delete later[oldJobs];
  assert.equal(f.check(undefined, undefined, [waiting, later], 60).status, 0);
  // An unfinished run is read again: its Pair job comes last.
  const open = pairing(19, f.T, running);
  f.pair([[open, [job(open, 1, "plan", running)]]]);
  const planning = f.now();
  f.pair([[old, pairJobs(old, f.S)]]);
  assert.equal(f.check(undefined, undefined, [planning, f.now()], 60).status, 0);
});
