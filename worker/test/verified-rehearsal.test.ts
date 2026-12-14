// Drive the rehearsal CLI with a real first-parent history and a GET-only API.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import checklist from "./verified-checklist.json" with { type: "json" };
import { jobsIn } from "./workflows.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = ".github/workflows";
const script = dir + "/verified_rehearsal.py";
const parent = "checks-verified.yml";
const android = "android-flow.yml";
const repo = { full_name: "iamreal-tw/iamreal" };
const created = "2026-01-01T00:00:00Z";
const started = "2026-01-01T00:02:00Z";
const finished = "2026-01-01T00:05:00Z";
const workflow = (file: string) => ({ id: file === parent ? 51 : 440151146, path: dir + "/" + file });
function run(sha: string, id: number, state = "in_progress", file = parent) {
  const done = ["success", "failure", "cancelled"].includes(state);
  return {
    id, workflow_id: workflow(file).id, path: workflow(file).path, head_sha: sha, head_branch: "main",
    event: file === parent ? "workflow_dispatch" : "push", repository: repo, head_repository: repo, run_attempt: 1,
    created_at: created, run_started_at: started, status: done ? "completed" : state, conclusion: done ? state : null,
  };
}
type Run = ReturnType<typeof run>;
const step = (name: string) => ({ name, status: "completed", conclusion: "success" });
function job(r: Run, id: number, name: string, items: string[] = []) {
  return { ...step(name), id, head_branch: "main", head_sha: r.head_sha, run_id: r.id, run_attempt: 1,
    started_at: started, completed_at: finished, steps: items.map(step) };
}
type Job = ReturnType<typeof job>;
function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "rehearsal-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    PATH: cwd + ":" + process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.invalid", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.invalid",
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  git("init", "-qb", "main");
  for (const d of [dir, "worker/test", "worker/admin-ui", "design/screens", "screens"]) mkdirSync(join(cwd, d), { recursive: true });
  for (const f of [script, dir + "/verified-commit.sh", dir + "/verified_commit.py", dir + "/changed-paths.sh", ".github/circuits-paths.json", "worker/test/verified-checklist.json"]) {
    copyFileSync(join(root, f), join(cwd, f));
  }
  writeFileSync(join(cwd, "design/screens/README.md"), "| `home-phone.png` | / | 實作版 |\n");
  writeFileSync(join(cwd, "design/screens/studio.md"), "| `studio-login-phone.png` | login | 實作版 |\n");
  writeFileSync(join(cwd, "gh"), `#!/usr/bin/env python3
import json, sys
assert sys.argv[1:6] == ["api", "--hostname", "github.com", "--method", "GET"]
prefix = "repos/iamreal-tw/iamreal/actions/"
assert len(sys.argv) == 7 and sys.argv[6].startswith(prefix)
with open("pages.json") as f:
    print(json.dumps(json.load(f)[sys.argv[6][len(prefix):]]))
`, { mode: 0o755 });
  function commit(label: string) {
    writeFileSync(join(cwd, "worker/admin-ui/line.ts"), label);
    git("add", ".", ":!pages.json", ":!screens");
    git("commit", "-qm", label);
    const sha = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/main", sha);
    return sha;
  }
  const pages: Record<string, unknown> = { ["workflows/" + parent]: workflow(parent) };
  const rounds: Run[] = [];
  const native: Run[] = [];
  function add(r: Run, jobs: Job[] = []) {
    (r.workflow_id === 51 ? rounds : native).push(r);
    pages["runs/" + r.id] = r;
    pages[`runs/${r.id}/attempts/1`] = r;
    pages[`runs/${r.id}/attempts/1/jobs?per_page=100&page=1`] = { total_count: jobs.length, jobs };
    return r;
  }
  function call(mode: string, r?: Run, extra: Record<string, string> = {}) {
    pages["workflows/51/runs?branch=main&event=workflow_dispatch&per_page=100&page=1"] = { total_count: rounds.length, workflow_runs: rounds };
    pages["workflows/440151146/runs?branch=main&event=push&per_page=100&page=1"] = { total_count: native.length, workflow_runs: native };
    writeFileSync(join(cwd, "pages.json"), JSON.stringify(pages));
    if (r) git("checkout", "--detach", "-q", r.head_sha);
    const args = ["-I", "-B", script, mode, ...(mode === "inspect" ? [String(r!.id)] : [])];
    const result = spawnSync("python3", args, { cwd, encoding: "utf8", env: {
      ...env, GITHUB_SHA: r?.head_sha, GITHUB_RUN_ID: String(r?.id), GITHUB_RUN_ATTEMPT: "1",
      GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_REPOSITORY: repo.full_name, GITHUB_REF: "refs/heads/main",
      GITHUB_WORKFLOW_REF: `${repo.full_name}/${dir}/${parent}@refs/heads/main`, RUNNER_TEMP: cwd, ...extra,
    } });
    assert.ok(result.stdout, result.stderr);
    return { exit: result.status, ...JSON.parse(result.stdout) };
  }
  function exact(sha: string) {
    const input = JSON.stringify({ sha, main: git("rev-parse", "origin/main") });
    return JSON.parse(execFileSync("bash", [dir + "/verified-commit.sh", "exact"], { cwd, env, input, encoding: "utf8" }));
  }
  return { cwd, commit, add, call, pages, rounds, exact };
}

test("reconciliation retains A, coalesces B and C, and exposes a missed last push", (t) => {
  const f = fixture(t);
  const a = f.add(run(f.commit("A"), 10));
  const b = f.commit("B");
  const c = f.commit("C");
  f.add(run(c, 12, "queued"));
  f.add(run(b, 11, "queued"));
  const pending = f.call("reconcile");
  assert.equal(pending.running, a.head_sha);
  assert.equal(pending.pending, c);
  assert.equal(pending.action, "wait");
  f.rounds.splice(1);
  a.status = "completed";
  a.conclusion = "failure";
  const missing = f.call("reconcile");
  assert.equal(missing.pending, c);
  assert.equal(missing.action, "dispatch");
  assert.equal(missing.rehearsal, true);
});

test("the event never borrows a new SHA or retries a failed candidate", (t) => {
  const f = fixture(t);
  const a = f.add(run(f.commit("A"), 1));
  const next = f.commit("B");
  // The notification for B has not arrived. Do not starve A.
  const first = f.call("select", a);
  assert.equal(first.action, "start");
  assert.equal(first.sha, a.head_sha);
  assert.equal(first.pending, next);
  assert.equal(f.call("select", a, { GITHUB_SHA: next }).exit, 1);
  const b = f.add(run(next, 2, "queued"));
  assert.equal(f.call("select", a).reason, "superseded");
  f.rounds.shift();
  Object.assign(b, run(next, 2, "failure"));
  assert.equal(f.call("reconcile").reason, "failure");
  const duplicate = f.add(run(next, 3));
  assert.equal(f.call("select", duplicate).reason, "already_attempted");
  assert.equal(f.call("select", duplicate, { GITHUB_REF: "refs/heads/topic" }).exit, 1);
  assert.equal(f.call("select", duplicate, { GITHUB_RUN_ATTEMPT: "2" }).exit, 1);
});

function addAndroid(f: ReturnType<typeof fixture>, sha: string, id: number) {
  const r = run(sha, id, "success", android);
  const jobs = Object.entries(checklist.workflows[android]).map(([name, steps], i) => job(r, id * 100 + i, name, steps));
  f.add(r, jobs);
  return jobs;
}

test("plan pins main, version, Android push and the cold range, refusing partial or absent flow", (t) => {
  const f = fixture(t);
  const a = f.add(run(f.commit("A"), 10));
  assert.equal(f.call("plan", a).exit, 1);
  const jobs = addAndroid(f, a.head_sha, 11);
  const plan = f.call("plan", a);
  assert.equal(plan.exit, 0, JSON.stringify(plan));
  assert.equal(plan.sha, a.head_sha);
  assert.equal(plan.version, checklist.version);
  assert.equal(plan.base, null);
  assert.equal(plan.cold_rebuild, true);
  assert.equal(plan.android, "11.1");
  jobs[3]!.conclusion = "skipped";
  assert.equal(f.call("plan", a).exit, 1);
});

function children(r: Run, base = "-", cold = true, androidId = r.id + 1) {
  const stamp = `sha=${r.head_sha} base=${base} version=${checklist.version} circuits=${cold ? "cold" : "reuse"} android=${androidId}.1`;
  const jobs = [job(r, 1, "select", ["Select rehearsal"]), job(r, 2, "verified-plan", [stamp])];
  for (const [file, group] of Object.entries(checklist.workflows)) {
    if (file === android || file === "checks-circuits.yml" && !cold) continue;
    const declarations = jobsIn(readFileSync(join(root, dir, file), "utf8"));
    for (const [name, evidence] of Object.entries(group)) {
      const id = Object.keys(declarations).find(key => name === key || name.startsWith(key + " ("));
      assert.ok(id, name);
      const declaration = declarations[id]!;
      const steps = declaration.steps as { name?: string; if?: string }[];
      const items = steps.filter(s => !s.if?.includes("matrix.tests == 'test:ui:1'") || (evidence as string[]).includes("release-wasm"))
        .flatMap(s => s.name ? [s.name] : []);
      jobs.push(job(r, jobs.length + 1, file + " / " + name, items));
    }
  }
  const aggregate = job(r, jobs.length + 1, "verified", ["Check rehearsal evidence"]);
  if (r.status !== "completed") aggregate.status = "in_progress";
  jobs.push(aggregate);
  return jobs;
}

test("completed rehearsal replays the round but cannot qualify for release, and A determines C's base", (t) => {
  const f = fixture(t);
  const a = run(f.commit("A"), 10, "success");
  f.add(a, children(a));
  addAndroid(f, a.head_sha, 11);
  f.commit("B");
  const c = f.add(run(f.commit("C"), 30));
  addAndroid(f, c.head_sha, 31);
  const evidence = f.call("inspect", a);
  assert.equal(evidence.exit, 0, JSON.stringify(evidence));
  assert.equal(evidence.rehearsal, true);
  assert.equal(evidence.eligible, false);
  assert.equal(evidence.sha, a.head_sha);
  assert.equal(evidence.wait_seconds, 120);
  assert.equal(evidence.execution_seconds, 180);
  assert.equal(evidence.previous_completed_at, null);
  assert.equal(evidence.previous_run_id, null);
  assert.equal(evidence.sources.length, 2);
  assert.equal(f.exact(a.head_sha).state, "unknown");
  const plan = f.call("plan", c);
  assert.equal(plan.base, a.head_sha);
  assert.equal(plan.cold_rebuild, false);
  a.conclusion = "failure";
  assert.equal(f.call("plan", c).base, null);
  assert.equal(f.call("inspect", a).exit, 1);
});

test("inspect measures handover by actual jobs, independent of the verified base and API order", (t) => {
  const f = fixture(t);
  const old = run(f.commit("A"), 70, "failure");
  const earlier = run(f.commit("B"), 80, "failure");
  const current = run(f.commit("C"), 90, "success");
  const first = "2026-01-01T00:02:10Z";
  const last = "2026-01-01T00:02:08Z";
  const jobs = children(current);
  for (const j of jobs) j.started_at = first;
  f.add(current, jobs);
  addAndroid(f, current.head_sha, 91);
  f.add(old, [{ ...job(old, 1, "select"), completed_at: last }]);
  f.add(earlier, [{ ...job(earlier, 2, "select"), completed_at: "2026-01-01T00:02:05Z" }]);
  f.add(run(earlier.head_sha, 81, "cancelled"));
  const later = run(f.commit("D"), 100, "success");
  f.add(later, [job(later, 3, "select")]);
  const evidence = f.call("inspect", current);
  assert.equal(evidence.created_at, created);
  assert.equal(evidence.first_job_started_at, first);
  assert.equal(evidence.previous_completed_at, last);
  assert.equal(evidence.previous_run_id, old.id);
  assert.equal(evidence.base, null);
  assert.equal(evidence.wait_seconds, 120);
  assert.equal(evidence.execution_seconds, 180);
  const tied = run(earlier.head_sha, 82, "failure");
  f.add(tied, [{ ...job(tied, 1, "select"), completed_at: "2026-01-01T08:02:08+08:00" }]);
  assert.equal(f.call("inspect", current).previous_run_id, null);
  f.rounds.splice(f.rounds.indexOf(tied), 1);
  delete f.pages["runs/70/attempts/1/jobs?per_page=100&page=1"];
  const missing = f.call("inspect", current);
  assert.equal(missing.exit, 0);
  assert.equal(missing.previous_completed_at, null);
  assert.equal(missing.previous_run_id, null);
  for (const invalid of [null, undefined, "invalid"]) {
    Object.assign(jobs[0]!, { started_at: invalid });
    const partial = f.call("inspect", current);
    assert.equal(partial.exit, 0);
    assert.equal(partial.created_at, created);
    assert.equal(partial.first_job_started_at, null);
    assert.equal(partial.previous_completed_at, null);
    assert.equal(partial.previous_run_id, null);
    assert.equal(partial.execution_seconds, 180);
  }
});

test("replay rejects a different source, missing parts, wrong plan and partial reruns", (t) => {
  const f = fixture(t);
  const a = run(f.commit("A"), 10, "success");
  const jobs = children(a);
  f.add(a, jobs);
  addAndroid(f, a.head_sha, 11);
  const part = jobs.find(j => j.name.includes("test:ui:2"))!;
  for (const patch of [{ head_sha: "a".repeat(40) }, { conclusion: "skipped" }, { run_attempt: 2 },
    { steps: [] }, { name: "checks.yml / go" }, { name: "checks-browser.yml / browser-tests (test:ui:3)" }]) {
    const original = { ...part };
    Object.assign(part, patch);
    assert.equal(f.call("inspect", a).exit, 1, JSON.stringify(patch));
    Object.assign(part, original);
  }
  const stamp = jobs[1]!.steps[0]!;
  const original = stamp.name;
  for (const wrong of ["version=0", "android=12.1", "circuits=reuse"]) {
    stamp.name = original.replace(new RegExp(wrong.split("=")[0] + "=[^ ]+"), wrong);
    assert.equal(f.call("inspect", a).exit, 1, wrong);
  }
  stamp.name = original;
  a.event = "push";
  assert.equal(f.call("inspect", a).exit, 1);
  a.event = "workflow_dispatch";
  a.run_attempt = 2;
  assert.equal(f.call("inspect", a).exit, 1);
});

function passedNeeds(sha: string) {
  const pass = { result: "success", outputs: { passed: "true" } };
  return {
    select: { result: "success", outputs: { action: "start" } },
    "verified-plan": { result: "success", outputs: { sha, cold_rebuild: "true", android: "use" } },
    checks: pass, "checks-browser": pass, "checks-ios": pass, "checks-circuits": pass,
  };
}

test("the live aggregate needs every passed output, job and screenshot but never waits for itself", (t) => {
  const f = fixture(t);
  const r = run(f.commit("S"), 10);
  f.add(r, children(r));
  addAndroid(f, r.head_sha, 11);
  const needs = passedNeeds(r.head_sha);
  const pass = needs.checks;
  const finish = () => f.call("finish", r, { NEEDS_JSON: JSON.stringify(needs) });
  assert.equal(finish().reason, "screen_set");
  writeFileSync(join(f.cwd, "screens/home-phone.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  assert.equal(finish().reason, "screen_set");
  writeFileSync(join(f.cwd, "screens/studio-login-phone.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  const result = finish();
  assert.equal(result.exit, 0, JSON.stringify(result));
  assert.equal(result.eligible, false);
  assert.equal(f.call("inspect", r).exit, 1);
  for (const action of ["supplement", "stop", "11.1", ""]) {
    needs["verified-plan"].outputs.android = action;
    assert.equal(finish().reason, "wrong_android_action");
  }
  needs["verified-plan"].outputs.android = "use";
  needs["checks-browser"] = { ...pass, outputs: { passed: "false" } };
  assert.equal(finish().reason, "checks-browser_not_passed");
  needs["checks-browser"] = pass;
  needs["checks-ios"] = { ...pass, result: "failure" };
  assert.equal(finish().reason, "checks-ios_failure");
  needs["verified-plan"].result = "failure";
  assert.equal(finish().reason, "plan_failure");
});

test("an older late notification can displace the last pending dispatch, never the last commit", (t) => {
  const f = fixture(t);
  const b = f.commit("B");
  const c = f.commit("C");
  f.add(run(c, 12, "cancelled"), []);
  const older = f.add(run(b, 13, "queued"));
  assert.equal(f.call("reconcile").pending, c);
  f.rounds.splice(f.rounds.indexOf(older), 1);
  const retry = f.add(run(c, 14));
  assert.equal(f.call("select", retry).action, "start");
  // A cancelled round with an actual job is not an empty waiting slot.
  const started = run(c, 15, "cancelled");
  f.add(started, [job(started, 1, "verified-plan")]);
  assert.equal(f.call("select", retry).action, "skip");
});

test("an unrelated rerun and a dispatch after checkout cannot invalidate the active aggregate", (t) => {
  const f = fixture(t);
  f.add({ ...run(f.commit("old"), 1, "failure"), run_attempt: 2 });
  const a = run(f.commit("A"), 10);
  f.add(a, children(a));
  addAndroid(f, a.head_sha, 11);
  f.add(run("f".repeat(40), 12, "queued"));
  writeFileSync(join(f.cwd, "screens/home-phone.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  writeFileSync(join(f.cwd, "screens/studio-login-phone.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  const result = f.call("finish", a, { NEEDS_JSON: JSON.stringify(passedNeeds(a.head_sha)) });
  assert.equal(result.exit, 0, JSON.stringify(result));
});

test("a warm round must still have a replayable base, including for the next plan", (t) => {
  const f = fixture(t);
  const v = f.commit("V");
  const a = run(f.commit("A"), 10, "success");
  f.add(a, children(a, v, false));
  addAndroid(f, a.head_sha, 11);
  const c = f.add(run(f.commit("C"), 30));
  addAndroid(f, c.head_sha, 31);
  assert.equal(f.call("inspect", a).exit, 1);
  assert.equal(f.call("plan", c).exit, 1);
  const base = run(v, 2, "success");
  f.add(base, children(base));
  addAndroid(f, v, 3);
  assert.equal(f.call("inspect", a).exit, 0);
  assert.equal(f.call("plan", c).base, a.head_sha);
});

test("a failed A keeps V and C includes both A and the displaced B", (t) => {
  const f = fixture(t);
  const v = run(f.commit("V"), 2, "success");
  f.add(v, children(v));
  addAndroid(f, v.head_sha, 3);
  writeFileSync(join(f.cwd, "go.mod"), "module example.invalid/fixture\n");
  const a = f.add(run(f.commit("A"), 10, "failure"));
  writeFileSync(join(f.cwd, "go.mod"), "");
  f.add(run(f.commit("B"), 15, "cancelled"));
  const c = f.add(run(f.commit("C"), 30));
  addAndroid(f, c.head_sha, 31);
  const output = join(f.cwd, "plan-output");
  const plan = f.call("plan", c, { GITHUB_OUTPUT: output });
  assert.equal(plan.base, v.head_sha);
  assert.equal(plan.cold_rebuild, true);
  assert.notEqual(plan.base, a.head_sha);
  assert.equal(plan.action, "use");
  assert.match(readFileSync(output, "utf8"), /^action=use$/m);
  assert.ok(readFileSync(output, "utf8").includes(
    `stamp=sha=${c.head_sha} base=${v.head_sha} version=${checklist.version} circuits=cold android=31.1`));
});

test("reconciliation never mistakes a successful empty round for verified work", (t) => {
  const f = fixture(t);
  const r = run(f.commit("A"), 10, "success");
  f.add(r);
  assert.equal(f.call("reconcile").exit, 1);
  assert.equal(f.call("inspect", r).exit, 1);
  assert.equal(f.call("select", f.add(run(r.head_sha, 20))).action, "skip");
});

test("a queued duplicate of the previous base cannot interrupt the next plan", (t) => {
  const f = fixture(t);
  const a = run(f.commit("A"), 10, "success");
  f.add(a, children(a));
  addAndroid(f, a.head_sha, 11);
  const c = f.add(run(f.commit("C"), 30));
  addAndroid(f, c.head_sha, 31);
  f.add(run(a.head_sha, 40, "queued"));
  assert.equal(f.call("plan", c).base, a.head_sha);
});

test("only an explicitly recorded lookup outage before any child allows one manual retry", (t) => {
  const f = fixture(t);
  const s = f.commit("A");
  const outage = (id: number) => {
    const r = run(s, id, "failure");
    return f.add(r, [{ ...job(r, 1, "verified-plan", ["Record unavailable evidence"]), conclusion: "failure" }]);
  };
  outage(1);
  assert.equal(f.call("reconcile").reason, "manual_retry_available");
  assert.equal(f.call("select", f.add(run(s, 2))).action, "start");
  f.rounds.pop();
  outage(3);
  assert.equal(f.call("select", f.add(run(s, 4))).action, "skip");
});

test("the failure marker is emitted only for an unavailable lookup", (t) => {
  const f = fixture(t);
  const a = f.add(run(f.commit("A"), 1));
  delete f.pages["workflows/" + parent];
  const file = join(f.cwd, "retry-output");
  assert.equal(f.call("select", a, { GITHUB_OUTPUT: file }).exit, 1);
  assert.equal(readFileSync(file, "utf8").trim(), "retryable=true");
});

test("the plan waits across Android job transitions, but never accepts changed completed evidence", (t) => {
  const f = fixture(t);
  const sha = f.commit("A");
  const jobs = addAndroid(f, sha, 11);
  const result = execFileSync("python3", ["-I", "-B", "-c", `
import json, sys
from unittest.mock import Mock
sys.path.insert(0, sys.argv[1])
import verified_rehearsal as v
run, jobs, group = json.load(sys.stdin)
reader = v.reader
def check(ready, change="", wait=True):
    now = 0
    def advance(seconds):
        nonlocal now
        now += seconds
    def api(path):
        if path.startswith("workflows/"):
            advance(10)
            row = run if now >= ready else dict(run, status="in_progress", conclusion=None)
            if now >= ready and change == "new_run":
                row = dict(row, id=12)
            if now >= ready and change == "new_attempt":
                row = dict(row, run_attempt=2)
            return dict(total_count=1, workflow_runs=[row])
        if "/jobs?" in path:
            parts = jobs[:-1] if change == "missing" else jobs
            return dict(total_count=len(parts), jobs=parts)
        # Either read can see a different state while jobs hand over.
        if now < ready:
            return dict(run, status="queued" if change == "attempt" or "attempts/" not in path else "in_progress", conclusion=None)
        if change == ("conflict_attempt" if "attempts/" in path else "conflict_final"):
            return dict(run, conclusion="failure")
        return run
    v.time = Mock(monotonic=lambda: now, sleep=advance)
    reader.api = api
    try:
        value = v.android_source(run["head_sha"], {"workflows": {reader.ANDROID: group}}, [], wait)
    except v.Unknown as e:
        value = str(e)
    print(value, now)
check(22 * 60, "attempt")
check(45 * 60, "final")
check(60 * 60)
check(60 * 60, "attempt", False)
check(0, "conflict_attempt")
check(0, "conflict_final")
check(60, "new_run")
check(60, "new_attempt")
check(60, "missing")
`, join(root, dir)], {
    input: JSON.stringify([f.pages["runs/11"], jobs, checklist.workflows[android]]),
    encoding: "utf8", timeout: 5000,
  });
  assert.deepEqual(result.trim().split("\n"), [
    "11.1 1340", "11.1 2710", "android_timeout 2710",
    "android_changed_run 10", "android_changed_run 10", "android_changed_run 10",
    "android_changed_run 80", "android_changed_run 80", "android_job_set 80",
  ]);
});

test("an existing Android rerun goes straight to strict verification of every attempt", (t) => {
  const f = fixture(t);
  const a = f.add(run(f.commit("A"), 1));
  const jobs = addAndroid(f, a.head_sha, 11);
  const latest = f.pages["runs/11"] as Run;
  f.pages["runs/11/attempts/1"] = { ...latest };
  Object.assign(latest, { run_attempt: 2, status: "in_progress", conclusion: null });
  f.pages["runs/11/attempts/2"] = latest;
  f.pages["runs/11/attempts/2/jobs?per_page=100&page=1"] = {
    total_count: jobs.length, jobs: jobs.map(j => ({ ...j, run_attempt: 2 })),
  };
  assert.equal(f.call("plan", a).reason, "android_conflicting_attempts");
  Object.assign(latest, { status: "completed", conclusion: "success" });
  assert.equal(f.call("plan", a).android, "11.2");
  jobs[0]!.conclusion = "failure";
  assert.equal(f.call("plan", a).exit, 1);
});

test("a completed Android result that changes on the last read cannot authorize a retry", (t) => {
  const f = fixture(t);
  const a = f.add(run(f.commit("A"), 1));
  addAndroid(f, a.head_sha, 11);
  f.pages["runs/11"] = run(a.head_sha, 11, "failure", android);
  const output = join(f.cwd, "plan-output");
  const result = f.call("plan", a, { GITHUB_OUTPUT: output });
  assert.equal(result.exit, 1);
  assert.equal(result.reason, "android_changed_run");
  assert.equal(readFileSync(output, "utf8").trim(), "action=stop");
});

test("a still-running Android source on a historical base cannot claim a timeout", (t) => {
  const f = fixture(t);
  const a = run(f.commit("A"), 10, "success");
  f.add(a, children(a));
  f.add(run(a.head_sha, 11, "in_progress", android));
  const c = f.add(run(f.commit("C"), 30));
  const file = join(f.cwd, "retry-output");
  const result = f.call("plan", c, { GITHUB_OUTPUT: file });
  assert.equal(result.reason, "android_native_in_progress");
  assert.equal(readFileSync(file, "utf8").trim(), "action=stop");
});
