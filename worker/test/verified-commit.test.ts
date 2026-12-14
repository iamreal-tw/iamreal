// Run the actual CLI in a temporary first-parent history. Only this copy has a
// registered full workflow. The gh substitute has no network or credentials.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import checklist from "./verified-checklist.json" with { type: "json" };
import { candidateSteps } from "./verified-jobs.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const folder = ".github/workflows";
const repo = { full_name: "iamreal-tw/iamreal" };
const android = "android-flow.yml";
const full = "checks-verified-main.yml";
const fullPage = "workflows/42/runs?branch=main&per_page=100&page=1";
const version = checklist.version;
type Checklist = { version: number; workflows: Record<string, Record<string, string[]>> };
const screens = ["home-phone.png", "home-desktop.png"];
const callers = Object.keys(checklist.workflows).filter(file => file !== android);
const workflow = (name: string) => name === android ? 440151146 : 42;
function run(sha: string, id = 10, file = full) {
  return {
    referenced_workflows: file !== full ? [] : callers.map(file => ({
      path: repo.full_name + "/" + folder + "/" + file + "@" + sha, ref: "refs/heads/main", sha,
    })),
    id, workflow_id: workflow(file), path: `${folder}/${file}`, repository: repo, head_repository: repo,
    event: "push", head_branch: "main", head_sha: sha, run_attempt: 1, status: "completed", conclusion: "success" as string | null,
  };
}
type Run = ReturnType<typeof run>;
const step = (name: string) => ({ name, status: "completed", conclusion: "success" });
function artifact(r: Run) {
  return {
    id: 1000 + r.id, name: "screens-web", digest: "sha256:" + "a".repeat(64), expired: false,
    workflow_run: { id: r.id, head_branch: "main", head_sha: r.head_sha },
  };
}
function receipt(r: Run, base: string, version: number, source: string) {
  const a = artifact(r);
  const payload = [r.head_sha, r.id, r.run_attempt, base, version, "cold", source, a.id, a.digest,
    screens.map(name => "screen:" + name).sort()];
  return "evidence=" + createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}
function jobs(r: Run, base = "-", cold = true, source = "20.1", snapshot: Checklist = checklist) {
  const native = r.path.endsWith("/" + android);
  const entries: [string, string[]][] = [];
  if (!native) {
    entries.push(["verified-plan", [`sha=${r.head_sha} base=${base} version=${snapshot.version} circuits=${cold ? "cold" : "reuse"} android=${source}`, "Freeze the range and native Android source"]]);
    entries.push(["select", ["Select main push"]]);
    entries.push(["verified", ["Check full verification evidence", receipt(r, base, snapshot.version, source), "Complete verified round"]]);
  }
  for (const [file, group] of Object.entries(snapshot.workflows)) {
    if (native && file !== android || !native && file === android && source !== "supplement") continue;
    if (!cold && file === "checks-circuits.yml") continue;
    const fromYaml = file === android ? null : candidateSteps(file);
    for (const [name, items] of Object.entries(group)) {
      const steps = fromYaml ? fromYaml(name, items) : items;
      entries.push([native ? name : file + " / " + name, steps]);
    }
  }
  return entries.map(([name, items], i) => ({
    id: r.id * 100 + i, name, run_id: r.id, run_attempt: r.run_attempt, head_sha: r.head_sha,
    head_branch: "main", status: "completed", conclusion: "success" as string | null, steps: items.map(step),
  }));
}

function fixture(t: TestContext, registered = true, reconciled = true) {
  const cwd = mkdtempSync(join(tmpdir(), "verified-commit-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    PATH: cwd + ":" + process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@example.invalid", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@example.invalid",
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  const write = (path: string, data: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), data, { mode: 0o755 });
  };
  write("worker/test/verified-checklist.json", JSON.stringify(checklist));
  write("design/screens/README.md", "| `home-phone.png`、`home-desktop.png` | / | 實作版 |\n");
  mkdirSync(join(cwd, folder), { recursive: true });
  for (const f of ["../circuits-paths.json", "changed-paths.sh", "verified-commit.sh", android]) {
    copyFileSync(join(root, folder, f), join(cwd, folder, f));
  }
  const reader = join(folder, "verified_commit.py");
  const script = readFileSync(join(root, reader), "utf8");
  const configured = registered ? script.replace("FULL_ID = None", "FULL_ID = 42") : script;
  write(reader, reconciled ? configured.replace("def index_complete(sha):", "def index_complete(sha):\n    return True") : configured);
  write("gh", `#!/usr/bin/env python3
import json, sys
assert sys.argv[1:6] == ["api", "--hostname", "github.com", "--method", "GET"]
prefix = "repos/iamreal-tw/iamreal/actions/"
assert len(sys.argv) == 7 and sys.argv[6].startswith(prefix)
key = sys.argv[6][len(prefix):]
with open("pages.json") as f:
    pages = json.load(f)
print(json.dumps(pages[key]))
if "/artifacts?" in key and "afterArtifacts" in pages:
    pages.update(pages.pop("afterArtifacts"))
    with open("pages.json", "w") as f:
        json.dump(pages, f)
`);
  const pages: Record<string, unknown> = { [fullPage]: { total_count: 0, workflow_runs: [] } };
  function commit(path = "worker/admin-ui/accounts.tsx") {
    write(path, path);
    git("add", "--all", "--", ".", ":!pages.json");
    git("commit", "-qm", "main", "--allow-empty");
    const sha = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/main", sha);
    return sha;
  }
  function add(r: Run, list = jobs(r)) {
    const filter = r.path.endsWith("/" + android) ? "&event=push" : "";
    const key = `workflows/${r.workflow_id}/runs?branch=main${filter}&per_page=100&page=1`;
    const page = (pages[key] ??= { total_count: 0, workflow_runs: [] as Run[] }) as { total_count: number; workflow_runs: Run[] };
    page.total_count++;
    page.workflow_runs.push(r);
    if (r.path.endsWith("/" + full)) {
      pages[`runs/${r.id}/artifacts?per_page=100&page=1`] = { total_count: 1, artifacts: [artifact(r)] };
    }
    pages[`runs/${r.id}`] = r;
    pages[`runs/${r.id}/attempts/${r.run_attempt}`] = r;
    pages[`runs/${r.id}/attempts/${r.run_attempt}/jobs?per_page=100&page=1`] = { total_count: list.length, jobs: list };
    return list;
  }
  function query(mode: string, main: string, sha = main, context: Record<string, string> = {}) {
    write("pages.json", JSON.stringify(pages));
    const input = { main, ...(mode === "latest" ? {} : { sha }), ...(mode === "android" ? { version } : {}) };
    const result = spawnSync("bash", [join(folder, "verified-commit.sh"), mode], { cwd, env: { ...env, ...context }, input: JSON.stringify(input), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const s = commit();
  return { s, add, query, pages, commit, git, write };
}

test("exact requires the full cold round and an independent Android attempt for S", (t) => {
  const { s, add, query } = fixture(t);
  add(run(s));
  add(run(s, 20, android));
  const result = query("exact", s);
  assert.equal(result.state, "success", JSON.stringify(result));
  assert.equal(result.sha, s);
  assert.equal(result.version, version);
  assert.equal(result.base, null);
  assert.equal(result.cold_rebuild, true);
  assert.equal(result.sources[0].run_id, 10);
  assert.equal(result.workflows[android].sources[0].url, "https://github.com/iamreal-tw/iamreal/actions/runs/20/attempts/1");
  assert.deepEqual(Object.keys(result.workflows).sort(), Object.keys(checklist.workflows).sort());
});

test("latest uses first-parent order, not run order, and keeps V when the new candidate fails", (t) => {
  const { s: v, commit, add, query } = fixture(t);
  const s = commit("worker/admin-ui/new.tsx");
  const newer = run(s, 30);
  const list = add(newer, jobs(newer, v, true, "40.1"));
  add(run(s, 40, android));
  const older = run(v);
  add(older);
  add(run(v, 20, android));
  assert.equal(query("latest", s).sha, s);
  assert.equal(query("latest", v).sha, v);
  const exact = query("exact", s);
  assert.equal(exact.base, v);
  assert.equal(exact.workflows["checks-circuits.yml"].state, "success");
  newer.conclusion = "failure";
  assert.equal(query("latest", s).reason, "conflicting_results");
  list.find(j => j.name === "checks.yml / go")!.conclusion = "failure";
  assert.equal(query("exact", s).state, "failure");
  assert.equal(query("latest", s).sha, v);
  newer.status = "in_progress";
  assert.equal(query("exact", s).state, "in_progress");
  assert.equal(query("latest", s).sha, v);
});

test("a missing V needs independent cold evidence and an unrelated range cannot hide a circuit edit", (t) => {
  const { s: v, commit, add, query, pages } = fixture(t);
  const s = commit("worker/admin-ui/new.ts");
  const later = commit("circuits/input");
  const r = run(s);
  const list = add(r, jobs(r, v, false));
  add(run(s, 20, android));
  assert.equal(query("exact", later, s).state, "unknown");
  list.splice(0, list.length, ...jobs(r, v, true));
  pages["runs/10/attempts/1/jobs?per_page=100&page=1"] = { total_count: list.length, jobs: list };
  assert.equal(query("exact", later, s).state, "success");
  add(run(later, 40, android));
  const next = run(later, 30);
  add(next, jobs(next, s, false, "40.1"));
  assert.equal(query("exact", later).state, "unknown");
});

test("unregistered workflows, API errors and conflicting runs never return a prior success", (t) => {
  const live = fixture(t, false);
  live.add(run(live.s));
  live.add(run(live.s, 20, android));
  assert.equal(live.query("exact", live.s).reason, "unregistered_workflow");
  const { s, add, query, commit, pages } = fixture(t);
  delete pages[fullPage];
  assert.equal(query("latest", s).reason, "api_error");
  add(run(s));
  add(run(s, 20, android));
  const newer = commit();
  assert.equal(query("exact", newer).state, "unverified");
  add({ ...run(s, 30), conclusion: "failure" });
  assert.equal(query("exact", s).state, "unknown");
  assert.equal(query("latest", newer).state, "unknown");
});

test("native push results distinguish full success, failure, pending, unexplained cancellation and missing parts", (t) => {
  const { add, query, s, pages } = fixture(t);
  const native = run(s, 20, android);
  const list = add(native);
  const read = () => query("android", s);
  assert.equal(read().state, "success");
  assert.equal(read().supplement.state, "none");
  const item = list.find(j => j.name === "part (4)")!;
  item.conclusion = "skipped";
  assert.equal(read().state, "unknown");
  native.conclusion = "failure";
  assert.equal(read().reason, "conflicting_results");
  item.conclusion = "failure";
  assert.equal(read().state, "failure");
  native.status = "in_progress";
  assert.equal(read().state, "in_progress");
  native.status = "completed";
  native.conclusion = "cancelled";
  pages["runs/20/attempts/1/jobs?per_page=100&page=1"] = { total_count: 0, jobs: [] };
  assert.equal(read().reason, "cancellation_unattributed");
});

test("a supplement is visible across attempts but never qualifies as an Android push", (t) => {
  const { add, query, s, pages } = fixture(t);
  const r = run(s);
  add(r, jobs(r, "-", true, "supplement"));
  pages["workflows/440151146/runs?branch=main&event=push&per_page=100&page=1"] = { total_count: 0, workflow_runs: [] };
  const result = query("android", s);
  assert.equal(result.state, "unknown");
  assert.equal(result.supplement.state, "success");
  assert.equal(result.supplement.sources[0].run_id, 10);
  assert.equal(query("exact", s).state, "unknown");
  add({ ...run(s, 20, android), conclusion: "failure" });
  assert.equal(query("exact", s).state, "unknown");
});

test("absence needs retained pushes on both sides and independent indexing of S", (t) => {
  const { add, query, s, commit, pages } = fixture(t);
  const missing = commit();
  const upper = commit();
  add(run(s, 20, android));
  add(run(upper, 21, android));
  const checks = { ...run(missing, 30, "checks.yml"), workflow_id: 424552313 };
  const key = `runs?head_sha=${missing}&event=push&branch=main&per_page=100&page=1`;
  pages["workflows/440151146/" + key] = { total_count: 0, workflow_runs: [] };
  pages[key] = { total_count: 0, workflow_runs: [] };
  assert.equal(query("android", upper, missing).reason, "insufficient_evidence");
  pages[key] = { total_count: 1, workflow_runs: [checks] };
  assert.equal(query("android", upper, missing).reason, "no_native_run");
});

test("other sources, mixed attempts, partial results and an unsupported plan do not qualify", (t) => {
  const { s, add, query, pages } = fixture(t);
  const r = run(s);
  const list = add(r);
  add(run(s, 20, android));
  const read = () => query("exact", s);
  for (const patch of [
    { repository: { full_name: "another/repo" } }, { head_repository: { full_name: "another/repo" } },
    { head_branch: "topic" }, { event: "pull_request" }, { event: "workflow_dispatch" },
    { path: ".github/workflows/diagnostic.yml" }, { workflow_id: 99 }, { conclusion: "cancelled" },
  ]) {
    const original = { ...r };
    Object.assign(r, patch);
    assert.equal(read().state, "unknown", JSON.stringify(patch));
    Object.assign(r, original);
  }
  const part = list.find(j => j.name.includes("typescript-parts"))!;
  for (const patch of [
    { name: "checks.yml / go" }, { head_sha: "a".repeat(40) }, { run_id: 99 },
    { run_attempt: 2 }, { head_branch: "other" }, { conclusion: "skipped" }, { steps: [] },
  ]) {
    const original = { ...part };
    Object.assign(part, patch);
    assert.equal(read().state, "unknown", JSON.stringify(patch));
    Object.assign(part, original);
  }
  const screen = list.find(j => j.name.endsWith(" / browser"))!.steps.at(-1)!;
  screen.conclusion = "skipped";
  assert.equal(read().reason, "missing_step");
  screen.conclusion = "success";
  const plan = list[0]!.steps[0]!;
  const original = plan.name;
  for (const value of [original.replace("sha=", "dry-run sha="), original.replace(`version=${version}`, `version=${version + 1}`),
    original.replace("20.1", "20.2"), original.replace("cold", "reuse")]) {
    plan.name = value;
    assert.equal(read().state, "unknown");
  }
  plan.name = original;
  pages["runs/10/attempts/1"] = { ...r };
  r.run_attempt = 2;
  pages["runs/10/attempts/2"] = r;
  pages["runs/10/attempts/2/jobs?per_page=100&page=1"] = { total_count: 2, jobs: jobs(r).slice(0, 2) };
  assert.equal(read().reason, "job_set");
});

test("a second page can contain either the only matching round or a conflicting one", (t) => {
  const { s, add, query, pages } = fixture(t);
  const r = run(s);
  add(r);
  add(run(s, 20, android));
  const key = "workflows/42/runs?branch=main&per_page=100&page=";
  const older = Array.from({ length: 100 }, (_, i) => run("a".repeat(40), 100 + i));
  pages[key + 1] = { total_count: 101, workflow_runs: older };
  pages[key + 2] = { total_count: 101, workflow_runs: [r] };
  assert.equal(query("exact", s).state, "success");
  older[0] = { ...run(s, 100), conclusion: "failure" };
  assert.equal(query("exact", s).reason, "conflicting_runs");
  delete pages[key + 2];
  assert.equal(query("latest", s).reason, "api_error");
});

test("an upper bound excludes newer candidates and a renamed or shortened checklist cannot pass", (t) => {
  const { s, query, add, commit, write } = fixture(t);
  const reduced = structuredClone(checklist);
  reduced.workflows["checks.yml"].go = [];
  write("worker/test/verified-checklist.json", JSON.stringify(reduced));
  const changed = commit();
  add(run(changed));
  add(run(changed, 20, android));
  assert.equal(query("exact", s, changed).reason, "invalid_history");
  assert.equal(query("exact", changed).reason, "invalid_checklist");
});

test("a successful summary does not mask skipped steps, an additional scenario or the wrong source", (t) => {
  const { s, query, add } = fixture(t);
  const steps = add(run(s)).find(j => j.name.includes("test:ui:2"))!.steps;
  const native = add(run(s, 20, android));
  steps.push(step("ui-1"));
  assert.equal(query("exact", s).state, "unknown");
  steps.pop();
  native.at(-1)!.steps.at(-1)!.conclusion = "skipped";
  const missing = query("exact", s);
  assert.equal(missing.state, "unknown");
  assert.equal(missing.workflows[android].reason, "missing_step");
});

test("a supplement remains ineligible even with a simulated index and cannot be repeated", (t) => {
  const { s, add, commit, query, pages } = fixture(t);
  const gap = commit();
  const main = commit();
  add(run(s, 20, android));
  add(run(main, 21, android));
  const checks = { ...run(gap, 30, "checks.yml"), workflow_id: 424552313 };
  pages[`workflows/440151146/runs?head_sha=${gap}&event=push&branch=main&per_page=100&page=1`] = { total_count: 0, workflow_runs: [] };
  pages[`runs?head_sha=${gap}&event=push&branch=main&per_page=100&page=1`] = { total_count: 1, workflow_runs: [checks] };
  const first = run(gap);
  add(first, jobs(first, "-", true, "supplement"));
  assert.equal(query("exact", main, gap).reason, "supplement_disabled");
  const again = run(gap, 11);
  add(again, jobs(again, "-", true, "supplement"));
  assert.equal(query("android", main, gap).supplement.reason, "conflicting_supplements");
  assert.equal(query("exact", main, gap).state, "unknown");
});

// Simulate a trusted provider, never a field supplied by a CLI caller.
function withReplacement(reader: string) {
  return readFileSync(join(root, reader), "utf8")
    .replace("def replacement_id(current):", "def replacement_id(current):\n    return 21");
}

test("a newer main run alone cannot explain cancellation, even before any job started", (t) => {
  const { s, add, query, commit, write } = fixture(t);
  const newer = commit();
  add({ ...run(s, 20, android), conclusion: "cancelled" }, []);
  add(run(newer, 21, android));
  assert.equal(query("android", newer, s).reason, "cancellation_unattributed");
  const reader = join(folder, "verified_commit.py");
  write(reader, withReplacement(reader));
  const proof = query("android", newer, s);
  assert.equal(proof.state, "superseded");
  assert.equal(proof.replacement.sha, newer);
  assert.equal(query("android", s).state, "unknown");
});

test("job pagination, changed attempts, contradictory reruns and incomplete screen evidence stop latest", (t) => {
  const { s, add, query, pages } = fixture(t);
  const r = run(s);
  const list = add(r);
  add(run(s, 20, android));
  const key = "runs/10/attempts/1/jobs?per_page=100&page=1";
  pages[key] = { total_count: 101, jobs: list };
  assert.equal(query("latest", s).reason, "incomplete_pages");
  pages[key] = { total_count: list.length, jobs: list };
  const browser = list.find(j => j.name.endsWith(" / browser"))!;
  const screen = browser.steps.pop()!;
  assert.equal(query("latest", s).state, "unknown");
  browser.steps.push(screen);
  pages["runs/10"] = { ...r, run_attempt: 2 };
  assert.equal(query("latest", s).reason, "changed_run");
  pages["runs/10/attempts/1"] = { ...r };
  r.run_attempt = 2;
  r.conclusion = "failure";
  pages["runs/10"] = r;
  pages["runs/10/attempts/2"] = r;
  pages["runs/10/attempts/2/jobs?per_page=100&page=1"] = { total_count: 0, jobs: [] };
  assert.equal(query("latest", s).reason, "conflicting_attempts");
});

test("unproven retention and indexing prevent both absence claims even with checks and adjacent runs", (t) => {
  const { s, add, commit, query, pages } = fixture(t, true, false);
  const gap = commit();
  const upper = commit();
  add(run(s, 20, android));
  add(run(upper, 21, android));
  const checks = { ...run(gap, 30, "checks.yml"), workflow_id: 424552313 };
  const key = `runs?head_sha=${gap}&event=push&branch=main&per_page=100&page=1`;
  pages["workflows/440151146/" + key] = { total_count: 0, workflow_runs: [] };
  pages[key] = { total_count: 1, workflow_runs: [checks] };
  const result = query("android", upper, gap);
  assert.equal(result.reason, "insufficient_evidence");
  assert.equal(result.supplement.state, "unknown");
  const round = run(gap);
  add(round, jobs(round, "-", true, "supplement"));
  assert.equal(query("exact", upper, gap).state, "unknown");
});

test("a schedule at a different default head cannot be silently excluded from supplement lookup", (t) => {
  const { s, add, commit, query } = fixture(t);
  const upper = commit();
  add(run(s, 20, android));
  const scheduled = { ...run(upper), event: "schedule" };
  add(scheduled, jobs(scheduled, "-", true, "supplement"));
  assert.equal(query("android", upper, s).supplement.reason, "wrong_source");
});

test("every registered checklist replays against its own historical jobs", (t) => {
  const versions: number[] = JSON.parse(execFileSync("python3", ["-I", "-B", "-c",
    'import json,runpy,sys; print(json.dumps(sorted(runpy.run_path(sys.argv[1])["CHECKLISTS"])))',
    join(root, folder, "verified_commit.py")], { encoding: "utf8" }));
  assert.equal(versions.at(-1), version);
  const { write, commit, add, query } = fixture(t);
  for (const v of versions) {
    const snapshot: Checklist = v === version ? checklist : JSON.parse(
      readFileSync(join(root, "worker/test", `verified-checklist.v${v}.json`), "utf8"));
    assert.equal(snapshot.version, v);
    write("worker/test/verified-checklist.json", JSON.stringify(snapshot));
    const sha = commit();
    const round = run(sha, v * 10);
    const native = run(sha, v * 10 + 1, android);
    add(round, jobs(round, "-", true, `${native.id}.1`, snapshot));
    add(native, jobs(native, "-", true, "", snapshot));
    const result = query("exact", sha);
    assert.equal(result.state, "success", JSON.stringify(result));
    assert.equal(result.version, v);
  }
});

test("both reviewed trigger revisions must map to the same concurrency group", (t) => {
  const { s, add, query, commit, write } = fixture(t);
  const modified = readFileSync(join(root, folder, android), "utf8") + "\n# test revision\n";
  write(join(folder, android), modified);
  const newer = commit();
  add({ ...run(s, 20, android), conclusion: "cancelled" }, []);
  add(run(newer, 21, android));
  const reader = join(folder, "verified_commit.py");
  const script = withReplacement(reader);
  write(reader, script);
  assert.equal(query("android", newer, s).state, "unknown");
  const digest = createHash("sha256").update(modified).digest("hex");
  for (const group of ["other", "android-flow-refs/heads/main"]) {
    write(reader, script.replace("ANDROID_POLICIES = {", `ANDROID_POLICIES = {\n    "${digest}": "${group}",`));
    assert.equal(query("android", newer, s).state, group === "other" ? "unknown" : "superseded");
  }
});

test("Android query errors are diagnostics without verdicts or a nullable version", (t) => {
  const { s, query, add, pages } = fixture(t);
  const failure = { query: "android", error: { code: "api_error" } };
  assert.deepEqual(query("android", s), failure);
  add(run(s, 20, android));
  delete pages[fullPage];
  assert.deepEqual(query("android", s), failure);
  pages[fullPage] = { total_count: 0, workflow_runs: [] };
  delete pages["runs/20/attempts/1/jobs?per_page=100&page=1"];
  assert.deepEqual(query("android", s), failure);
  assert.deepEqual(query("android", "bad"), { query: "android", error: { code: "invalid_history" } });
});

test("only the running plan itself can exclude its own not-yet-started supplement", (t) => {
  const { s, query, add, pages } = fixture(t);
  add(run(s, 20, android));
  const round = { ...run(s), status: "in_progress", conclusion: null };
  const plan = { ...jobs(round)[0]!, status: "in_progress", conclusion: null, steps: [] };
  const select = jobs(round)[1]!;
  add(round, [plan, select]);
  const context = {
    GITHUB_ACTIONS: "true", GITHUB_REPOSITORY: repo.full_name, GITHUB_REF: "refs/heads/main",
    GITHUB_WORKFLOW_REF: `${repo.full_name}/${folder}/${full}@refs/heads/main`, GITHUB_EVENT_NAME: "push",
    GITHUB_SHA: s, GITHUB_JOB: "verified-plan", GITHUB_RUN_ID: "10", GITHUB_RUN_ATTEMPT: "1",
  };
  const supplement = (env: Record<string, string>) => query("android", s, s, env).supplement.state;
  assert.equal(supplement({}), "unknown");
  assert.equal(supplement({ ...context, GITHUB_RUN_ID: "11" }), "unknown");
  assert.equal(supplement(context), "none");
  const key = "runs/10/attempts/1/jobs?per_page=100&page=1";
  const page = pages[key] as { total_count: number; jobs: unknown[] };
  for (const invalid of [[plan], [select, select], [plan, plan], [plan, { ...select, conclusion: "skipped" }],
    [plan, { ...select, steps: [step("Select rehearsal")] }], [select, plan, { ...plan, id: 99, name: "other" }]]) {
    Object.assign(page, { total_count: invalid.length, jobs: invalid });
    assert.equal(supplement(context), "unknown");
  }
  const running = jobs(round, "-", true, "supplement");
  pages["runs/10/attempts/1/jobs?per_page=100&page=1"] = { total_count: running.length, jobs: running };
  assert.equal(supplement(context), "in_progress");
  assert.equal(query("exact", s).state, "in_progress");
});

test("native Android pushes keep the same main queue across the workflow_call change", () => {
  const policies = JSON.parse(execFileSync("python3", ["-I", "-B", "-c",
    'import json,runpy,sys; print(json.dumps(runpy.run_path(sys.argv[1])["ANDROID_POLICIES"]))',
    join(root, folder, "verified_commit.py")], { encoding: "utf8" }));
  const before = "c3f5eaa72e5442b7cc10814072b05caa92f4569be6cbf2156e73593de0a5815d";
  const after = createHash("sha256").update(readFileSync(join(root, folder, android))).digest("hex");
  assert.equal(policies[before], "android-flow-refs/heads/main");
  assert.equal(policies[after], policies[before]);
});

test("only the registered push can qualify when a rehearsal exists at the same SHA", (t) => {
  const { s, add, query } = fixture(t);
  add({ ...run(s, 17, "checks-verified.yml"), workflow_id: 452723069, event: "workflow_dispatch" });
  add(run(s, 20, android));
  assert.equal(query("exact", s).state, "unverified");
  const push = run(s);
  const list = add(push);
  const read = () => query("exact", s);
  assert.equal(read().state, "success");
  push.path = folder + "/checks-verified.yml";
  assert.equal(read().reason, "wrong_source");
  push.path = folder + "/" + full;
  const select = list.find(j => j.name === "select")!;
  select.steps = [step("Select rehearsal")];
  assert.equal(read().reason, "missing_step");
  select.steps = [step("Select main push")];
  const reference = push.referenced_workflows[0]!;
  const original = { ...reference };
  for (const patch of [{ sha: "b".repeat(40) }, { ref: "refs/heads/other" }, { path: original.path + "@main" }]) {
    Object.assign(reference, patch);
    assert.equal(read().reason, "wrong_children");
    Object.assign(reference, original);
  }
  push.referenced_workflows.pop();
  assert.equal(read().reason, "wrong_children");
});

test("the run and attempt must agree on children through the end of verification", (t) => {
  const { s, add, query, pages } = fixture(t);
  const r = run(s);
  add(r);
  add(run(s, 20, android));
  const altered = structuredClone(r);
  altered.referenced_workflows[0]!.sha = "b".repeat(40);
  for (const key of ["runs/10", "runs/10/attempts/1"]) {
    pages[key] = altered;
    assert.equal(query("exact", s).reason, "wrong_children");
    pages[key] = r;
  }
  pages.afterArtifacts = { "runs/10": altered };
  assert.equal(query("exact", s).reason, "wrong_children");
  pages.afterArtifacts = { "runs/10": { ...r, run_attempt: 2, status: "queued", conclusion: null } };
  assert.equal(query("latest", s).reason, "changed_run");
});

test("even two complete successful attempts cannot attribute a run-level artifact", (t) => {
  const { s, add, query, pages } = fixture(t);
  const r = run(s);
  add(r);
  add(run(s, 20, android));
  pages["runs/10/attempts/1"] = { ...r };
  r.run_attempt = 2;
  const second = jobs(r);
  pages["runs/10/attempts/2"] = r;
  pages["runs/10/attempts/2/jobs?per_page=100&page=1"] = { total_count: second.length, jobs: second };
  assert.equal(query("exact", s).reason, "unverifiable_attempt");
});

test("the formal receipt binds the original screens archive, run and successful steps in order", (t) => {
  const { s, add, query, pages } = fixture(t);
  const r = run(s);
  const list = add(r);
  add(run(s, 20, android));
  const read = () => query("exact", s);
  const job = list.find(j => j.name === "verified")!;
  const [check, evidence, complete] = job.steps as [ReturnType<typeof step>, ReturnType<typeof step>, ReturnType<typeof step>];
  for (const steps of [[complete], [step("Check rehearsal evidence")], [check, complete],
    [check, complete, evidence], [check, evidence, evidence, complete],
    [check, { ...evidence, conclusion: "skipped" }, complete],
    [check, step(receipt(run(s, 11), "-", version, "20.1")), complete]]) {
    job.steps = steps;
    assert.equal(read().state, "unknown");
  }
  job.steps = [check, evidence, complete];
  const key = "runs/10/artifacts?per_page=100&page=1";
  const a = artifact(r);
  for (const artifacts of [[], [a, { ...a, id: 1111 }], [{ ...a, expired: true }],
    [{ ...a, workflow_run: { ...a.workflow_run, head_sha: "b".repeat(40) } }],
    [{ ...a, workflow_run: { ...a.workflow_run, id: 11 } }],
    [{ ...a, id: 1234 }], [{ ...a, digest: "sha256:" + "b".repeat(64) }]]) {
    pages[key] = { total_count: artifacts.length, artifacts };
    assert.equal(read().state, "unknown");
  }
  pages[key] = { total_count: 1, artifacts: [a] };
  assert.equal(read().state, "success");
  const part = list.find(j => j.name.includes("test:ui:1"))!;
  for (const name of ["Check the release WASM entries", "Verify the candidate checkout",
    "The tests of this part, one after the other", "Record the completed candidate part"]) {
    const item = part.steps.find(s => s.name === name)!;
    item.conclusion = "skipped";
    assert.equal(read().reason, "missing_step");
    item.conclusion = "success";
  }
});

test("formal verification requires a cold rebuild even for an unrelated range with a valid base", (t) => {
  const { s: v, commit, query, add } = fixture(t);
  add(run(v));
  add(run(v, 20, android));
  const s = commit("worker/admin-ui/b.ts");
  const push = run(s, 30);
  add(push, jobs(push, v, false, "40.1"));
  add(run(s, 40, android));
  assert.equal(query("exact", v).state, "success");
  assert.equal(query("exact", s).reason, "cold_rebuild_required");
});
