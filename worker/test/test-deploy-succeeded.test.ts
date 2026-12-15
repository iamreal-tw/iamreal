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
// Runs created from the commit's time to 7 days after it.
const since = Number(execFileSync("git", ["show", "-s", "--format=%ct", "HEAD"], { cwd: repo, encoding: "utf8" }).trim());
const iso = (seconds: number) => new Date(seconds * 1000).toISOString().replace(/\.000Z$/, "Z");
const range = `${iso(since)}..${iso(since + 7 * 86400)}`;
const run = { id: 7, head_sha: later, head_branch: "main", conclusion: "success" };
const pair = { name: `Pair ${sha} web-version studio-version`, conclusion: "success" };

test("a production tag requires a successful Pair job of both test sites for its exact commit", () => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-tested-deploy-"));
  try {
    // The fake API: two pages of runs, the jobs of run 7, and no jobs for any other run.
    writeFileSync(join(dir, "curl"), `#!/bin/bash
set -eu
# Read the header from stdin as curl does: otherwise printf in the script's pipe can die of SIGPIPE.
cat > /dev/null
base="https://api.example.test/repos/example/repo/actions"
runs="$base/workflows/deploy-verified-test.yml/runs?branch=main&status=success&created=$RANGE&per_page=100&page="
case "\${@: -1}" in
  "\${runs}1") printf '%s' "$RUNS";;
  "\${runs}2") printf '%s' "$RUNS2";;
  "$base/runs/7/jobs?per_page=100") printf '%s' "$JOBS";;
  "$base"/runs/*/jobs?per_page=100) printf '{"jobs":[]}';;
  *) exit 99;;
esac
exit "\${CURL_STATUS:-0}"
`, { mode: 0o755 });
    const check = (runs: unknown, jobs: unknown, ref = "refs/tags/v2026.12.12.1", curlStatus = "0", runs2: unknown = { workflow_runs: [] }) =>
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
          RANGE: range,
          RUNS: JSON.stringify(runs),
          RUNS2: JSON.stringify(runs2),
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
    // A full first page: the second page is read too.
    const others = Array.from({ length: 100 }, (_, i) => ({ ...run, id: 1000 + i }));
    const paged = check({ workflow_runs: others }, { jobs: [pair] }, undefined, "0", { workflow_runs: [run] });
    assert.equal(paged.status, 0, paged.stdout + paged.stderr);
    assert.equal(check({ workflow_runs: others.slice(1) }, { jobs: [pair] }, undefined, "0", { workflow_runs: [run] }).status, 1);
    assert.match(check({}, { jobs: [pair] }).stdout, /unexpected reply/);
    assert.equal(check({ workflow_runs: [{ ...run, id: "7; rm" }] }, { jobs: [pair] }).status, 1);
    assert.equal(check({ workflow_runs: [run] }, { jobs: [pair] }, undefined, "22").status, 1);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
