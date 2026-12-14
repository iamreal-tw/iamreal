// Drive both sides with the same GET-only fixture and a real activation merge.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import checklist from "./verified-checklist.json" with { type: "json" };
import { candidateSteps } from "./verified-jobs.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const folder = ".github/workflows";
const file = "checks-verified-main.yml";
const path = folder + "/" + file;
const repo = "iamreal-tw/iamreal";
const complete = "Complete verified round";
const step = (name: string) => ({ name, status: "completed", conclusion: "success" });
const list = "workflows/42/runs?branch=main";
const children = Object.keys(checklist.workflows);
const png = Buffer.from("89504e470d0a1a0a", "hex");
function run(sha: string, id = 10, retry = false) {
  return {
    id, head_sha: sha, head_branch: "main", event: retry ? "workflow_dispatch" : "push",
    repository: { full_name: repo }, head_repository: { full_name: repo }, workflow_id: 42, path,
    actor: { login: "alice" }, display_title: retry ? "Retry 10 infrastructure" : "Verify main",
    created_at: retry ? "2026-12-01T10:10:00Z" : "2026-12-01T10:00:00Z",
    updated_at: retry ? "2026-12-01T10:20:00Z" : "2026-12-01T10:05:00Z",
    run_attempt: 1, status: "completed", conclusion: "success" as string | null,
  };
}
type Run = ReturnType<typeof run>;
function job(r: Run, id: number, name: string, names: string[]) {
  return { ...step(name), id, run_id: r.id, run_attempt: 1, head_sha: r.head_sha, head_branch: "main",
    steps: names.map(step) };
}
function jobs(r: Run) {
  const result = [job(r, 1, "verified-plan", ["Plan full verification"]), job(r, 2, "verified", [complete])];
  for (const [file, group] of Object.entries(checklist.workflows)) {
    const names = candidateSteps(file);
    for (const [name, items] of Object.entries(group)) {
      const steps = names(name, items).map(s => s.startsWith("Verify Android checkout ") ? "Verify Android checkout " + r.head_sha : s);
      result.push(job(r, result.length + 1, file + " / " + name, steps));
    }
  }
  return result;
}

function fixture(t: TestContext, enabled = true) {
  const cwd = mkdtempSync(join(tmpdir(), "verified-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: cwd + ":" + process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.invalid", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.invalid" };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  for (const dir of [folder, "worker/test", "design/screens", "screens"]) mkdirSync(join(cwd, dir), { recursive: true });
  const write = (p: string, s: string | Buffer) => writeFileSync(join(cwd, p), s, { mode: 0o755 });
  function commit() {
    git("add", folder, "worker/test", "design/screens");
    git("commit", "-qm", "candidate", "--allow-empty");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    return git("rev-parse", "HEAD");
  }
  const before = commit();
  git("switch", "-qc", "switch");
  write(folder + "/deploy-verified-test.yml", "name: switch\n");
  commit();
  git("switch", "-q", "main");
  git("merge", "--no-ff", "-qm", "activate", "switch");
  const boundary = git("rev-parse", "HEAD");
  for (const f of [folder + "/verified-commit.sh", folder + "/verified_round.py", "worker/test/verified-checklist.json"]) {
    copyFileSync(join(root, f), join(cwd, f));
  }
  const planner = folder + "/test_deployment.py";
  write(planner, readFileSync(join(root, planner), "utf8").replace(/^BASE = \("[^"]+"/m, 'BASE = ("' + before + '"'));
  const reader = folder + "/verified_commit.py";
  const script = readFileSync(join(root, reader), "utf8");
  write(reader, script.replace(/^FULL_ID = .*$/m, "FULL_ID = " + (enabled ? "42" : "None")));
  write("design/screens/README.md", "| `home-phone.png` | / | 實作版 |\n");
  write("design/screens/studio.md", "| `studio-home.png` | / | 實作版 |\n");
  write("screens/home-phone.png", png);
  write("screens/studio-home.png", png);
  const sha = commit();
  write("gh", `#!/usr/bin/env python3
import json,sys
assert sys.argv[1:6] == ["api","--hostname","github.com","--method","GET"]
prefix = "repos/iamreal-tw/iamreal/actions/"
assert len(sys.argv) == 7 and sys.argv[6].startswith(prefix)
with open("pages.json") as f:
    print(json.dumps(json.load(f)[sys.argv[6][len(prefix):]]))
`);
  const pages: Record<string, unknown> = { [deployHistory]: { total_count: 0, workflow_runs: [] }, ["workflows/" + file]: { id: 42, path, state: "active" } };
  const runs: Run[] = [];
  function add(r: Run) {
    runs.push(r);
    const all = jobs(r);
    pages["runs/" + r.id + "/attempts/1/jobs?per_page=100&page=1"] = { total_count: all.length, jobs: all };
    return all;
  }
  function invoke(mode: string, r: Run, main = r.head_sha, needs: unknown = {}) {
    for (const sha of new Set([r.head_sha, ...runs.map(row => row.head_sha)])) {
      const rows = runs.filter(a => a.head_sha === sha);
      pages[list + "&head_sha=" + sha + "&per_page=100&page=1"] = { total_count: rows.length, workflow_runs: rows };
    }
    write("pages.json", JSON.stringify(pages));
    const cli = mode === "exact" || mode === "latest";
    const deploy = ["schedule", "workflow_dispatch", "workflow_run"].includes(mode);
    write("event.json", JSON.stringify({ workflow_run: r }));
    write("output", "");
    const command = deploy ? ["python3", "-I", "-B", planner] : cli ? ["bash", folder + "/verified-commit.sh"] : ["python3", "-I", "-B", folder + "/verified_round.py"];
    const out = spawnSync(command[0]!, [...command.slice(1), mode], {
      cwd, encoding: "utf8", input: JSON.stringify({ main, sha: r.head_sha }),
      env: { ...env, GITHUB_REPOSITORY: repo, GITHUB_EVENT_PATH: join(cwd, "event.json"), GITHUB_WORKFLOW_REF: repo + "/" + (deploy ? folder + "/" + deployWorkflow : path) + "@refs/heads/main",
        GITHUB_REF: "refs/heads/main", GITHUB_SHA: r.head_sha, GITHUB_RUN_ID: String(r.id),
        GITHUB_RUN_ATTEMPT: String(r.run_attempt), GITHUB_EVENT_NAME: deploy ? mode : r.event, RUNNER_TEMP: cwd, GITHUB_OUTPUT: join(cwd, "output"),
        NEEDS_JSON: JSON.stringify(needs) },
    });
    if (!cli) return { plan: readFileSync(join(cwd, "output"), "utf8"), status: out.status, text: out.stdout + out.stderr };
    assert.equal(out.status, 0, out.stderr);
    return JSON.parse(out.stdout);
  }
  return { before, boundary, sha, commit, invoke, add, pages, runs, write, cwd };
}

test("a skipped selection and all skipped calls must fail the actual finalizer (#1642)", (t) => {
  const f = fixture(t);
  const r = run(f.sha);
  r.status = "in_progress";
  r.conclusion = null;
  f.add(r);
  const skipped: Record<string, unknown> = Object.fromEntries(["verified-plan", ...children.map(c => c.slice(0, -4))].map(k => [k, { result: "skipped" }]));
  skipped.select = { result: "success", outputs: { action: "skip", reason: "already_attempted" } };
  const failed = f.invoke("finish", r, f.sha, skipped);
  assert.notEqual(failed.status, 0);
  assert.match(failed.text, /missing_jobs/);
});

function active(sha: string, id = 10, retry = false) {
  return { ...run(sha, id, retry), status: "in_progress", conclusion: null };
}

function needs(sha: string) {
  return {
    ...Object.fromEntries(children.map(c => [c.slice(0, -4), { result: "success", outputs: { passed: "true" } }])),
    "verified-plan": { result: "success", outputs: { sha } },
  };
}

test("a complete run can finish before deployment is enabled but can never qualify retroactively", (t) => {
  const f = fixture(t, false);
  const r = active(f.sha);
  const all = f.add(r);
  assert.equal(all.length, 39);
  assert.equal(all.filter(j => j.name.startsWith("android-flow.yml / ")).length, 11);
  const plan = f.invoke("plan", r);
  assert.equal(plan.status, 0, plan.text);
  assert.equal(readFileSync(join(f.cwd, "output"), "utf8"), "sha=" + f.sha + "\n");
  const finish = f.invoke("finish", r, f.sha, needs(f.sha));
  assert.equal(finish.status, 0, finish.text);
  Object.assign(r, run(f.sha));
  for (const mode of ["exact", "latest"]) assert.equal(f.invoke(mode, r).reason, "unregistered_workflow");
});

test("the finalizer refuses a non-successful or missing output from each direct dependency", (t) => {
  const f = fixture(t);
  const r = active(f.sha);
  f.add(r);
  const finish = (input: unknown) => f.invoke("finish", r, f.sha, input).status;
  const good = needs(f.sha);
  assert.equal(finish(good), 0);
  for (const file of children) {
    const id = file.slice(0, -4);
    for (const bad of [{ result: "skipped", outputs: { passed: "true" } }, { result: "failure", outputs: { passed: "true" } },
      { result: "success", outputs: {} }, { result: "success", outputs: { passed: "false" } }]) {
      assert.notEqual(finish({ ...good, [id]: bad }), 0, file);
    }
  }
  assert.notEqual(finish(needs("a".repeat(40))), 0);
  f.pages["workflows/" + file] = { id: 42, path, state: "disabled_manually" };
  assert.notEqual(finish(good), 0);
});

test("the actual finalizer checks every Android shard, other children and both screen tables", (t) => {
  const f = fixture(t);
  const r = active(f.sha);
  const all = f.add(r);
  const finish = () => f.invoke("finish", r, f.sha, needs(r.head_sha));
  assert.equal(finish().status, 0);
  for (const j of all.filter(j => j.name.startsWith("android-flow.yml / "))) {
    j.conclusion = "skipped";
    assert.notEqual(finish().status, 0, j.name);
    j.conclusion = "success";
  }
  for (const [jobName, stepName] of [
    ["part (1)", "Verify both generations of proofs from the fake app"],
    ["part (8)", "This part of the card proof flow"], ["build-tools", "Verify Android checkout"],
    ["android-flow", "The parts are the whole flow"], ["circuits", "Rebuild Spartan2 keys"],
    ["browser-tests (test:ui:1)", "Check the release WASM entries"], ["ios-tests", "check-app.sh"],
    ["typescript", "Require all three candidate parts"],
  ] as const) {
    const j = all.find(j => j.name.endsWith(" / " + jobName))!;
    const s = j.steps.find(s => s.name.startsWith(stepName))!;
    s.conclusion = "skipped";
    assert.notEqual(finish().status, 0, stepName);
    s.conclusion = "success";
  }
  const part = all.find(j => j.name.endsWith(" / part (7)"))!;
  part.name = "android-flow.yml / part (8)";
  assert.notEqual(finish().status, 0);
  part.name = "android-flow.yml / part (7)";
  part.run_id++;
  assert.notEqual(finish().status, 0);
  part.run_id--;
  const key = "runs/10/attempts/1/jobs?per_page=100&page=1";
  for (const altered of [
    all.filter(j => !j.name.endsWith(" / circuits")), all.filter(j => j !== part),
    all.filter(j => j.name === "verified-plan"), [...all, job(r, 99, "comment-web", [])],
  ]) {
    f.pages[key] = { total_count: altered.length, jobs: altered };
    assert.match(finish().text, /job_set/);
  }
  f.pages[key] = { total_count: all.length, jobs: all };
  rmSync(join(f.cwd, "screens/studio-home.png"));
  assert.match(finish().text, /screen_set/);
  f.write("screens/studio-home.png", "bad");
  assert.notEqual(finish().status, 0);
  f.write("screens/studio-home.png", png);
  f.write("screens/extra.png", png);
  assert.notEqual(finish().status, 0);
});

test("external checks bind the only successful formal completion to the original S and attempt", (t) => {
  const f = fixture(t);
  const r = run(f.sha);
  const all = f.add(r);
  const read = () => f.invoke("exact", r);
  const final = all.find(j => j.name === "verified")!;
  const success = read();
  assert.equal(success.state, "success", JSON.stringify(success));
  assert.deepEqual(success.sources, [{ run_id: 10, attempt: 1, url: "https://github.com/iamreal-tw/iamreal/actions/runs/10/attempts/1" }]);
  for (const patch of [{ run_attempt: 2 }, { event: "workflow_dispatch" }, { event: "schedule" }, { path: ".github/workflows/checks-verified.yml" },
    { head_repository: { full_name: "other" } }, { repository: { full_name: "other" } }, { workflow_id: 452723069 },
    { head_branch: "topic" }, { conclusion: "neutral" }]) {
    const original = { ...r };
    Object.assign(r, patch);
    assert.equal(read().state, "unknown", JSON.stringify(patch));
    Object.assign(r, original);
  }
  for (const patch of [{ name: "other" }, { conclusion: "failure" }, { run_attempt: 2 }, { run_id: 123 },
    { head_sha: "b".repeat(40) }, { steps: [] }, { steps: [step("Check rehearsal evidence")] },
    { steps: [step(complete), step(complete)] }, { steps: [{ ...step(complete), conclusion: "skipped" }] }]) {
    const original = { ...final };
    Object.assign(final, patch);
    assert.equal(read().state, "unknown", JSON.stringify(patch));
    Object.assign(final, original);
  }
  const key = "runs/10/attempts/1/jobs?per_page=100&page=1";
  f.pages[key] = { total_count: 2, jobs: [final, { ...final, id: 100 }] };
  assert.equal(read().reason, "missing_verified");
  f.pages[key] = { total_count: 2, jobs: [final] };
  assert.equal(read().reason, "incomplete_pages");
  f.pages[key] = { total_count: 1, jobs: [final] };
  assert.equal(read().state, "success"); // No second copy of child policy.
  delete f.pages[key];
  assert.equal(read().state, "unknown");
});

test("only one classified full retry after a real failure can qualify, even in reverse API order", (t) => {
  const f = fixture(t);
  const first = run(f.sha);
  first.conclusion = "failure";
  const retry = run(f.sha, 22, true);
  f.add(retry);
  const [failed] = f.add(first);
  const read = () => f.invoke("exact", retry);
  assert.equal(read().state, "unknown");
  failed!.conclusion = "failure";
  const success = read();
  assert.equal(success.state, "success", JSON.stringify(success));
  assert.equal(success.sources[0].run_id, 22);
  assert.equal(success.retry.previous.run_id, 10);
  assert.equal(success.retry.reason, "infrastructure");
  assert.equal(success.retry.actor, "alice");
  for (const patch of [{ run_attempt: 2 }, { conclusion: "success" }, { conclusion: "cancelled" },
    { status: "in_progress", conclusion: null }, { updated_at: retry.created_at }]) {
    const original = { ...first };
    Object.assign(first, patch);
    assert.equal(read().state, "unknown");
    Object.assign(first, original);
  }
  for (const patch of [{ run_attempt: 2 }, { event: "push" }, { display_title: "Retry 11 infrastructure" },
    { display_title: "Retry 10 other" }, { actor: { login: "" } }]) {
    const original = { ...retry };
    Object.assign(retry, patch);
    assert.equal(read().state, "unknown");
    Object.assign(retry, original);
  }
  retry.conclusion = "failure";
  assert.equal(read().state, "failure");
  f.add(run(f.sha, 23, true));
  assert.equal(read().reason, "conflicting_runs");
});

test("planning rejects a manual first round, a rerun, an obsolete request and a third round", (t) => {
  const f = fixture(t);
  const retry = active(f.sha, 12, true);
  f.add(retry);
  const plan = () => f.invoke("plan", retry);
  assert.notEqual(plan().status, 0);
  const first = run(f.sha);
  first.conclusion = "failure";
  f.add(first)[1]!.conclusion = "failure";
  assert.equal(plan().status, 0);
  retry.run_attempt = 2;
  assert.notEqual(plan().status, 0);
  retry.run_attempt = 1;
  f.add(active(f.sha, 13, true));
  assert.notEqual(plan().status, 0);
  f.runs.pop();
  f.commit();
  execFileSync("git", ["checkout", "--detach", "-q", retry.head_sha], { cwd: f.cwd });
  assert.match(plan().text, /stale_retry/);
});

test("latest uses first-parent order, stops at conflicting evidence and excludes preflight", (t) => {
  const f = fixture(t);
  const v = run(f.sha, 31);
  const cancelled = run(f.commit(), 33);
  cancelled.conclusion = "cancelled";
  f.add(cancelled);
  const s = run(f.commit(), 15);
  const old = run(f.before, 4);
  f.add(s);
  f.add(v);
  f.add(old);
  const latest = () => f.invoke("latest", s);
  assert.equal(latest().sha, s.head_sha);
  assert.equal(f.invoke("exact", cancelled, s.head_sha).reason, "cancelled");
  assert.equal(f.invoke("exact", s, v.head_sha).reason, "outside_activation");
  assert.equal(f.invoke("exact", old, s.head_sha).state, "unknown");
  s.conclusion = "failure";
  assert.equal(latest().sha, v.head_sha);
  s.status = "in_progress";
  s.conclusion = null;
  assert.equal(latest().sha, v.head_sha);
  f.add(run(s.head_sha, 19));
  assert.equal(latest().state, "unknown");
});

test("empty, duplicated, misplaced and malformed rows cannot shrink the two screen lists", (t) => {
  const f = fixture(t);
  const home = "| `home-phone.png` | / | 實作版 |\n";
  const studio = "| `studio-home.png` | / | 實作版 |\n";
  for (const [index, [main, extra]] of ([
    [home, ""], ["", studio], [home, studio + studio], [studio, home], [home + studio, studio],
    [home, studio + home], [home + studio.replace("實作版", "實作版（iOS）"), studio],
    [home, studio + "| `studio-INVALID.png` | / | 實作版 |\n"], [home, studio.replace("實作版", "插圖")],
  ] as const).entries()) {
    f.write("design/screens/README.md", main);
    f.write("design/screens/studio.md", extra);
    const r = active(f.commit(), 100 + index);
    f.add(r);
    const result = f.invoke("finish", r, r.head_sha, needs(r.head_sha));
    assert.notEqual(result.status, 0);
    assert.match(result.text, /invalid_screens/);
  }
});

test("the current commit's website inventory matches the union of both real screen tables", () => {
  const actual: string[] = JSON.parse(execFileSync("python3", ["-I", "-B", "-c", `
import json,sys
sys.path.insert(0, ".github/workflows")
from verified_round import screens
print(json.dumps(sorted(screens("HEAD"))))
`], { cwd: root, encoding: "utf8" }));
  const expected = ["README.md", "studio.md"].flatMap(file => readFileSync(join(root, "design/screens", file), "utf8").split("\n"))
    .filter(row => row.split("|").at(-2)?.trim() === "實作版")
    .flatMap(row => [...row.split("|")[1]!.matchAll(/`([a-z0-9-]+\.png)`/g)].map(match => "screen:" + match[1]!));
  assert.ok(expected.includes("screen:studio-login-phone.png"));
  assert.ok(expected.includes("screen:maintainer-page-desktop.png"));
  assert.deepEqual(actual, expected.sort());
});

const deployWorkflow = "deploy-verified-test.yml";
const deployHistory = "workflows/" + deployWorkflow + "/runs?branch=main&status=completed&per_page=30";
const pairVersions = "9ad5eb35-1ddf-48a3-b00c-0a1c8b276af2 18594daf-3287-4057-9e38-67a251505e1d";

test("only the first-parent activation merge and later commits qualify, and a second activation fails closed", (t) => {
  const f = fixture(t);
  const first = run(f.boundary);
  f.add(first);
  assert.equal(f.invoke("exact", first).state, "success");
  const old = run(f.before, 9);
  f.add(old);
  assert.equal(f.invoke("exact", old).reason, "outside_activation");
  assert.notEqual(f.invoke("workflow_run", old).status, 0);
  rmSync(join(f.cwd, folder, deployWorkflow));
  f.commit();
  assert.equal(f.invoke("exact", first).state, "unknown");
  f.write(folder + "/" + deployWorkflow, "name: switch again\n");
  f.commit();
  assert.equal(f.invoke("exact", first).reason, "invalid_history");
});

test("a missed notification and an older notification both select the newest verified first parent", (t) => {
  const f = fixture(t);
  const older = run(f.sha);
  f.add(older);
  const newer = run(f.commit(), 11);
  f.add(newer);
  const failed = { ...run(f.commit(), 12), conclusion: "failure" };
  f.add(failed);
  for (const mode of ["schedule", "workflow_dispatch", "workflow_run"]) {
    const reply = f.invoke(mode, older);
    assert.equal(reply.status, 0, reply.text);
    assert.match(reply.plan, new RegExp("sha=" + newer.head_sha + "\\n"));
    assert.match(reply.plan, /publish=yes/);
  }
  for (const bad of [failed, { ...older, id: 33 }, { ...older, run_attempt: 2 }, { ...older, event: "pull_request" },
    { ...older, head_repository: { full_name: "other/repo" } }, { ...older, workflow_id: 43 }, { ...older, path: "old.yml" }]) {
    assert.notEqual(f.invoke("workflow_run", bad).status, 0);
  }
});

test("a trusted pair avoids both uploads, a newer pair bars rollback and partial deployment stops reconciliation", (t) => {
  const f = fixture(t);
  const ok = run(f.sha);
  f.add(ok);
  const previous = { ...run(f.commit(), 91), path: folder + "/" + deployWorkflow, event: "workflow_run" };
  f.add({ ...run(previous.head_sha, 11), conclusion: "failure" });
  f.pages[deployHistory] = { total_count: 1, workflow_runs: [previous] };
  const pair = job(previous, 20, "Pair " + f.sha + " " + pairVersions, []);
  const rows = [pair];
  f.pages["runs/91/attempts/1/jobs?per_page=100&page=1"] = { total_count: 1, jobs: rows };
  const plan = () => f.invoke("schedule", ok);
  const same = plan();
  assert.equal(same.status, 0, same.text);
  assert.match(same.plan, /publish=no/);
  assert.ok(same.plan.includes("web=" + pairVersions.split(" ")[0]));
  pair.name = "Pair " + previous.head_sha + " " + pairVersions;
  assert.match(plan().text, /would_roll_back/);
  pair.name = "Pair bad";
  assert.match(plan().text, /invalid_pair/);
  previous.conclusion = "failure";
  rows[0] = job(previous, 21, "studio / deploy", ["Upload"]);
  assert.match(plan().text, /inspect_deployment_91/);
  rows[0] = job(previous, 22, "web / build", []);
  assert.match(plan().text, /inspect_deployment_91/);
  f.pages[deployHistory] = { total_count: 2, workflow_runs: [previous] };
  assert.match(plan().text, /incomplete_history/);
});
