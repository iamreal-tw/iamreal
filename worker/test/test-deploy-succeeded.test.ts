import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";

const repo = join(WORKER_DIR, "..");
const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
const later = "f".repeat(40);
const run = { id: 7, head_sha: later, head_branch: "main", conclusion: "success" };
const pair = { name: `Pair ${sha} web-version studio-version`, conclusion: "success" };

test("a production tag requires a successful Pair job of both test sites for its exact commit", () => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-tested-deploy-"));
  try {
    // The fake API: the list of runs, then the jobs of run 7.
    writeFileSync(join(dir, "curl"), `#!/bin/bash
set -eu
base="https://api.example.test/repos/example/repo/actions"
case "\${@: -1}" in
  "$base/workflows/deploy-verified-test.yml/runs?branch=main&status=success&per_page=100") printf '%s' "$RUNS";;
  "$base/runs/7/jobs?per_page=100") printf '%s' "$JOBS";;
  *) exit 99;;
esac
exit "\${CURL_STATUS:-0}"
`, { mode: 0o755 });
    const check = (runs: unknown, jobs: unknown, ref = "refs/tags/v2026.12.12.1", curlStatus = "0") =>
      spawnSync("bash", [".github/workflows/test-deploy-succeeded.sh"], {
        cwd: repo,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          GH_TOKEN: "fake-token",
          GITHUB_API_URL: "https://api.example.test",
          GITHUB_REPOSITORY: "example/repo",
          GITHUB_REF: ref,
          RUNS: JSON.stringify(runs),
          JOBS: JSON.stringify(jobs),
          CURL_STATUS: curlStatus,
        },
      });
    // The run's own commit may be a later one: the Pair job names the deployed commit.
    const accepted = check({ workflow_runs: [run] }, { jobs: [{ name: "plan", conclusion: "success" }, pair] });
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
    for (const [runs, jobs] of [
      [[], [pair]],
      [[{ ...run, head_branch: "other" }], [pair]],
      [[{ ...run, conclusion: "failure" }], [pair]],
      [[run], []],
      [[run], [{ ...pair, conclusion: "failure" }]],
      [[run], [{ ...pair, name: `Pair ${"0".repeat(40)} web-version studio-version` }]],
      [[run], [{ ...pair, name: `Pair ${sha}0 web-version studio-version` }]],
    ] as const) {
      const denied = check({ workflow_runs: runs }, { jobs });
      assert.equal(denied.status, 1, denied.stdout + denied.stderr);
      assert.match(denied.stdout, /no successful Pair job/);
    }
    for (const ref of ["refs/heads/main", "refs/tags/v1", "refs/tags/v2026.99.99"]) {
      assert.match(check({ workflow_runs: [run] }, { jobs: [pair] }, ref).stdout, /expected a date version tag/);
    }
    assert.equal(check({}, { jobs: [pair] }).status, 1);
    assert.equal(check({ workflow_runs: [{ ...run, id: "7; rm" }] }, { jobs: [pair] }).status, 1);
    assert.equal(check({ workflow_runs: [run] }, { jobs: [pair] }, undefined, "22").status, 1);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
