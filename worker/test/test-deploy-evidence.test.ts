// The deployment receipts and the read-only rehearsal use only made-up replies.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";
import { ACTIONS, jobsIn, readYaml, type Yaml } from "./workflows.ts";

const script = join(WORKER_DIR, "../.github/workflows/test-deploy-evidence.sh");
const sha = "a".repeat(40);
const main = "b".repeat(40);
const site = "iamreal-test";
const studio = "iamreal-studio-test";
const version = "9ad5eb35-1ddf-48a3-b00c-0a1c8b276af2";
const other = "18594daf-3287-4057-9e38-67a251505e1d";
const output = (name: string, id: string) => ({
  type: "deploy", version: 1, worker_name: name, wrangler_environment: "test", version_id: id,
  worker_tag: "private", targets: ["private"], timestamp: "2026-12-14T00:00:00.000Z",
});

function call(dir: string, args: string[], env: Record<string, string> = {}, input = "") {
  copyFileSync(script, join(dir, "evidence.sh"));
  const run = spawnSync("bash", ["evidence.sh", ...args], {
    cwd: dir, encoding: "utf8", input, env: { PATH: dir + ":" + process.env.PATH, ...env },
  });
  assert.doesNotMatch(run.stdout + run.stderr, /private/);
  return run;
}

function record(name: string, rows: unknown[], result = "success", missing = "") {
  const dir = mkdtempSync(join(tmpdir(), "receipt-"));
  try {
    writeFileSync(join(dir, "deploy.jsonl"), rows.map(r => JSON.stringify(r)).join("\n"));
    const run = call(dir, ["record", name], {
      RUNNER_TEMP: dir, DEPLOY_SHA: sha, GITHUB_RUN_ID: name === site ? "31" : "32", GITHUB_RUN_ATTEMPT: "2",
      UPLOAD_RESULT: result, NOT_CONFIGURED: missing,
    });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a site records the uploaded version, never guesses which version serves traffic", () => {
  for (const [name, id] of [[site, version], [studio, other]] as const) {
    const receipt = record(name, [output(name, id)]);
    assert.equal(receipt.site, name);
    assert.equal(receipt.sha, sha);
    assert.equal(receipt.environment, "test");
    assert.equal(receipt.attempt, 2);
    assert.equal(receipt.upload, "uploaded");
    assert.equal(receipt.version_id, id);
    assert.equal(receipt.effective_version_id, null);
    assert.equal(receipt.state, "unknown");
    assert.equal(new Date(receipt.checked_at).toISOString().slice(0, 19), receipt.checked_at.slice(0, 19));
    assert.equal(record(name, [], "skipped").upload, "skipped");
    assert.equal(record(name, [output(name, id)], "failure").upload, "unknown");
    assert.equal(record(name, [output(name, id)], "cancelled").upload, "unknown");
    for (const rows of [[], [output(name, "private")], [output(name, id), output(name, id)],
      [output("private", id)], [{ ...output(name, id), wrangler_environment: "production" }]]) {
      assert.equal(record(name, rows).upload, "unknown");
    }
  }
  assert.equal(record(studio, [], "success", "true").upload, "not_configured");
});

const source = { run_id: 123, attempt: 1, url: "https://github.com/iamreal-tw/iamreal/actions/runs/123/attempts/1" };
const complete = { state: "success", reason: "complete", sources: [source] };
const workflows = {
  "checks.yml": complete, "checks-browser.yml": complete, "checks-ios.yml": complete, "android-flow.yml": complete,
  "checks-circuits.yml": { state: "not_applicable", reason: "unrelated", sources: [] },
};
const exact = { query: "exact", main, sha, base: "c".repeat(40), version: 2, cold_rebuild: false, ...complete, workflows };

function verifier(dir: string) {
  writeFileSync(join(dir, "verified-commit.sh"), `set -eu
test "$1" = exact
jq -e '. == {"main":"${main}","sha":"${sha}"}' >/dev/null
printf '%s\\n' "$ANSWER"
exit "$STATUS"
`);
}

test("a notification at T hands the exact result S to both sites without enabling the upload job", () => {
  const dir = mkdtempSync(join(tmpdir(), "deploy-commit-"));
  try {
    verifier(dir);
    const pin = call(dir, ["pin", main, sha], { ANSWER: JSON.stringify(exact), STATUS: "0" });
    assert.equal(pin.status, 0);
    const notification = { event_name: "workflow_run", sha: main };
    const inputs = { verified_sha: pin.stdout.trim() };
    writeFileSync(join(dir, "git"), '#!/bin/sh\ntest "$*" = "rev-parse HEAD" && echo "$FAKE_HEAD"\n', { mode: 0o755 });
    for (const file of ["deploy-test.yml", "deploy-studio-test.yml"]) {
      const yaml = readFileSync(join(WORKER_DIR, "../.github/workflows", file), "utf8");
      // Stand in for the runner's expression and checkout. Neither workflow accepts this event.
      const flow = readYaml(yaml) as Record<string, Yaml>;
      assert.deepEqual(flow.on, { push: { branches: ["main"] } });
      assert.deepEqual(flow.env, { DEPLOY_SHA: "${{ github.event_name == 'push' && github.sha || inputs.verified_sha }}" });
      const selected = notification.event_name === "push" ? notification.sha : inputs.verified_sha;
      assert.equal(selected, sha);
      const jobs = jobsIn(yaml);
      assert.equal(jobs.deploy!.if, "github.event_name == 'push' && github.ref == 'refs/heads/main' && github.repository == 'iamreal-tw/iamreal'");
      for (const job of [jobs.build!, jobs.deploy!]) {
        const steps = job.steps as { uses?: string; with?: unknown; run?: string }[];
        const at = steps.findIndex(s => s.uses?.startsWith("actions/checkout@"));
        assert.deepEqual(steps[at]!.with, { "persist-credentials": "false", ref: "${{ env.DEPLOY_SHA }}" });
        for (const head of [selected, notification.sha, sha.slice(0, 7)]) {
          const result = spawnSync("bash", ["-c", steps[at + 1]!.run!], {
            env: { GITHUB_SHA: notification.sha, DEPLOY_SHA: selected, FAKE_HEAD: head, PATH: dir + ":" + process.env.PATH },
          });
          assert.equal(result.status === 0, head === sha);
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pin only the requested S after a complete exact query at T", () => {
  const dir = mkdtempSync(join(tmpdir(), "exact-"));
  try {
    verifier(dir);
    const pin = (answer: unknown, status = 0) => call(dir, ["pin", main, sha], {
      ANSWER: typeof answer === "string" ? answer : JSON.stringify(answer), STATUS: String(status),
    });
    assert.equal(pin(exact).stdout.trim(), sha);
    const first = { ...exact, base: null, cold_rebuild: true, workflows: { ...workflows, "checks-circuits.yml": complete } };
    assert.equal(pin(first).stdout.trim(), sha);
    assert.notEqual(pin(exact, 1).status, 0);
    const rerun = { ...source, attempt: 2, url: source.url.replace("attempts/1", "attempts/2") };
    const independent = { ...complete, sources: [{ ...source, run_id: 456, url: source.url.replace("/123/", "/456/") }] };
    assert.equal(pin({ ...exact, workflows: { ...workflows, "android-flow.yml": independent } }).stdout.trim(), sha);
    for (const answer of [
      { ...exact, workflows: { ...workflows, "checks-ios.yml": independent } },
      { ...exact, workflows: { ...workflows, "checks-ios.yml": { ...complete, sources: [rerun] } } },
      "private", JSON.stringify(exact) + "\n{}", { ...exact, sha: main }, { ...exact, main: sha },
      { ...exact, query: "android" }, { ...exact, query: "latest" }, { ...exact, state: "unknown" },
      { ...exact, version: null }, { ...exact, base: null }, { ...exact, cold_rebuild: true },
      { ...exact, sources: [] }, { ...exact, sources: [{ ...source, attempt: 2 }] },
      { ...exact, workflows: { "android-flow.yml": complete } },
      { ...exact, workflows: { ...workflows, "checks.yml": { ...complete, state: "failure" } } },
      { ...exact, workflows: { ...workflows, "checks-ios.yml": { ...complete, sources: [] } } },
    ]) {
      const rejected = pin(answer);
      assert.notEqual(rejected.status, 0);
      assert.equal(rejected.stdout, "");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an unregistered workflow or insufficient evidence stops before selection and reports an unknown pair", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "unverified-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  verifier(dir);
  writeFileSync(join(dir, "gh"), "#!/bin/sh\necho read >> unexpected\nexit 1\n", { mode: 0o755 });
  for (const reason of ["unregistered_workflow", "insufficient_evidence"]) {
    const answer = { ...exact, state: "unknown", reason, version: null, base: null, cold_rebuild: null, sources: [] };
    const env = { ANSWER: JSON.stringify(answer), STATUS: "0" };
    const pin = call(dir, ["pin", main, sha], env);
    assert.notEqual(pin.status, 0);
    assert.equal(pin.stdout, "");
    const replay = call(dir, ["rehearse", main, sha, "31", "2", "32", "2"], env);
    assert.notEqual(replay.status, 0);
    assert.deepEqual(JSON.parse(replay.stdout), { state: "unknown", paired: false, rehearsal: true, release_eligible: false });
    assert.ok(!existsSync(join(dir, "unexpected")));
  }
});

// GitHub's attempt and jobs endpoints, the one named artifact downloaded
// from that run, and a service observation obtained independently of GitHub.
function evidence(name: string, id: string) {
  const web = name === site;
  const receipt = record(name, [output(name, id)]);
  receipt.checked_at = "2026-01-01T00:00:00Z";
  const repo = { full_name: "iamreal-tw/iamreal" };
  const run = {
    id: receipt.run_id, run_attempt: 2, head_sha: sha, head_branch: "main", event: "push",
    path: receipt.workflow, workflow_id: web ? 424562882 : 437843837, repository: repo, head_repository: repo,
    status: "completed", conclusion: "success",
  };
  const job = (title: string, steps: string[]) => ({
    name: title, head_sha: sha, run_id: run.id, run_attempt: 2, status: "completed", conclusion: "success",
    steps: ["Check the deployment commit", ...steps].map(name => ({ name, status: "completed", conclusion: "success" })),
  });
  const copies = (action: string) => Array<string>(web ? 4 : 1).fill("Run " + action + "@" + ACTIONS[action]!.sha);
  const jobs = { total_count: 2, jobs: [
    job("build", [...(web ? [
      "Build the card proof page and the Worker, and check both builds",
      "Build the proof and CRL tree Container", "Pack the rebuilt web proving keys",
    ] : ["Build the studio's Worker, and check the build"]), ...copies("actions/upload-artifact")]),
    job("deploy", [
      ...copies("actions/download-artifact"),
      ...(web ? ["Load the prebuilt proof Container", "Publish the web proving keys", "Check the public web proving keys before deploying"] : []),
      "Upload to " + name, ...(web ? ["Check the published web proving keys"] : []),
      "Record the test deployment", "Keep the test deployment receipt",
    ]),
  ] };
  return { receipt, run, jobs };
}

test("rehearsal re-reads both attempts and requires simultaneous, exclusive traffic to both uploaded versions", () => {
  const dir = mkdtempSync(join(tmpdir(), "rehearse-"));
  try {
    verifier(dir);
    writeFileSync(join(dir, "gh"), `#!/bin/bash
set -eu
case "$*" in
  "api repos/iamreal-tw/iamreal/actions/runs/"3[12]"/attempts/2") cat "$2.json" ;;
  "api repos/iamreal-tw/iamreal/actions/runs/"3[12]"/attempts/2/jobs") cat "$2.json" ;;
  "run download 31 --repo iamreal-tw/iamreal --name receipt-iamreal-test-${sha}-31-2 --dir "*|\
  "run download 32 --repo iamreal-tw/iamreal --name receipt-iamreal-studio-test-${sha}-32-2 --dir "*)
    cp "$3-receipt" "$9/receipt.json" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
    const web = evidence(site, version);
    const designer = evidence(studio, other);
    const checked = "2026-01-01T00:01:00Z";
    const observe = (id: string) => ({ checked_at: checked, versions: [{ version_id: id, percentage: 100 }], private: "private" });
    const snapshot = { [site]: observe(version), [studio]: observe(other) };
    const replay = (second = designer, input: unknown = snapshot) => {
      for (const { receipt, run, jobs } of [web, second]) {
        const file = join(dir, "repos/iamreal-tw/iamreal/actions/runs", String(run.id), "attempts/2");
        mkdirSync(file, { recursive: true });
        writeFileSync(file + ".json", JSON.stringify(run));
        writeFileSync(join(file, "jobs.json"), JSON.stringify(jobs));
        writeFileSync(join(dir, run.id + "-receipt"), JSON.stringify(receipt));
      }
      return call(dir, ["rehearse", main, sha, "31", "2", "32", "2"], {
        ANSWER: JSON.stringify(exact), STATUS: "0",
      }, JSON.stringify(input));
    };
    const success = replay();
    assert.equal(success.status, 0, success.stderr);
    const answer = JSON.parse(success.stdout);
    assert.equal(answer.rehearsal, true);
    assert.equal(answer.release_eligible, false);
    assert.equal(answer.sha, sha);
    assert.equal(answer.paired, true);
    assert.deepEqual(answer.sites.map((s: {effective_version_id: string}) => s.effective_version_id), [version, other]);
    for (const change of [{ head_sha: main }, { event: "pull_request" }, { run_attempt: 1 }, { workflow_id: 424562882 },
      { head_branch: "other" }, { conclusion: "cancelled" }, { repository: { full_name: "other" } }]) {
      assert.notEqual(replay({ ...designer, run: { ...designer.run, ...change } }).status, 0);
    }
    for (const change of [{ site }, { sha: main }, { attempt: 1 }, { environment: "production" },
      { upload: "not_configured" }, { upload: "skipped" }, { upload: "unknown" }, { version_id: null }]) {
      assert.notEqual(replay({ ...designer, receipt: { ...designer.receipt, ...change } }).status, 0);
    }
    const onlyBuild = structuredClone(designer);
    onlyBuild.jobs.jobs.pop();
    assert.notEqual(replay(onlyBuild).status, 0);
    for (const job of [0, 1]) {
      const incomplete = structuredClone(designer);
      const steps = incomplete.jobs.jobs[job]!.steps;
      steps.splice(steps.findIndex(s => s.name.includes("-artifact@")), 1);
      assert.notEqual(replay(incomplete).status, 0);
    }
    const skipped = structuredClone(designer);
    skipped.jobs.jobs[1]!.steps.find(s => s.name === "Upload to " + studio)!.conclusion = "skipped";
    assert.notEqual(replay(skipped).status, 0);
    for (const observation of [null, observe(version), { ...observe(other), checked_at: "2026-01-01T00:01:01Z" },
      { ...observe(other), versions: [{ version_id: other, percentage: 50 }] },
      { ...observe(other), versions: [...observe(other).versions, ...observe(version).versions] }]) {
      const result = replay(designer, { ...snapshot, [studio]: observation });
      assert.notEqual(result.status, 0);
      assert.equal(JSON.parse(result.stdout).paired, false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
