// The production gate (#1607) against a GET-only fake GitHub and a real
// repository with an activation merge: fake tags and receipts, no upload.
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
  write("gh", `#!/usr/bin/env python3
import json,sys
assert sys.argv[1:6] == ["api","--hostname","github.com","--method","GET"]
prefix = "repos/iamreal-tw/iamreal/actions/"
assert len(sys.argv) == 7 and sys.argv[6].startswith(prefix)
with open("pages.json") as f:
    print(json.dumps(json.load(f)[sys.argv[6][len(prefix):]]))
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
  const check = (head = S, tag = "refs/tags/v2026.12.12.1") => {
    git("checkout", "-q", "--detach", head);
    write("pages.json", JSON.stringify(pages));
    write("summary", "");
    const out = spawnSync("bash", [folder + "/test-deploy-succeeded.sh"], {
      cwd, encoding: "utf8",
      env: { ...env, GH_TOKEN: "fake-token", GITHUB_REF: tag, GITHUB_STEP_SUMMARY: join(cwd, "summary") },
    });
    const last = out.stdout.trim().split("\n").find((l) => l.startsWith("{"));
    return { status: out.status, text: out.stdout + out.stderr, result: last ? JSON.parse(last) : undefined, summary: readFileSync(join(cwd, "summary"), "utf8") };
  };
  return { S, T, before, side, boundary, pages, one, verify, pair, check };
}

const pairJobs = (r: Run, sha: string, over: Record<string, unknown> = {}) =>
  [job(r, 1, "plan"), job(r, 7, `Pair ${sha} ${web} ${studio}`, over)];

function refused(f: ReturnType<typeof fixture>, reason: RegExp, head?: string) {
  const out = f.check(head);
  assert.equal(out.status, 1, out.text);
  assert.equal(out.result?.state, "refused", out.text);
  assert.match(out.result.reason, reason, out.text);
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
    [[], /verification_unverified:no_round/],
    [[round(f.S, 10, { conclusion: "failure" })], /verification_failure:round_failure/],
    [[round(f.S, 10, { status: "in_progress", conclusion: null })], /verification_in_progress/],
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
    refused(f, /no_pair/);
  }
  // Only T's pairing: T's evidence never stands in for S.
  const r = pairing(20, f.T);
  f.pair([[r, pairJobs(r, f.T)]]);
  refused(f, /no_pair/);
  f.pair([]);
  refused(f, /no_pair/);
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
  const running = pairing(22, f.T, { status: "in_progress", conclusion: null });
  f.pair([[ok, pairJobs(ok, f.S)], [running, pairJobs(running, f.S, { status: "in_progress", conclusion: null })]]);
  refused(f, /latest_pair_not_success/);
  // A newer run still in its plan job has no Pair job yet: the success stands.
  f.pair([[ok, pairJobs(ok, f.S)], [running, [job(running, 1, "plan", { status: "in_progress", conclusion: null })]]]);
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
