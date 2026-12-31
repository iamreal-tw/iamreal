// The deployment receipts and the traffic checks use only made-up replies.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";
import { jobsIn, readYaml, type Yaml } from "./workflows.ts";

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
    assert.equal(receipt.workflow, ".github/workflows/deploy-verified-test.yml");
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

test("a notification at T hands the exact result S to both sites through the paired caller", () => {
  const dir = mkdtempSync(join(tmpdir(), "deploy-commit-"));
  try {
    const notification = { sha: main };
    const inputs = { verified_sha: sha };
    writeFileSync(join(dir, "git"), '#!/bin/sh\ntest "$*" = "rev-parse HEAD" && echo "$FAKE_HEAD"\n', { mode: 0o755 });
    for (const file of ["deploy-test.yml", "deploy-studio-test.yml"]) {
      const yaml = readFileSync(join(WORKER_DIR, "../.github/workflows", file), "utf8");
      // Stand in for the runner's expression and checkout. Only the paired caller may supply S.
      const flow = readYaml(yaml) as Record<string, Yaml>;
      assert.deepEqual(Object.keys(flow.on!), ["workflow_call"]);
      assert.deepEqual(flow.env, { DEPLOY_SHA: "${{ inputs.verified_sha }}", BUILD_RUN: "${{ inputs.build_run || github.run_id }}" });
      const selected = inputs.verified_sha;
      assert.equal(selected, sha);
      const jobs = jobsIn(yaml);
      assert.equal(jobs.deploy!.if, "github.workflow_ref == 'iamreal-tw/iamreal/.github/workflows/deploy-verified-test.yml@refs/heads/main' && github.ref == 'refs/heads/main' && github.run_attempt == 1");
      for (const job of [jobs.build!, jobs.deploy!]) {
        const steps = job.steps as { uses?: string; with?: unknown; run?: string }[];
        const at = steps.findIndex(s => s.uses?.startsWith("actions/checkout@"));
        // The build rebuilds the circuit table's earlier rows from their commits, so it takes the whole history.
        const history = steps.some(s => s.run?.includes("rebuild-keys.sh")) ? { "fetch-depth": "0" } : {};
        assert.deepEqual(steps[at]!.with, { "persist-credentials": "false", ...history, ref: "${{ env.DEPLOY_SHA }}" });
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

const paired = jobsIn(readFileSync(join(WORKER_DIR, "../.github/workflows/deploy-verified-test.yml"), "utf8"));
function command(job: string) {
  return (paired[job]!.steps as { run: string }[])[0]!.run;
}

test("only the current single 100% version matches a site's own upload, with no response in the log", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "traffic-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const summary = join(dir, "summary");
  writeFileSync(join(dir, "curl"), `#!/bin/bash
set -eu
read -r auth
test "$auth" = "Authorization: Bearer fake"
test "$*" = "-qfsS --max-time 60 --header @- https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/scripts/$SITE/deployments"
printf '%s' "$REPLY_JSON"
`, { mode: 0o755 });
  const one = { version_id: version, percentage: 100 };
  const answer = (versions: unknown) => JSON.stringify({ success: true, result: { deployments: [
    { id: other, private: "not-shown", versions }, { versions: [one] },
  ] } });
  for (const name of ["after-web", "after-studio", "recheck-web"]) {
    const run = (data: string, token = "fake") => {
      writeFileSync(summary, "");
      const r = spawnSync("bash", ["-c", command(name)], {
        encoding: "utf8", env: { PATH: dir + ":" + process.env.PATH, SITE: name.endsWith("web") ? site : studio,
          CLOUDFLARE_ACCOUNT_ID: "b".repeat(32), CLOUDFLARE_API_TOKEN: token, EXPECTED: version,
          GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: join(dir, "output"), REPLY_JSON: data },
      });
      assert.doesNotMatch(r.stdout + r.stderr + readFileSync(summary, "utf8"), /not-shown|fake/);
      return r.status;
    };
    assert.equal(run(answer([one])), 0);
    assert.match(readFileSync(summary, "utf8"), new RegExp(version));
    assert.match(readFileSync(join(dir, "output"), "utf8"), new RegExp("deployment=" + other));
    for (const data of [answer([]), answer([one, one]), answer([{ ...one, percentage: 99 }]),
      answer([{ ...one, version_id: other }]), answer([one]).replace("true", "false"), "{}", "", "bad"]) {
      assert.notEqual(run(data), 0);
    }
    assert.notEqual(run(answer([one]), ""), 0);
  }
});

test("a pair requires all jobs and the same web deployment on both sides of the studio observation", () => {
  const success = { result: "success" };
  const observed = { ...success, outputs: { deployment: other } };
  const good = { plan: success, web: success, studio: success, "after-web": observed, "after-studio": success, "recheck-web": observed };
  const check = (results: unknown) => spawnSync("bash", ["-c", command("pair")], {
    encoding: "utf8", env: { PATH: process.env.PATH, RESULTS: JSON.stringify(results) },
  }).status;
  assert.equal(check(good), 0);
  for (const job of Object.keys(good)) {
    for (const result of ["skipped", "failure", "cancelled"]) assert.notEqual(check({ ...good, [job]: { result } }), 0);
  }
  assert.notEqual(check({ ...good, "after-web": success, "recheck-web": success }), 0);
  assert.notEqual(check({ ...good, "recheck-web": { ...success, outputs: { deployment: version } } }), 0);
});
