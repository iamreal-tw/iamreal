import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";

const repo = join(WORKER_DIR, "..");
const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
const success = { head_sha: sha, head_branch: "main", event: "push", conclusion: "success" };

test("a production tag requires a successful test deployment of its exact commit", () => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-tested-deploy-"));
  try {
    writeFileSync(join(dir, "curl"), `#!/bin/bash
set -eu
[[ "\${@: -1}" = "https://api.example.test/repos/example/repo/actions/workflows/deploy-test.yml/runs?head_sha=$EXPECTED_SHA&branch=main&event=push&status=success&per_page=100" ]]
printf '%s' "$REPLY"
exit "\${CURL_STATUS:-0}"
`, { mode: 0o755 });
    const run = (reply: unknown, ref = "refs/tags/v2026.12.12.1", curlStatus = "0") =>
      spawnSync("bash", [".github/workflows/test-deploy-succeeded.sh"], {
        cwd: repo,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${dir}:${process.env.PATH}`,
          EXPECTED_SHA: sha,
          GH_TOKEN: "fake-token",
          GITHUB_API_URL: "https://api.example.test",
          GITHUB_REPOSITORY: "example/repo",
          GITHUB_REF: ref,
          REPLY: JSON.stringify(reply),
          CURL_STATUS: curlStatus,
        },
      });
    const accepted = run({ workflow_runs: [success] });
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
    for (const workflow_runs of [
      [],
      [{ ...success, head_sha: "0".repeat(40) }],
      [{ ...success, head_branch: "other" }],
      [{ ...success, event: "workflow_dispatch" }],
      [{ ...success, conclusion: "failure" }],
    ]) {
      const denied = run({ workflow_runs });
      assert.equal(denied.status, 1, denied.stdout + denied.stderr);
      assert.match(denied.stdout, /no successful test deployment/);
    }
    for (const ref of ["refs/heads/main", "refs/tags/v1", "refs/tags/v2026.99.99"]) {
      assert.match(run({ workflow_runs: [success] }, ref).stdout, /expected a date version tag/);
    }
    assert.equal(run({}).status, 1);
    assert.equal(run({ workflow_runs: [success] }, undefined, "22").status, 1);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
