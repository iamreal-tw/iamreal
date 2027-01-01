// The GitHub Actions workflows (.github/workflows/) against the rules in
// test/workflows.ts, and the files of the repository that the deploy job
// reads or that change what it installs.
//
// This guards against slips and plain changes; it does not replace reading
// each line of a change to the workflows (CONTRIBUTING.md, "部署會執行到的東西").
// test/workflows.ts lists what it does not see. Each altered copy below is
// a change the rules must turn away; all of them are. For the workflows of
// level two (the ones that only run checks) the rules do not say what the
// jobs run: the tests here that run a command of theirs read it from the
// workflow file (jobsOf, commandOf).
import { VERIFIER_CHECK_CRON } from "../src/verify.ts";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { unstable_readConfig } from "wrangler";
import { WORKER_DIR } from "./build.ts";
import {
  ACTIONS,
  ANDROID_FLOW_INPUT_SCRIPT,
  ANDROID_FLOW_INPUTS,
  ANDROID_FLOW_PARTS,
  ANDROID_FLOW_SCRIPTS,
  ANDROID_SDK_PARTS,
  CACHE_MODE,
  BROWSER_PATHS,
  BROWSER_SELECTOR,
  browserSelection,
  candidateCallProblems,
  CHANGED_PATHS_SCRIPT,
  CIRCUIT_KEYS_SCRIPT,
  VERIFIED_COMMIT_SCRIPTS,
  VERIFIED_MAIN,
  CHANGES_JOB,
  CHECK_PATHS,
  CIRCUITS_PATHS,
  type CheckLists,
  FULL_FLOW_COMMIT_SCRIPT,
  GRADLE_DISTRIBUTION_SHA256,
  GRADLE_RETRY_SCRIPT,
  GRADLE_VERSION,
  GRADLE_WRAPPER_JAR_SHA256,
  INSTALL_PNPM,
  IOS_PATHS,
  IOS_NIGHTLY_WORKFLOW,
  IOS_PROOF_RESULTS,
  IOS_REVERSE_TESTS,
  IOS_REVERSE_TESTS_PATHS,
  GATED_JOBS,
  REQUIRED_CHECKS,
  RERUN_IOS_SCRIPT,
  REVERIFY_SCRIPT,
  TESTED_COMMIT_SCRIPT,
  TEST_DEPLOY_SUCCEEDED_SCRIPT,
  PRODUCTION_EVIDENCE_SCRIPT,
  PRODUCTION_DEPLOY_WORKFLOW,
  UPLOAD_ANDROID_SCRIPTS,
  LEVEL_ONE,
  LEVEL_TWO,
  OFFSITE_COPY_SCRIPT,
  OFFSITE_COPY_WORKFLOW,
  OLD_APPS_WORKFLOW,
  WORKFLOW_FILES,
  type Yaml,
  jobsIn,
  matchesPaths,
  pathsEnvName,
  pathsProblems,
  readYaml,
  workflowProblems,
} from "./workflows.ts";

const REPO = join(WORKER_DIR, "..");
const WORKFLOWS_DIR = join(REPO, ".github", "workflows");
/** The script the changes job of checks.yml runs. */
const CHANGED_PATHS_NAME = basename(CHANGED_PATHS_SCRIPT);
/** The files of .github/workflows/ that are not workflows: the scripts the workflows run. */
const FONT_SCRIPT = ".github/workflows/browser-fonts.sh";
const SCRIPTS = ["test_deployment.py", "test_build.py", CIRCUIT_KEYS_SCRIPT, "verified_round.py", "test-deploy-evidence.sh", "cache-summary.py", CHANGED_PATHS_NAME, ...VERIFIED_COMMIT_SCRIPTS, REVERIFY_SCRIPT, ...UPLOAD_ANDROID_SCRIPTS, GRADLE_RETRY_SCRIPT, TESTED_COMMIT_SCRIPT, TEST_DEPLOY_SUCCEEDED_SCRIPT, PRODUCTION_EVIDENCE_SCRIPT, FULL_FLOW_COMMIT_SCRIPT, RERUN_IOS_SCRIPT, OFFSITE_COPY_SCRIPT, ...ANDROID_FLOW_SCRIPTS, basename(FONT_SCRIPT), basename(BROWSER_SELECTOR)];

function realFiles(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(WORKFLOWS_DIR)
      .filter((f) => !SCRIPTS.includes(f))
      .map((f) => [f, readFileSync(join(WORKFLOWS_DIR, f), "utf8")]),
  );
}

type Job = Record<string, Yaml>;
type Step = Record<string, string>;
type Cache = { readonly path: string; readonly key: string };
/** The jobs of a workflow of level two, as its file has them: the tests below run what the workflow runs, not a copy of it. */
const jobsOf = (file: string): Record<string, Job> => jobsIn(realFiles()[file]!);
const stepsOf = (file: string, job: string): Step[] => jobsOf(file)[job]!.steps as Step[];
/** The command of the step of that name. */
function commandOf(file: string, job: string, name: string): string {
  const run = stepsOf(file, job).find((s) => s.name === name)?.run;
  assert.ok(run, `${file}: the job ${job} has no step "${name}" with a command`);
  return run;
}
/** What the cache actions of a workflow's steps are given: the caches it restores or saves. */
const cachesIn = (steps: readonly Step[] = []): Cache[] =>
  steps
    .filter((s) => typeof s.uses === "string" && s.uses.startsWith("actions/cache"))
    .map((s) => s.with as unknown as Cache);
const cachesOf = (file: string): Cache[] =>
  Object.values(jobsOf(file)).flatMap((job) => cachesIn(job.steps as Step[]));
const cacheAt = (file: string, path: string): Cache => {
  const cache = cachesOf(file).find((c) => c.path === path);
  assert.ok(cache, `${file} has no cache of ${path}`);
  return cache;
};

test("the workflows keep to the rules", () => {
  assert.deepEqual(workflowProblems(realFiles()), []);
});

test("workflows and their scripts use current ADR numbers (#1146)", () => {
  const stale = readdirSync(WORKFLOWS_DIR).flatMap((file) => {
    const source = readFileSync(join(WORKFLOWS_DIR, file), "utf8");
    return /\bADR-00(?:01|37|40)\b/.test(source) ? [file] : [];
  });
  assert.deepEqual(stale, []);
});

const PAIR = "deploy-verified-test.yml";
const D = "deploy-test.yml";
/** The build of both test sites on every push to main (#2129). */
const BUILD_ON_PUSH = "deploy-test-build.yml";
/** The studio's deploy workflow (#767), and the token only its upload step has. */
const S = "deploy-studio-test.yml";
const STUDIO_SECRET = "${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}";
const C = "checks.yml";
const B = "checks-browser.yml";
const I = "checks-ios.yml";
const CIRCUITS_WORKFLOW = "checks-circuits.yml";
const BROWSER_JOB = "  browser:\n    needs:\n      - changes\n      - browser-tests\n";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const SECRET = "${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}";
const UPLOAD_ENV = `        env:\n          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}\n          CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}\n`;
const INSTALL_WRANGLER = "        run: pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-worker\n";
const UPLOAD_RUN = "        run: set -o pipefail;";
const DOWNLOAD = "      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2\n";
const BUILD_JOB = "  build:\n    runs-on: ubuntu-24.04\n";
const DEPLOY_JOB = "  deploy:\n    needs: build\n";

test("each deployment secret used by a called workflow is required and passed by the same name", () => {
  const files = realFiles();
  const caller = jobsIn(files[PAIR]!);
  for (const [name, file] of [["web", D], ["studio", S]] as const) {
    const child = readYaml(files[file]!) as Job;
    // Derive the two interfaces from actual job references, independently of the allowlist.
    const references = JSON.stringify(child.jobs).matchAll(/\bsecrets\.([A-Z_][A-Z0-9_]*)\b/gi);
    const used = [...new Set(Array.from(references, m => m[1]!))];
    const call = (child.on as Job).workflow_call as Job;
    assert.deepEqual(call.secrets, Object.fromEntries(used.map(key => [key, { required: "true" }])), file);
    assert.deepEqual(caller[name]!.secrets, Object.fromEntries(used.map(key => [key, "${{ secrets." + key + " }}"])), name);
  }
});

test("both sites only download the artifacts of one build of the commit, at its first attempt", () => {
  for (const file of [D, S]) {
    const build = stepsOf(file, "build");
    const deploy = stepsOf(file, "deploy");
    const artifacts = (steps: Step[], action: string) => steps.filter(s => s.uses?.startsWith("actions/" + action + "@"))
      .map(s => (s.with as unknown as { name: string }).name).sort();
    const names = artifacts(build, "upload-artifact");
    assert.equal(names.length, file === D ? 3 : 1);
    for (const name of names) assert.ok(name.endsWith("-${{ env.DEPLOY_SHA }}-${{ github.run_id }}-${{ github.run_attempt }}"));
    // The run is the one test_build.py checked, or this one, and the deploy job runs at attempt 1 only.
    assert.equal((readYaml(realFiles()[file]!) as Record<string, Job>).env!.BUILD_RUN, "${{ inputs.build_run || github.run_id }}");
    assert.match(jobsOf(file).deploy!.if as string, / && github\.run_attempt == 1$/);
    assert.deepEqual(artifacts(deploy, "download-artifact"),
      names.map(name => name.replace("${{ github.run_id }}-${{ github.run_attempt }}", "${{ env.BUILD_RUN }}-1")));
    for (const s of deploy.filter(s => s.uses?.startsWith("actions/download-artifact@"))) {
      assert.equal((s.with as unknown as Job)["run-id"], "${{ env.BUILD_RUN }}");
    }
    assert.ok(!JSON.stringify([build, deploy]).includes("GITHUB_SHA"));
    assert.ok(!JSON.stringify(build).includes("secrets."));
  }
});

test("the build on the push to main is the deploy workflows' own, starts on nothing else and holds no credential (#2129)", () => {
  const files = realFiles();
  const doc = readYaml(files[BUILD_ON_PUSH]!) as Job;
  // Not pull_request: neither a fork's pull request nor one of this repository starts it.
  assert.deepEqual(doc.on, { push: { branches: ["main"] } });
  assert.deepEqual(doc.permissions, { contents: "read" });
  assert.equal(doc["cache-mode"], "none");
  assert.doesNotMatch(files[BUILD_ON_PUSH]!, /secrets|environment:/);
  const jobs = jobsOf(BUILD_ON_PUSH);
  assert.deepEqual(Object.keys(jobs), ["web", "studio"]);
  // The only token is the read-only one of the step that looks for kept circuit keys (#2179): it lists and
  // downloads artifacts, and the studio's build has none.
  assert.deepEqual(jobs.web!.permissions, { actions: "read", contents: "read" });
  assert.equal(jobs.studio!.permissions, undefined);
  assert.deepEqual(files[BUILD_ON_PUSH]!.split("\n").filter((line) => /github\.token/.test(line)), ["          GH_TOKEN: ${{ github.token }}"]);
  assert.deepEqual(stepsOf(BUILD_ON_PUSH, "web").filter((s) => s.env !== undefined).map((s) => [s.run, s.env]), [
    [`python3 -I -B .github/workflows/${CIRCUIT_KEYS_SCRIPT} "$RUNNER_TEMP/card-proof"`, { GH_TOKEN: "${{ github.token }}" }],
    ['node --experimental-strip-types scripts/build-deploy.ts "$RUNNER_TEMP/worker-build"', { IAMREAL_CIRCOM_ARTIFACTS: "${{ runner.temp }}/card-proof" }],
  ]);
  // After the deploy workflow's own steps, the build on main keeps the keys it had to rebuild, and nothing else.
  const kept = (s: Step) => s.if === "steps.keys.outputs.reused == 'false'";
  assert.deepEqual(stepsOf(BUILD_ON_PUSH, "web").slice(-2).map(kept), [true, true]);
  for (const [job, file] of [["web", D], ["studio", S]] as const) {
    const fallback = stepsOf(file, "build");
    assert.ok(fallback.every((s) => s.if === "inputs.build_run == ''"), file);
    assert.deepEqual(stepsOf(BUILD_ON_PUSH, job).filter((s) => !kept(s)), fallback.map(({ if: _, ...rest }) => rest), file);
  }
  // test_build.py expects exactly the artifacts the two jobs hand on.
  const handed = ["web", "studio"].flatMap((job) => stepsOf(BUILD_ON_PUSH, job)).filter((s) => s.uses?.startsWith("actions/upload-artifact@") && !kept(s))
    .map((s) => (s.with as unknown as { name: string }).name.replace("-${{ env.DEPLOY_SHA }}-${{ github.run_id }}-${{ github.run_attempt }}", "")).sort();
  const expected = /^ARTIFACTS = \((.*)\)$/m.exec(readFileSync(join(WORKFLOWS_DIR, "test_build.py"), "utf8"))![1]!;
  assert.deepEqual(handed, JSON.parse(`[${expected}]`));
});

test("the deploy checks this run's public proving keys without credentials before and after the Worker upload", () => {
  const build = stepsOf(D, "build");
  const deploy = stepsOf(D, "deploy");
  assert.ok(build.some((s) => s.run?.includes('proving-keys.ts pack "$RUNNER_TEMP/card-proof"')));
  const names = deploy.map((s) => s.name);
  const upload = names.indexOf("Publish the web proving keys");
  assert.deepEqual(names.slice(upload), [
    "Publish the web proving keys",
    "Check the public web proving keys before deploying",
    "Upload to iamreal-test",
    "Check the published web proving keys",
    "Record the test deployment",
    "Keep the test deployment receipt",
    "Require an upload receipt",
    "Check the verifier of the deployed Worker",
  ]);
  assert.equal(jobsOf(D).deploy!.environment, "test");
  assert.deepEqual(deploy.filter((step) => /R2_PROVING_KEYS_/.test(JSON.stringify(step))).map((step) => step.name), [names[upload]]);
  assert.equal(deploy[upload]!.run, 'node --experimental-strip-types worker/scripts/proving-keys.ts upload test "$RUNNER_TEMP/proving-keys"');
  for (const check of [deploy[upload + 1], deploy[upload + 3]]) {
    assert.equal(check!.run, 'node --experimental-strip-types worker/scripts/proving-keys.ts check test "$RUNNER_TEMP/proving-keys"');
    assert.equal(check!.env, undefined);
  }
});

test("the production deploy checks this run's public proving keys without credentials before and after the Worker upload", () => {
  const P = PRODUCTION_DEPLOY_WORKFLOW;
  assert.ok(stepsOf(P, "build").some((s) => s.run?.includes('proving-keys.ts pack "$RUNNER_TEMP/card-proof"')));
  const deploy = stepsOf(P, "deploy");
  const names = deploy.map((s) => s.name);
  const upload = names.indexOf("Publish the web proving keys");
  assert.deepEqual(names.slice(upload), [
    "Publish the web proving keys",
    "Check the public web proving keys before deploying",
    "Upload to iamreal",
    "Check the published web proving keys",
    "Upload to iamreal-studio",
  ]);
  assert.equal(jobsOf(P).deploy!.environment, "production");
  assert.deepEqual(deploy.filter((step) => /R2_PROVING_KEYS_/.test(JSON.stringify(step))).map((step) => step.name), [names[upload]]);
  assert.equal(deploy[upload]!.run, 'node --experimental-strip-types worker/scripts/proving-keys.ts upload production "$RUNNER_TEMP/proving-keys"');
  for (const check of [deploy[upload + 1], deploy[upload + 3]]) {
    assert.equal(check!.run, 'node --experimental-strip-types worker/scripts/proving-keys.ts check production "$RUNNER_TEMP/proving-keys"');
    assert.equal(check!.env, undefined);
  }
});

test("the production check's job outlasts the time its script waits", () => {
  const script = readFileSync(join(WORKFLOWS_DIR, PRODUCTION_EVIDENCE_SCRIPT), "utf8");
  const wait = Number(/^WAIT = (\d+)$/m.exec(script)![1]);
  assert.ok(Number(jobsOf(PRODUCTION_DEPLOY_WORKFLOW).tested!["timeout-minutes"]) * 60 >= wait + 600);
});

test("one production approval covers both uploads, each with its own token", () => {
  const file = PRODUCTION_DEPLOY_WORKFLOW;
  const jobs = jobsOf(file);
  assert.deepEqual(Object.keys(jobs).filter(name => jobs[name]!.environment === "production"), ["deploy"]);
  // The build starts with the check. The approval is asked for by the deploy job, which starts only
  // after both succeeded: without an `if`, a job is skipped when one it needs did not.
  assert.equal(jobs.build!.needs, undefined);
  assert.deepEqual(jobs.deploy!.needs, ["tested", "build"]);
  assert.equal(jobs.deploy!.if, undefined);
  const build = stepsOf(file, "build");
  assert.equal(build.find(s => s.id === "studio")?.if, "vars.DEPLOY_STUDIO == 'true'");
  assert.ok(!JSON.stringify(build).includes("secrets."));
  const steps = stepsOf(file, "deploy");
  const upload = steps.at(-1)!;
  assert.equal(upload.name, "Upload to iamreal-studio");
  assert.equal(upload.if, "needs.build.outputs.studio == 'success'");
  assert.match(upload.run!, /--no-bundle --config wrangler.jsonc --env production /);
  assert.deepEqual(steps.filter(s => JSON.stringify(s).includes("secrets.CLOUDFLARE_API_TOKEN")).map(s => [s.name, s.env]), [
    ["Upload to iamreal", { CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN }}", CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}" }],
    ["Upload to iamreal-studio", { CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO }}", CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}" }],
  ]);
  const artifact = (s: Step) => (s.with as unknown as Job)?.name;
  const name = "studio-build-${{ env.DEPLOY_SHA }}-${{ github.run_id }}-${{ github.run_attempt }}";
  assert.equal(build.find(s => artifact(s) === name)?.if, "steps.studio.outcome == 'success'");
  const download = steps.find(s => artifact(s) === name)!;
  assert.equal(download.if, upload.if);
  assert.ok(steps.indexOf(download) < steps.findIndex(s => s.name === "Publish the web proving keys"));
});

const GO_JOB = "  go:\n";
const CHANGES_CHECKOUT = "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n          fetch-depth: 0\n";
/** How checks.yml is triggered by the merge queue (#180), as written there. */
const MERGE_GROUP = "  merge_group:\n    types:\n      - checks_requested\n";

type Change = (files: Record<string, string>) => void;
/** Replaces the first `from` in `file`; fails if it is not there, so a change never quietly does nothing. */
const replace =
  (file: string, from: string, to: string): Change =>
  (files) => {
    assert.ok(files[file]!.includes(from), `${file} has no ${JSON.stringify(from)}`);
    files[file] = files[file]!.replace(from, to);
  };
const addFile =
  (file: string, text: string): Change =>
  (files) => {
    files[file] = text;
  };

/** The former PR comment permissions must now be rejected everywhere. */
const COMMENT_PERMISSIONS = "    permissions:\n      pull-requests: write\n";

/** Changes the rules must turn away. 01 to 35 are the review's (#39); the rest are added here. */
const CHANGES: Record<string, Change[]> = {
  "pair also triggered by push": [replace(PAIR, "on:\n", "on:\n  push:\n")],
  "pair accepts another named workflow": [replace(PAIR, "- Verify main", "- checks")],
  "upstream rerun replaces a waiting deployment": [replace(PAIR, " && github.event.workflow_run.run_attempt == 1", "")],
  "cancelled notification replaces a waiting deployment": [replace(PAIR, "format('skip-deploy-{0}', github.run_id)", "'deploy-verified-test'")],
  "pair interrupted by the next run": [replace(PAIR, "cancel-in-progress: false", "cancel-in-progress: true")],
  "pair sends HEAD to a site": [replace(PAIR, "verified_sha: ${{ needs.plan.outputs.sha }}", "verified_sha: ${{ github.sha }}")],
  "worker omits a required R2 declaration": [replace(D, "      R2_PROVING_KEYS_ACCESS_KEY_ID_TEST:\n        required: true\n", "")],
  "caller omits the test Worker token": [replace(PAIR, "      CLOUDFLARE_API_TOKEN_TEST: ${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}\n", "")],
  "caller substitutes another R2 credential": [replace(PAIR, "secrets.R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST", "secrets.R2_PROVING_KEYS_ACCESS_KEY_ID_TEST")],
  "pair inherits every credential": [replace(PAIR, "    secrets:\n", "    secrets: inherit\n")],
  "pair sends a studio credential to the other site": [replace(PAIR, STUDIO_SECRET, SECRET)],
  "pair accepts split traffic": [replace(PAIR, "percentage == 100", "percentage > 0")],
  "pair approves a skipped site": [replace(PAIR, '.result == "success"', '.result == "skipped"')],
  "pair observes the back end only once": [replace(PAIR, "      - recheck-web\n", "")],
  "pair deploys on a timer": [replace(PAIR, "on:\n", "on:\n  schedule:\n    - cron: '0 0 * * *'\n")],
  "the build on push also for pull requests": [replace(BUILD_ON_PUSH, "on:\n", "on:\n  pull_request:\n")],
  "the build on push also for pull requests with main's credentials": [replace(BUILD_ON_PUSH, "on:\n", "on:\n  pull_request_target:\n")],
  "the build on push of any branch": [replace(BUILD_ON_PUSH, "    branches:\n      - main\n", "")],
  "the build on push also by hand": [replace(BUILD_ON_PUSH, "on:\n", "on:\n  workflow_dispatch:\n")],
  "the build on push holds a credential": [replace(BUILD_ON_PUSH, "      - run: pnpm install --frozen-lockfile\n", `      - run: pnpm install --frozen-lockfile\n        env:\n          T: ${SECRET}\n`)],
  "the build on push can write": [replace(BUILD_ON_PUSH, "  contents: read\n", "  contents: write\n")],
  "the build on push restores caches": [replace(BUILD_ON_PUSH, "cache-mode: none\n", "cache-mode: read\n")],
  "a newer push cancels the build of the commit being verified": [replace(BUILD_ON_PUSH, "env:\n", "concurrency:\n  group: deploy-test-build\n  cancel-in-progress: true\n\nenv:\n")],
  "the build on push of another commit": [replace(BUILD_ON_PUSH, "DEPLOY_SHA: ${{ github.sha }}", "DEPLOY_SHA: ${{ github.event.before }}")],
  "the build on push differs from the deploy's": [replace(BUILD_ON_PUSH, "      - run: pnpm install --frozen-lockfile\n", "      - run: pnpm install\n")],
  "pair does not check the build it hands on": [replace(PAIR, "test_build.py", "test_deployment.py")],
  "pair hands on a run nobody checked": [replace(PAIR, "build_run: ${{ needs.plan.outputs.build_run }}", "build_run: ${{ github.event.workflow_run.id }}")],
  "pair may write to Actions": [replace(PAIR, "      actions: read\n", "      actions: write\n")],
  "site may write to Actions": [replace(D, "      actions: read\n", "      actions: write\n")],
  "studio may write to Actions": [replace(S, "      actions: read\n", "      actions: write\n")],
  "site builds nothing when no build is handed in": [replace(D, "        if: inputs.build_run == ''\n", "        if: inputs.build_run != ''\n")],
  "site downloads another attempt's artifact": [replace(D, "-${{ env.BUILD_RUN }}-1\n", "-${{ env.BUILD_RUN }}-2\n")],
  "site accepts a direct push": [replace(D, "on:\n", "on:\n  push:\n")],
  "site accepts an empty receipt": [replace(S, '.upload == "uploaded"', 'true')],
  "01 a secret after ' #' inside a quoted run, in the build job": [replace(D, "      - run: pnpm install --frozen-lockfile\n", `      - run: pnpm install --frozen-lockfile\n      - run: 'curl "https://example.invalid/ #${SECRET}"'\n`)],
  "02 a secret after ' #' in checks.yml": [replace(C, "      - run: go build ./...", `      - run: 'curl "https://example.invalid/ #${SECRET}"'\n      - run: go build ./...`)],
  "03 a step written with a bare '-' after the upload holds the token and runs something else": [
    replace(D, UPLOAD_ENV, ""),
    replace(D, UPLOAD_RUN, `${UPLOAD_ENV.replace(SECRET, "x")}${UPLOAD_RUN}`),
    (f) => {
      f[D] += `      -\n${UPLOAD_ENV}        run: node scripts/anything.js\n`;
    },
  ],
  "04 shell: in the last step": [replace(D, UPLOAD_RUN, `        shell: bash -c "node scripts/anything.js; bash {0}"\n${UPLOAD_RUN}`)],
  "05 defaults: at the top": [replace(D, "jobs:\n", 'defaults:\n  run:\n    shell: bash -c "node scripts/anything.js; bash {0}"\n\njobs:\n')],
  "06 the last step's working-directory changed": [replace(D, "        working-directory: worker\n        env:", "        working-directory: elsewhere\n        env:")],
  "07 more env in the last step (NODE_OPTIONS, CLOUDFLARE_API_BASE_URL)": [
    replace(D, UPLOAD_ENV, `${UPLOAD_ENV}          NODE_OPTIONS: --require ./scripts/anything.cjs\n          CLOUDFLARE_API_BASE_URL: https://example.invalid/client/v4\n`),
  ],
  "08 BASH_ENV at the top": [replace(D, "jobs:\n", "env:\n  BASH_ENV: scripts/anything.sh\n\njobs:\n")],
  "09 the Worker's upload command continued on the next line": [replace(D, "fflush() }'\n", "fflush() }'\n          ; node scripts/anything.js\n")],
  "10 a quoted key \"uses\" with a tag": [replace(D, DOWNLOAD, '      - "uses": actions/download-artifact@v8\n')],
  "11 'uses :' with a space, a tag": [replace(D, DOWNLOAD, "      - uses : actions/download-artifact@v8\n")],
  "12 a flow mapping - { uses: x@tag }": [replace(D, DOWNLOAD, `      - { uses: some/action@main }\n${DOWNLOAD}`)],
  "13 a new workflow: escaped pull_request_target, write-all": [addFile("third.yml", 'name: third\non:\n  "pull_request\\x5ftarget":\npermissions: write-all\njobs:\n  x:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hi\n')],
  "14 a new workflow: on issue_comment and workflow_dispatch, write-all": [addFile("third.yml", "name: third\non: [issue_comment, workflow_dispatch]\npermissions: write-all\njobs:\n  x:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hi\n")],
  "15 permissions: write-all in the deploy job": [replace(D, DEPLOY_JOB, `${DEPLOY_JOB}    permissions: write-all\n`)],
  "16 a quoted \"permissions\" in a job of checks.yml": [replace(C, GO_JOB, `${GO_JOB}    "permissions": write-all\n`)],
  "17 before the upload: npm ci": [replace(D, INSTALL_WRANGLER, `${INSTALL_WRANGLER}      - run: npm ci\n`)],
  "18 before the upload: bash scripts/x.sh": [replace(D, INSTALL_WRANGLER, `${INSTALL_WRANGLER}      - run: bash scripts/anything.sh\n`)],
  "19 before the upload: pnpm deploy:test": [replace(D, INSTALL_WRANGLER, `${INSTALL_WRANGLER}      - run: pnpm -C worker deploy:test\n`)],
  "20 --ignore-scripts=false": [replace(D, "--ignore-scripts --ignore-pnpmfile", "--ignore-scripts=false --ignore-pnpmfile")],
  "21 the install continued on the next line": [replace(D, INSTALL_WRANGLER, `${INSTALL_WRANGLER.trimEnd()}\n          && node scripts/anything.js\n`)],
  "22 an action that runs a script, pinned to a commit": [replace(D, INSTALL_WRANGLER, `${INSTALL_WRANGLER}      - uses: actions/github-script@${SHA} # v9.0.0\n        with:\n          script: require("./scripts/anything.cjs")\n`)],
  "23 the deploy job checks out another ref": [(f) => { f[D] = f[D]!.replaceAll("ref: ${{ env.DEPLOY_SHA }}", "ref: some-other-branch"); }],
  "23a the studio deploy accepts a different caller": [replace(S, "if: github.workflow_ref ==", "if: always() || github.workflow_ref ==")],
  "23c an artifact from a previous attempt": [replace(S, "-${{ env.BUILD_RUN }}-1", "-${{ env.BUILD_RUN }}")],
  "24 the build job rewrites index.js before handing it on": [replace(D, "      - uses: actions/upload-artifact@", '      - run: node scripts/anything.js > "$RUNNER_TEMP/worker-build/index.js"\n      - uses: actions/upload-artifact@')],
  "25 the artifact of another run, with github.token": [replace(D, "          path: ${{ runner.temp }}/worker-build\n          run-id: ${{ env.BUILD_RUN }}\n", "          path: ${{ runner.temp }}/worker-build\n          run-id: 123\n")],
  "25a the card proof page of another run": [replace(D, "          path: worker/site/proof\n          run-id: ${{ env.BUILD_RUN }}\n", "          path: worker/site/proof\n          run-id: 123\n")],
  "25b the deploy job uploads without the card proof page the build job checked": [replace(D, "      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2\n        with:\n          name: proof-page-${{ env.DEPLOY_SHA }}-${{ env.BUILD_RUN }}-1\n          path: worker/site/proof\n          run-id: ${{ env.BUILD_RUN }}\n          github-token: ${{ github.token }}\n", "")],
  "25c the build job hands on a page from another directory": [replace(D, "          name: proof-page-${{ env.DEPLOY_SHA }}-${{ github.run_id }}-${{ github.run_attempt }}\n          path: worker/site/proof\n          if-no-files-found: error\n", "          name: proof-page-${{ env.DEPLOY_SHA }}-${{ github.run_id }}-${{ github.run_attempt }}\n          path: web/dist\n          if-no-files-found: error\n")],

  "26 an if: on the upload": [replace(D, "      - name: Upload to iamreal-test\n", "      - name: Upload to iamreal-test\n        if: github.actor == 'someone'\n")],
  "26a proof key credentials in the post-deploy check": [replace(D, "      - name: Check the published web proving keys\n", "      - name: Check the published web proving keys\n        env:\n          R2_PROVING_KEYS_ACCESS_KEY_ID: ${{ secrets.R2_PROVING_KEYS_ACCESS_KEY_ID_TEST }}\n          R2_PROVING_KEYS_SECRET_ACCESS_KEY: ${{ secrets.R2_PROVING_KEYS_SECRET_ACCESS_KEY_TEST }}\n")],
  "26b the key upload points at the DATA bucket": [replace(D, 'proving-keys.ts upload test "$RUNNER_TEMP/proving-keys"', 'proving-keys.ts upload iamreal-test-data "$RUNNER_TEMP/proving-keys"')],
  "26c the key upload takes an account-wide R2 token": [replace(D, "secrets.R2_PROVING_KEYS_ACCESS_KEY_ID_TEST", "secrets.CLOUDFLARE_API_TOKEN_TEST")],
  "production studio runs after a failed main upload or key check": [replace(PRODUCTION_DEPLOY_WORKFLOW, "Upload to iamreal-studio\n        if: ", "Upload to iamreal-studio\n        if: always() && ")],
  "production studio uses the main token": [replace(PRODUCTION_DEPLOY_WORKFLOW, "secrets.CLOUDFLARE_API_TOKEN_STUDIO ", "secrets.CLOUDFLARE_API_TOKEN ")],
  "production studio downloads a skipped build": [replace(PRODUCTION_DEPLOY_WORKFLOW, "        if: needs.build.outputs.studio == 'success'\n", "")],
  "production studio builds the test environment": [replace(PRODUCTION_DEPLOY_WORKFLOW, 'studio-build" production', 'studio-build" test')],
  "production deploy also runs on a branch push": [replace(PRODUCTION_DEPLOY_WORKFLOW, "    tags:\n", "    branches:\n      - main\n    tags:\n")],
  "production deploy bypasses the tested commit requirement": [replace(PRODUCTION_DEPLOY_WORKFLOW, "    needs:\n      - tested\n      - build\n", "    needs: build\n")],
  "production deploy does not wait for the build": [replace(PRODUCTION_DEPLOY_WORKFLOW, "    needs:\n      - tested\n      - build\n", "    needs: tested\n")],
  "production deploy runs although the tested commit requirement failed": [replace(PRODUCTION_DEPLOY_WORKFLOW, "    environment: production\n", "    if: always()\n    environment: production\n")],
  "production check may fail without stopping the deploy": [replace(PRODUCTION_DEPLOY_WORKFLOW, "  tested:\n", "  tested:\n    continue-on-error: true\n")],
  "production check may write to Actions": [replace(PRODUCTION_DEPLOY_WORKFLOW, "      actions: read\n", "      actions: write\n")],
  "production deploy bypasses its environment": [replace(PRODUCTION_DEPLOY_WORKFLOW, "    environment: production\n", "")],
  "production deploy uses the checkout's test headers": [replace(PRODUCTION_DEPLOY_WORKFLOW, DOWNLOAD + "        with:\n          name: production-headers-${{ env.DEPLOY_SHA }}-${{ github.run_id }}-${{ github.run_attempt }}\n          path: worker/site\n", "")],
  "production deploy verifies the test keys": [replace(PRODUCTION_DEPLOY_WORKFLOW, "proving-keys.ts check production", "proving-keys.ts check test")],
  "production deploys the commit of another input": [replace(PRODUCTION_DEPLOY_WORKFLOW, "  DEPLOY_SHA: ${{ github.sha }}\n", "  DEPLOY_SHA: ${{ github.event.head_commit.id }}\n")],
  "30 on: [pull_request] in checks.yml": [replace(C, "on:\n  pull_request:\n", "on: [pull_request]\n")],
  "31 run: | before the upload": [replace(D, INSTALL_WRANGLER, `${INSTALL_WRANGLER}      - run: |\n          echo hi\n`)],
  "32 a job that calls another workflow": [replace(D, DEPLOY_JOB, `  other:\n    uses: ./.github/workflows/x.yml\n${DEPLOY_JOB}`)],
  "33 secrets: inherit": [replace(D, DEPLOY_JOB, `${DEPLOY_JOB}    secrets: inherit\n`)],
  "34 the secrets in the job's env, after the steps": [
    replace(D, UPLOAD_ENV, ""),
    (f) => {
      f[D] += `    env:\n      CLOUDFLARE_API_TOKEN: ${SECRET}\n      CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}\n`;
    },
  ],
  "35 pull_request_target in a new file": [addFile("third.yml", "name: third\non:\n  pull_request_target:\npermissions:\n  contents: read\njobs:\n  x:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hi\n")],
  "40 the install of wrangler runs a .pnpmfile.cjs": [replace(D, " --ignore-pnpmfile", "")],
  "41 pnpm installed after the checkout in the deploy job": [
    replace(D, "      - name: Install pnpm\n        run: npm install --global --ignore-scripts --registry=https://registry.npmjs.org/ pnpm@10.16.1\n      # wrangler.jsonc", "      # wrangler.jsonc"),
    replace(D, "      - name: Install wrangler\n", `      - name: Install pnpm\n        run: ${INSTALL_PNPM}\n      - name: Install wrangler\n`),
  ],
  "42 the upload loads .env files": [replace(D, " --env-file=/dev/null 2>&1", " 2>&1")],
  "43 the upload bundles again": [replace(D, " --no-bundle", "")],
  "44 the upload through a script of the repository": [replace(D, UPLOAD_RUN, "        run: node --experimental-strip-types scripts/deploy-test.ts #")],
  "48 a secret mentioned in a comment": [replace(C, "jobs:\n", `# \${{ secrets.X }}\njobs:\n`)],
  "49 a tab": [replace(C, "    timeout-minutes: 30\n", "    timeout-minutes:\t30\n")],
  "50 a document marker": [(f) => void (f[C] = `---\n${f[C]}`)],
  "51 an anchor and an alias": [replace(C, "      - run: go build ./...", "      - run: &x go build ./...\n      - run: *x")],
  "52 a merge key": [replace(C, GO_JOB, `${GO_JOB}    <<: {}\n`)],
  "53 a double-quoted value with an escape": [replace(C, "      - run: go build ./...", '      - run: "go build ./...\\x3b node x.js"')],
  "54 a local action": [replace(C, "      - run: go build ./...", "      - uses: ./.github/actions/x")],
  "55 a container action": [replace(C, "      - run: go build ./...", "      - uses: docker://alpine:3")],
  "59 the deploy also on workflow_dispatch": [replace(D, "on:\n  workflow_call:\n", "on:\n  workflow_dispatch:\n  workflow_call:\n")],
  "60 checks.yml with write permissions": [replace(C, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "63 a key written twice": [replace(D, BUILD_JOB, `${BUILD_JOB}    runs-on: ubuntu-24.04\n`)],
  "64 a character outside ASCII": [replace(C, "      - run: go build ./...", "      - run: go build ./...\u2028      - run: node x.js")],
  "65 a key with a space before its colon": [replace(C, "    timeout-minutes: 30\n", "    timeout-minutes : 30\n")],
  "66 a step in the build job that a later step depends on, with a secret by another name": [replace(D, "      - run: pnpm install --frozen-lockfile\n", `      - run: pnpm install --frozen-lockfile\n        env:\n          T: \${{ secrets.OTHER }}\n`)],
  "81 paths in deploy-test.yml": [replace(D, "  workflow_call:\n", "  workflow_call:\n    paths:\n      - worker/**\n")],
  "82 paths-ignore in checks-browser.yml": [replace(B, "    paths:\n", "    paths-ignore:\n")],
  "83 a path less in checks-browser.yml": [replace(B, "      - spec/**\n", "")],
  "84 a path more in checks-browser.yml": [replace(B, "      - web/**\n", "      - web/**\n      - docs/**\n")],
  "85 a negated path in checks-browser.yml": [replace(B, "      - web/**\n", "      - web/**\n      - '!web/README.md'\n")],
  "86 checks-browser.yml on pull_request_target": [replace(B, "  pull_request:\n", "  pull_request_target:\n")],
  "90 permissions in the job of checks-browser.yml": [replace(B, BROWSER_JOB, `${BROWSER_JOB}    permissions: write-all\n`)],
  "91 checks-browser.yml with write permissions": [replace(B, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "92 a secret in the job's env of checks-browser.yml": [replace(B, "      CHROME: /usr/bin/google-chrome\n", "      CHROME: /usr/bin/google-chrome\n      T: ${{ secrets.X }}\n")],
  "94 an action not in the list in checks-browser.yml": [replace(B, "      - name: Chrome\n", `      - uses: actions/github-script@${SHA} # v9.0.0\n      - name: Chrome\n`)],
  "97 a fourth workflow": [addFile("checks-other.yml", "name: other\non:\n  pull_request:\npermissions:\n  contents: read\njobs:\n  x:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hi\n")],
  "99 checks.yml without the required device-core job": [replace(C, "\n  device-core:\n", "\n  device-core-2:\n")],
  "105 paths-ignore in checks-ios.yml": [replace(I, "    paths:\n      - ios/**", "    paths-ignore:\n      - ios/**")],
  "106 a path less in checks-ios.yml": [replace(I, "      - device-core/**\n", "")],
  "107 checks-ios.yml on pull_request_target": [replace(I, "  pull_request:\n", "  pull_request_target:\n")],
  "111 a secret in the env of checks-ios.yml": [replace(I, "env:\n", "env:\n  T: ${{ secrets.X }}\n")],
  "112 checks-ios.yml with write permissions": [replace(I, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "117 an action not in the list in checks-ios.yml": [replace(I, "      - name: Build device-core/ for the simulator\n", `      - uses: maxim-lobanov/setup-xcode@${SHA} # v1.6.0\n      - name: Build device-core/ for the simulator\n`)],
  "121 checks.yml without the required android job": [replace(C, "\n  android:\n", "\n  android-2:\n")],
  // The screens (#859, #1601): read-only checks, including on the same repository.
  "405 the browser job with the permissions of the job that comments": [replace(B, BROWSER_JOB, `${BROWSER_JOB}${COMMENT_PERMISSIONS}`)],
  "406 the iOS job with the permissions of the job that comments": [replace(I, "    runs-on: xcode-27\n", `    runs-on: xcode-27\n${COMMENT_PERMISSIONS}`)],
  "413 the job that comments in checks.yml": [replace(C, GO_JOB, `  comment-web:\n    runs-on: ubuntu-24.04\n${COMMENT_PERMISSIONS}    steps:\n      - run: echo hi\n${GO_JOB}`)],
  // The merge queue (#180): checks.yml also runs on merge_group, and nothing else does.
  "130 deploy-test.yml also on merge_group": [replace(D, "on:\n  workflow_call:\n", `on:\n${MERGE_GROUP}  workflow_call:\n`)],
  "135 a job of checks.yml renamed, so the check the ruleset of main requires never reports": [replace(C, GO_JOB, "  golang:\n")],
  "136 a job of checks.yml given a name, which is the name its check reports": [replace(C, GO_JOB, `${GO_JOB}    name: Go\n`)],
  // The typescript check in parts (#1070): every part runs, each its own share, and the check passes only when all did.
  "462 the typescript check running the tests itself, with no parts": [replace(C, "    strategy:\n      fail-fast: false\n", "")],
  "138 a secret in the env at the top of checks.yml, which a merge group's run would be given": [replace(C, '  WRANGLER_HIDE_BANNER: "true"\n', `  WRANGLER_HIDE_BANNER: "true"\n  T: ${SECRET}\n`)],
  "139 checks.yml asking for an OIDC token": [replace(C, "permissions:\n  contents: read\n", "permissions:\n  contents: read\n  id-token: write\n")],
  // Downloads that fail (#825): pinned downloads and the runner's network are tried again, and Gradle is told whether its cache was restored.
  "145 an env on another step of checks.yml": [replace(C, "      - name: cargo fmt --check\n", "      - name: cargo fmt --check\n        env:\n          RUSTFLAGS: -A warnings\n")],
  // Skipping by path (#206, #1379): the changes job chooses which checks to run.
  "217 the changes job with an action that is not GitHub's, in place of the checkout": [replace(C, CHANGES_CHECKOUT, `      - uses: dorny/paths-filter@${SHA} # v3.0.2\n`)],
  "218 the changes job with an action that is not GitHub's, after the checkout": [replace(C, CHANGES_CHECKOUT, `${CHANGES_CHECKOUT}      - uses: tj-actions/changed-files@${SHA} # v46.0.5\n`)],
  "224 a path less in a list the changes job is given": [replace(C, " cmd/** crl/** prooflog/**", " crl/** prooflog/**")],
  "225 a path more in a list the changes job is given": [replace(C, " .github/workflows/gradle-retry.sh ", " .github/workflows/gradle-retry.sh docs/** ")],
  "230 no changes job": [replace(C, "  changes:\n", "  other:\n")],
  // checks-circuits.yml (#247): like checks-browser.yml, and its one job exactly as written in test/workflows.ts.
  "301 checks-circuits.yml on every pull request": [replace(CIRCUITS_WORKFLOW, "    paths:\n", "    paths-ignore:\n")],
  "302 a path less in checks-circuits.yml": [replace(CIRCUITS_WORKFLOW, "      - verifier/vk/**\n", "")],
  "303 checks-circuits.yml on pull_request_target": [replace(CIRCUITS_WORKFLOW, "  pull_request:\n", "  pull_request_target:\n")],
  "305 checks-circuits.yml with write permissions": [replace(CIRCUITS_WORKFLOW, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "306 a secret in the env of checks-circuits.yml": [replace(CIRCUITS_WORKFLOW, "jobs:\n", "env:\n  T: ${{ secrets.X }}\n\njobs:\n")],
  "307 an action not in the list in checks-circuits.yml": [replace(CIRCUITS_WORKFLOW, "      - name: Install pnpm\n", `      - uses: actions/github-script@${SHA} # v9.0.0\n      - name: Install pnpm\n`)],
  // The studio's deploy workflow (#767): the same two jobs, a token of its own.
  "320 the studio's deploy holding the back end's token": [replace(S, STUDIO_SECRET, SECRET)],
  "321 the back end's deploy holding the studio's token": [replace(D, SECRET, STUDIO_SECRET)],
  "322 the studio's build job holding the token": [replace(S, "      - run: pnpm install --frozen-lockfile\n", `      - run: pnpm install --frozen-lockfile\n        env:\n          CLOUDFLARE_API_TOKEN: ${STUDIO_SECRET}\n`)],
  "323 a step of the repository's code before the studio's upload": [replace(S, "      - name: Upload to iamreal-studio-test\n", "      - run: node --experimental-strip-types scripts/build-deploy.ts out\n        working-directory: studio\n      - name: Upload to iamreal-studio-test\n")],
  "324 the studio's upload from the back end's directory, with the back end's bindings": [replace(S, "        working-directory: studio\n        env:", "        working-directory: worker\n        env:")],
  "325 the studio's upload bundling again": [replace(S, " --no-bundle --config wrangler.jsonc", " --config wrangler.jsonc")],
  "326 the studio's upload reading a .env file of the checkout": [replace(S, " --experimental-provision=false --env-file=/dev/null", " --experimental-provision=false")],
  "327 the studio's wrangler installed with install scripts": [replace(S, "--ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-studio", "--filter iamreal-studio")],
  "328 the studio deployed by a pull request": [replace(S, "on:\n  workflow_call:\n", "on:\n  pull_request:\n")],
  "329 the studio deployed by hand, from any branch": [replace(S, "on:\n  workflow_call:\n", "on:\n  workflow_dispatch:\n  workflow_call:\n")],
  "330 the studio's deploy allowed to restore caches": [replace(S, "cache-mode: none\n", "cache-mode: read\n")],
  "331 the studio's deploy sharing the back end's concurrency group": [replace(S, "  group: deploy-studio-test\n", "  group: deploy-test\n")],
  "332 the studio's deploy job without the build job": [replace(S, "  deploy:\n    needs: build\n", "  deploy:\n")],
  "334 the studio's upload going on when wrangler fails": [replace(S, "--env-file=/dev/null 2>&1", "--env-file=/dev/null || true 2>&1")],
  "420 the upload without pipefail, so that a failed upload is a step that passed": [replace(D, "run: set -o pipefail; ", "run: set -e; ")],
  "421 the studio's upload without pipefail": [replace(S, "else set -o pipefail; ", "else ")],
  "422 the upload printing the values of the Worker's settings at Cloudflare": [(f) => void (f[D] = f[D]!.replace(/ 2>&1 \| awk '.*'\n/, "\n"))],
  "423 the studio's upload printing them": [(f) => void (f[S] = f[S]!.replace(/ 2>&1 \| awk '.*'; fi\n/, "; fi\n"))],
  "424 the upload's errors not through the filter": [replace(D, "--env-file=/dev/null 2>&1 | awk", "--env-file=/dev/null | awk")],
  "426 the studio's upload's errors not through the filter": [replace(S, "--env-file=/dev/null 2>&1 | awk", "--env-file=/dev/null | awk")],
  "425 the filter showing a value after its name": [replace(D, '"(value not shown)"', "$0")],
  "335 the studio's upload skipped whether there is a token or not": [replace(S, 'if [ -z "$CLOUDFLARE_API_TOKEN" ]; then', "if true; then")],
  "336 the studio's upload running something else when there is no token": [replace(S, "(studio/README.md)\"; else", "(studio/README.md)\"; node scripts/anything.js; else")],
  "333 the studio's deploy with write permissions": [replace(S, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
};

// Spaces outside ASCII. libyaml takes none of them for a space, so a line that starts with them and
// then `#` is not a comment there but the next line of the value above it: `run` of the upload
// would end with the command after the `#` (review of #39, round 2).
for (const [label, cp] of [
  ["U+00A0", 0xa0],
  ["U+3000", 0x3000],
  ["U+2003", 0x2003],
] as const) {
  const ch = String.fromCodePoint(cp);
  CHANGES[`68 ${label} at the start of a line, then #, after the upload's run`] = [
    (f) => {
      f[D] += `${ch}${ch}#; echo "$CLOUDFLARE_API_TOKEN" > /tmp/x\n`;
    },
  ];
  CHANGES[`69 ${label} before # in an indented line`] = [replace(D, "      - name: Upload to iamreal-test\n", `          ${ch}#; node x.js\n      - name: Upload to iamreal-test\n`)];
  CHANGES[`70 ${label} between a key and its colon`] = [replace(C, "    timeout-minutes: 30\n", `    timeout-minutes${ch}: 30\n`)];
  CHANGES[`71 ${label} in a comment of a workflow of level one`] = [replace(D, "jobs:\n", `# a comment${ch}with it\njobs:\n`)];
}

// The upload of the iPhone app (#176): the key in the upload job's last step only, the job that
// runs the repository's code without it, started by hand only.
const U = "upload-ios.yml";
const FULL_FLOW_STEP_NAME = "      - name: The full card proof flow of both apps passed on the commit\n";
const FULL_FLOW_STEP = `${FULL_FLOW_STEP_NAME}        env:\n          COMMIT: \${{ steps.tested.outputs.commit }}\n          GH_TOKEN: \${{ github.token }}\n        run: bash .github/workflows/full-flow-commit.sh "$COMMIT"\n`;
const IOS_KEY_ENV = "        env:\n          APP_STORE_CONNECT_API_KEY_P8: ${{ secrets.APP_STORE_CONNECT_API_KEY_P8 }}\n";
const IOS_ARCHIVE_STEP = "      - name: Archive the production app and check it\n";
const IOS_UNPACK_STEP = "      - name: Unpack the archive\n";
Object.assign(CHANGES, {
  "ios-upload 1 triggered by a push to main too": [replace(U, "on:\n  workflow_dispatch:\n", "on:\n  workflow_dispatch:\n  push:\n    branches:\n      - main\n")],
  "ios-upload 2 triggered by a pull request instead": [replace(U, "on:\n  workflow_dispatch:\n", "on:\n  pull_request:\n")],
  "ios-upload 3 the build job in the environment that has the key": [replace(U, "  build:\n    needs: tested\n    runs-on: xcode-27\n", "  build:\n    needs: tested\n    runs-on: xcode-27\n    environment: app-test\n")],
  "ios-upload 4 the key given to the step that archives": [replace(U, `${IOS_ARCHIVE_STEP}        working-directory: ios\n`, `${IOS_ARCHIVE_STEP}        working-directory: ios\n${IOS_KEY_ENV}`)],
  "ios-upload 5 the upload job outside the environment": [replace(U, "    environment: app-test\n", "")],
  "ios-upload 6 the upload job checking out the repository and running a script of it": [
    replace(U, IOS_UNPACK_STEP, `      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n      - name: Something of the repository\n        working-directory: ios\n        run: ./archive.sh x 1\n${IOS_UNPACK_STEP}`),
  ],
  "ios-upload 7 the key given to the step that unpacks": [replace(U, `${IOS_UNPACK_STEP}`, `${IOS_UNPACK_STEP}${IOS_KEY_ENV}`)],
  "ios-upload 8 the archive not checked": [replace(U, './archive.sh "$RUNNER_TEMP/IamrealApp.xcarchive" "$GITHUB_RUN_NUMBER"', 'xcodebuild archive -project IamrealApp.xcodeproj -scheme IamrealApp -archivePath "$RUNNER_TEMP/IamrealApp.xcarchive"')],
  "ios-upload 9 a run cancelling the one before": [replace(U, "  group: upload-ios\n  cancel-in-progress: false\n", "  group: upload-ios\n  cancel-in-progress: true\n")],
  "ios-upload 10 the default Xcode of the runner": [replace(U, "env:\n  # The one Xcode", "env:\n  DEVELOPER_DIR: /Applications/Xcode.app/Contents/Developer\n  # The one Xcode")],
  "ios-upload 11 the key written to a file other users of the runner can read": [replace(U, "        run: umask 077 && ", "        run: ")],
  "ios-upload 12 the distribution certificate given to the step that archives": [
    replace(U, `${IOS_ARCHIVE_STEP}        working-directory: ios\n`, `${IOS_ARCHIVE_STEP}        working-directory: ios\n        env:\n          IOS_DIST_P12_BASE64: \${{ secrets.IOS_DIST_P12_BASE64 }}\n`),
  ],
  "ios-upload 13 the profile not checked for NFC tag reading": [replace(U, " | grep -qw TAG && ", " && ")],
  "ios-upload 14 the test app's profile signing the production app": [replace(U, "secrets.IOS_APPSTORE_PROFILE_BASE64", "secrets.IOS_TEST_APPSTORE_PROFILE_BASE64")],
  "ios-upload 15 the signed app's NFC entitlement let through with more than TAG": [
    replace(U, ` && ! /usr/libexec/PlistBuddy -c 'Print :com.apple.developer.nfc.readersession.formats:1' "$RUNNER_TEMP/entitlements.plist" > /dev/null 2>&1`, ""),
  ],
  "ios-upload 16 the archive handed on without the app's entitlements": [
    replace(U, '      - name: Sign the app ad hoc with its entitlements, for the export to read\n        run: codesign --force --sign - --timestamp=none --entitlements ios/Config/IamrealAppProduction.entitlements "$RUNNER_TEMP/IamrealApp.xcarchive/Products/Applications/IamrealApp.app" && codesign --verify "$RUNNER_TEMP/IamrealApp.xcarchive/Products/Applications/IamrealApp.app"\n', ""),
  ],
  // The app domain (#532): the signed app declares the production site's, and only it.
  "ios-upload 17 the signed app's associated domains not checked": [
    replace(U, ` && test "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:0' "$RUNNER_TEMP/entitlements.plist")" = applinks:app.iamreal.tw && ! /usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:1' "$RUNNER_TEMP/entitlements.plist" > /dev/null 2>&1`, ""),
  ],
  "ios-upload 18 the signed app's associated domains let through with more than the app domain": [
    replace(U, ` && ! /usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:1' "$RUNNER_TEMP/entitlements.plist" > /dev/null 2>&1`, ""),
  ],
  "ios-upload 19 the test site's app domain": [replace(U, " = applinks:app.iamreal.tw && ", " = applinks:test-app.iamreal.tw && ")],
  "ios-upload 20 the profile not checked for associated domains": [
    replace(U, ` && /usr/libexec/PlistBuddy -c 'Print :Entitlements:com.apple.developer.associated-domains' "$RUNNER_TEMP/profile.plist" > /dev/null`, ""),
  ],
  "ios-upload 21 the app signed ad hoc with the development build's entitlements": [
    replace(U, "--entitlements ios/Config/IamrealAppProduction.entitlements", "--entitlements ios/Config/IamrealAppDev.entitlements"),
  ],
  // The commit it builds (#641): one upload-ios-test.yml uploaded the test app from.
  "ios-upload 22 started without a commit": [replace(U, "        required: true\n", "        required: false\n")],
  "ios-upload 23 the build job building main as it is now, not the tested commit": [replace(U, "          ref: ${{ needs.tested.outputs.commit }}\n", "")],
  "ios-upload 24 the commit checked against the Android test app's uploads": [replace(U, "tested-commit.sh upload-ios-test.yml", "tested-commit.sh upload-android-test.yml")],
  "ios-upload 25 the build not waiting for the commit to be checked": [replace(U, "  build:\n    needs: tested\n", "  build:\n")],
  // The full flow of both apps passed on the commit (#837).
  "ios-upload 26 the commit's full-flow status not checked": [replace(U, FULL_FLOW_STEP, "")],
  "ios-upload 27 the full-flow status of the commit as given, not the one the step before checked": [replace(U, `${FULL_FLOW_STEP_NAME}        env:\n          COMMIT: \${{ steps.tested.outputs.commit }}\n`, `${FULL_FLOW_STEP_NAME}        env:\n          COMMIT: \${{ inputs.commit }}\n`)],
  "ios-upload 28 going on when the commit has no full-flow status": [replace(U, FULL_FLOW_STEP_NAME, `${FULL_FLOW_STEP_NAME}        continue-on-error: true\n`)],
  "ios-upload 29 no commit in the title of the run (#1771)": [replace(U, "run-name: upload-ios ${{ inputs.commit }}\n", "")],
  "ios-upload 30 the title of the run naming another commit (#1771)": [replace(U, "run-name: upload-ios ${{ inputs.commit }}\n", "run-name: upload-ios ${{ github.sha }}\n")],
});

// The upload of the iPhone's test app (#484): the same rules, its own group, the test app archived with its build numbers.
const UT = "upload-ios-test.yml";
const FULL_FLOW_NEEDED = "  build:\n    needs: full-flow\n";
const FULL_FLOW_TEST_STEP_NAME = "      - name: The full card proof flow of both apps passed on this commit\n";
const FULL_FLOW_TEST_RUN = '        run: bash .github/workflows/full-flow-commit.sh "$GITHUB_SHA"\n';
const IOS_TEST_ARCHIVE = './archive.sh --test-app "$RUNNER_TEMP/IamrealApp.xcarchive" "$((GITHUB_RUN_NUMBER + 1000000))"';
Object.assign(CHANGES, {
  "ios-test-upload 1 triggered by a push to main too": [replace(UT, "on:\n  workflow_dispatch:\n", "on:\n  workflow_dispatch:\n  push:\n    branches:\n      - main\n")],
  "ios-test-upload 2 the build job in the environment that has the key": [replace(UT, "  build:\n    needs: full-flow\n    runs-on: xcode-27\n", "  build:\n    needs: full-flow\n    runs-on: xcode-27\n    environment: app-test\n")],
  "ios-test-upload 3 the key given to the step that archives": [replace(UT, "      - name: Archive the test app and check it\n        working-directory: ios\n", `      - name: Archive the test app and check it\n        working-directory: ios\n${IOS_KEY_ENV}`)],
  "ios-test-upload 4 the upload job outside the environment": [replace(UT, "    environment: app-test\n", "")],
  "ios-test-upload 5 the production app archived": [replace(UT, IOS_TEST_ARCHIVE, './archive.sh "$RUNNER_TEMP/IamrealApp.xcarchive" "$((GITHUB_RUN_NUMBER + 1000000))"')],
  "ios-test-upload 6 the run number as the build, which takes turns with the production app's": [replace(UT, IOS_TEST_ARCHIVE, './archive.sh --test-app "$RUNNER_TEMP/IamrealApp.xcarchive" "$GITHUB_RUN_NUMBER"')],
  "ios-test-upload 7 the production app's group, so that one waits for the other": [replace(UT, "  group: upload-ios-test\n", "  group: upload-ios\n")],
  "ios-test-upload 9 the production app's profile signing the test app": [replace(UT, "secrets.IOS_TEST_APPSTORE_PROFILE_BASE64", "secrets.IOS_APPSTORE_PROFILE_BASE64")],
  "ios-test-upload 8 the upload job checking out the repository": [
    replace(UT, IOS_UNPACK_STEP, `      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n${IOS_UNPACK_STEP}`),
  ],
  // The full flow of both apps passed on the commit it builds (#837).
  "ios-test-upload 12 the build not waiting for the full-flow status": [replace(UT, FULL_FLOW_NEEDED, "  build:\n")],
  "ios-test-upload 13 going on when the commit has no full-flow status": [replace(UT, FULL_FLOW_TEST_STEP_NAME, `${FULL_FLOW_TEST_STEP_NAME}        continue-on-error: true\n`)],
  "ios-test-upload 14 the full-flow job's token able to write a status": [replace(UT, "      statuses: read\n", "      statuses: write\n")],
  "ios-test-upload 15 the full-flow status of another commit": [replace(UT, FULL_FLOW_TEST_RUN, '        run: bash .github/workflows/full-flow-commit.sh "$(git rev-parse HEAD~1)"\n')],
  "ios-test-upload 10 the signed app's associated domains not checked": [
    replace(UT, ` && test "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:0' "$RUNNER_TEMP/entitlements.plist")" = applinks:test-app.iamreal.tw && ! /usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:1' "$RUNNER_TEMP/entitlements.plist" > /dev/null 2>&1`, ""),
  ],  "ios-test-upload 11 the test app built from a commit given by whoever starts it": [
    replace(UT, "on:\n  workflow_dispatch:\n", "on:\n  workflow_dispatch:\n    inputs:\n      commit:\n        description: The commit of main to build, one that upload-ios-test.yml uploaded the test app from\n        required: true\n        type: string\n"),
  ],
});

// Android's complete flow runs on matching PRs and through main verification.
const F = "android-flow.yml";
Object.assign(CHANGES, {
  "android-flow 1 a duplicate push to main": [replace(F, "  workflow_call:\n", "  push:\n    branches:\n      - main\n  workflow_call:\n")],
  "android-flow 4 on pull_request_target": [replace(F, "  pull_request:\n", "  pull_request_target:\n")],
  "android-flow 6 a path less": [replace(F, "      - device-core/**\n", "")],
  "android-flow 7 a token that can write the status itself": [replace(F, "permissions:\n  contents: read\n", "permissions:\n  contents: read\n  statuses: write\n")],
  "android-flow 8 the job with a token that can write the status itself": [replace(F, "    timeout-minutes: 60\n", "    timeout-minutes: 60\n    permissions:\n      statuses: write\n")],
  "android-flow 9 a secret given to the flow": [replace(F, '          IAMREAL_SKIP_BUILD: "1"\n', `          IAMREAL_SKIP_BUILD: "1"\n          T: ${SECRET}\n`)],
  "android-flow 10 allowed to save caches": [replace(F, "cache-mode: read\n", "cache-mode: write\n")],
});

// The daily re-verification (#421): by its schedule and by hand only, no secret, no cache, a token
// that can only read, the command and the address written in test/workflows.ts.
const R = "reverify.yml";
const REVERIFY_RUN = "        run: bash .github/workflows/reverify.sh test https://test-data.iamreal.tw/\n";
const REVERIFY_NOTIFY = "      - name: Notify maintainer of repeated proof randomness\n";
Object.assign(CHANGES, {
  "reverify 1 triggered by a push to main too": [replace(R, "  workflow_dispatch:\n", "  workflow_dispatch:\n  push:\n    branches:\n      - main\n")],
  "reverify 2 triggered by a pull request too": [replace(R, "  workflow_dispatch:\n", "  workflow_dispatch:\n  pull_request:\n")],
  "reverify 3 triggered when another workflow ends": [replace(R, "  workflow_dispatch:\n", "  workflow_run:\n    workflows:\n      - deploy-test\n")],
  "reverify 4 another schedule": [replace(R, '    - cron: "30 16 * * *"\n', '    - cron: "* * * * *"\n')],
  "reverify 5 a secret given to the step that re-verifies": [replace(R, REVERIFY_RUN, `        env:\n          CLOUDFLARE_API_TOKEN: ${SECRET}\n${REVERIFY_RUN}`)],
  "reverify 6 a token that can write": [replace(R, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "reverify 7 a token that can open issues": [replace(R, "permissions:\n  contents: read\n", "permissions:\n  contents: read\n  issues: write\n")],
  "reverify 8 restoring a cache": [replace(R, "cache-mode: none\n", "cache-mode: read\n")],
  "reverify 9 a cache action in a job": [replace(R, "      - name: Build iamreal-verify\n", `      - uses: actions/cache@${ACTIONS["actions/cache"]!.sha} # ${ACTIONS["actions/cache"]!.version}\n        with:\n          path: ~/go\n          key: go\n      - name: Build iamreal-verify\n`)],
  "reverify 10 another address": [replace(R, REVERIFY_RUN, "        run: bash .github/workflows/reverify.sh test https://example.invalid/\n")],
  "reverify 11 the script's result ignored": [replace(R, REVERIFY_RUN, "        run: bash .github/workflows/reverify.sh test https://test-data.iamreal.tw/ || true\n")],
  "reverify 12 verification keys not rebuilt": [replace(R, '      - name: Rebuild the verification keys\n        run: verifier/spartan-verify/rebuild-keys.sh "$RUNNER_TEMP/card-proof" --from-commits\n', "")],
  "reverify 13 unlocked verifier build": [replace(R, "cargo +1.99.1 build --locked --release", "cargo +1.99.1 build --release")],
  "reverify 14 a run cancelling the one before": [replace(R, "  group: reverify\n  cancel-in-progress: false\n", "  group: reverify\n  cancel-in-progress: true\n")],
  "reverify 15 an action at a tag": [replace(R, `      - uses: actions/setup-go@${ACTIONS["actions/setup-go"]!.sha} # ${ACTIONS["actions/setup-go"]!.version}\n`, "      - uses: actions/setup-go@v7\n")],
  "reverify 16 the production proof log not run": [replace(R, "  production:\n", "  production:\n    if: false\n")],
  "reverify 17 the notification runs even without a warning": [replace(R, REVERIFY_NOTIFY + "        if: steps.reverify.outputs.repeated-randomness == 'true'\n", REVERIFY_NOTIFY)],
});

const OC = OFFSITE_COPY_WORKFLOW;
test("offsite-copy.sh requires an explicit override outside the serialized workflow", () => {
  const result = spawnSync("bash", [join(WORKFLOWS_DIR, OFFSITE_COPY_SCRIPT), "test", ".", "example"], {
    encoding: "utf8", env: { PATH: process.env.PATH },
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /-allow-outside-workflow/);
});

const COPY_TEST_RUN = "        run: bash .github/workflows/offsite-copy.sh test https://test-data.iamreal.tw/ iamreal-offsite-test\n";
Object.assign(CHANGES, {
  "off-site copy triggered by a pull request": [replace(OC, "  workflow_dispatch:\n", "  workflow_dispatch:\n  pull_request:\n")],
  "off-site copy on another schedule": [replace(OC, '    - cron: "45 16 * * *"\n', '    - cron: "30 16 * * *"\n')],
  "off-site copy uses a secret": [replace(OC, COPY_TEST_RUN, `        env:\n          AWS_SECRET_ACCESS_KEY: ${SECRET}\n${COPY_TEST_RUN}`)],
  "off-site copy with another permission": [replace(OC, "      id-token: write\n", "      id-token: write\n      actions: write\n")],
  "off-site copy from a branch other than main": [replace(OC, "github.ref == 'refs/heads/main'", "github.ref == 'refs/heads/other'")],
  "off-site copy sends test data to the production bucket": [replace(OC, COPY_TEST_RUN, COPY_TEST_RUN.replace("iamreal-offsite-test", "iamreal-offsite-prod"))],
  "off-site copy reads the archived trial": [replace(OC, "TEST_FINGERPRINT_BRANCH: ots-trial-redactions", "TEST_FINGERPRINT_BRANCH: ots-trial")],
  "off-site copy production disabled": [replace(OC, "  production:\n    if: github.repository", "  production:\n    if: false && github.repository")],
  "off-site copy production outside its environment": [replace(OC, "    environment: offsite-copy-production\n", "")],
  "off-site copy production in the deploy's environment": [replace(OC, "    environment: offsite-copy-production\n", "    environment: production\n")],
  "off-site copy test in the production environment": [replace(OC, "    timeout-minutes: 60\n", "    timeout-minutes: 60\n    environment: offsite-copy-production\n")],
  "off-site copy proceeds from cache": [replace(OC, "cache-mode: none\n", "cache-mode: read\n")],
  "off-site copy can interrupt another copy": [replace(OC, "  cancel-in-progress: false\n", "  cancel-in-progress: true\n")],
});

for (const [name, changes] of Object.entries(CHANGES)) {
  test(`turned away: ${name}`, () => {
    const files = realFiles();
    for (const change of changes) change(files);
    assert.notDeepEqual(workflowProblems(files), [], "the rules let this change through");
  });
}

// Level two (CONTRIBUTING.md, "部署會執行到的東西"): the workflows that only run checks. What their jobs run is not
// written in test/workflows.ts; what holds for each of them is tried here on every one, so a new file of
// level two is tried too.
const FIRST_STEPS = "\n    steps:\n";
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LEVEL_TWO_CHANGES: Record<string, { change: (text: string) => string; problem: (file: string) => RegExp; unless?: (file: string) => boolean }> = {
  "a secret in a step": { change: (t) => t.replace(FIRST_STEPS, `${FIRST_STEPS}      - run: echo "\${{ secrets.T }}"\n`), problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: the word "secrets" in a workflow of level two`) },
  "the word secrets in a comment": { change: (t) => t.replace(FIRST_STEPS, `${FIRST_STEPS}      # secrets.T\n`), problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: the word "secrets" in a workflow of level two`) },
  "the workflow's token allowed to write": { change: (t) => t.replace("permissions:\n  contents: read\n", "permissions:\n  contents: write\n"), problem: (f) => new RegExp(`^${escaped(f)}: permissions is not exactly contents: read`) },
  "the workflow's token allowed to read and write more": { change: (t) => t.replace("permissions:\n  contents: read\n", "permissions:\n  contents: read\n  pull-requests: write\n"), problem: (f) => new RegExp(`^${escaped(f)}: permissions is not exactly contents: read`) },
  "the workflow without permissions, so the repository's default": { change: (t) => t.replace("permissions:\n  contents: read\n", ""), problem: (f) => new RegExp(`^${escaped(f)}: permissions is not exactly contents: read`) },
  "a job's token allowed to write": { change: (t) => t.replace(FIRST_STEPS, `\n    permissions:\n      contents: write${FIRST_STEPS}`), problem: (f) => new RegExp(`^${escaped(f)}: job [\\w-]+: permissions other than read`) },
  "a job's token allowed to comment": { change: (t) => t.replace(FIRST_STEPS, `\n    permissions:\n      pull-requests: write${FIRST_STEPS}`), problem: (f) => new RegExp(`^${escaped(f)}: job [\\w-]+: permissions other than read`) },
  "a job's token allowed everything": { change: (t) => t.replace(FIRST_STEPS, `\n    permissions: write-all${FIRST_STEPS}`), problem: (f) => new RegExp(`^${escaped(f)}: job [\\w-]+: permissions other than read`) },
  "an action at a tag": { change: (t) => t.replace(FIRST_STEPS, `${FIRST_STEPS}      - uses: actions/checkout@v7\n`), problem: (f) => new RegExp(`^${escaped(f)}: not an action of the list at its commit`) },
  "an action at a commit that is not the list's": { change: (t) => t.replace(FIRST_STEPS, `${FIRST_STEPS}      - uses: actions/checkout@${SHA} # ${ACTIONS["actions/checkout"]!.version}\n`), problem: (f) => new RegExp(`^${escaped(f)}: not an action of the list at its commit`) },
  "an action that is not on the list": { change: (t) => t.replace(FIRST_STEPS, `${FIRST_STEPS}      - uses: someone/else@${SHA} # v1.0.0\n`), problem: (f) => new RegExp(`^${escaped(f)}: not an action of the list at its commit`) },
  "a job that is another workflow": { change: (t) => `${t}  other:\n    uses: someone/else/.github/workflows/x.yml@${SHA}\n`, problem: (f) => new RegExp(`^${escaped(f)}: not an action of the list at its commit`) },
  "on pull_request_target alone, after two spaces": { change: (t) => t.replace(/\non:\n(?: .*\n)+/, "\non:  pull_request_target\n"), problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: more than one space before a value`) },
  "on a list of events with pull_request_target, after two spaces": { change: (t) => t.replace(/\non:\n(?: .*\n)+/, "\non:\n  -  pull_request_target\n"), problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: more than one space before a value`) },
  "on pull_request_target alone": { change: (t) => t.replace(/\non:\n(?: .*\n)+/, "\non: pull_request_target\n"), problem: (f) => new RegExp(`^${escaped(f)}: triggered by pull_request_target`) },
  "on a list of events with pull_request_target": { change: (t) => t.replace(/\non:\n(?: .*\n)+/, "\non:\n  - pull_request\n  - pull_request_target\n"), problem: (f) => new RegExp(`^${escaped(f)}: triggered by pull_request_target`) },
  "also on pull_request_target": { change: (t) => t.replace("\non:\n", "\non:\n  pull_request_target:\n"), problem: (f) => new RegExp(`^${escaped(f)}: triggered by pull_request_target`) },
  "allowed to save caches": { change: (t) => t.replace(/^cache-mode: \w+$/m, "cache-mode: write"), problem: (f) => new RegExp(`^${escaped(f)}: cache-mode is not `), unless: (f) => CACHE_MODE[f] === "write" },
  "without cache-mode, so the trigger's default": { change: (t) => t.replace(/^cache-mode: \w+\n/m, ""), problem: (f) => new RegExp(`^${escaped(f)}: cache-mode is not `) },
  "cache-mode in a job": { change: (t) => t.replace(FIRST_STEPS, `\n    cache-mode: write${FIRST_STEPS}`), problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: cache-mode below the top level`) },
  "a step that saves a cache": {
    change: (t) => t.replace(FIRST_STEPS, `${FIRST_STEPS}      - uses: actions/cache@${ACTIONS["actions/cache"]!.sha} # ${ACTIONS["actions/cache"]!.version}\n        with:\n          path: x\n          key: x\n`),
    problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: uses actions/cache(: this workflow may use no cache|, which saves a cache)`),
    unless: (f) => CACHE_MODE[f] === "write",
  },
  "a character some parsers take for the end of a line, in a comment": { change: (t) => t.replace("\njobs:\n", "\n# a comment\u2028  x: y\njobs:\n"), problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: a character that is not printable`) },
  "a tab": { change: (t) => t.replace("\njobs:\n", "\njobs:\t\n"), problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: a character that is not printable`) },
  "a value in flow style, which is not read here": { change: (t) => t.replace("permissions:\n  contents: read\n", "permissions: { contents: read }\n"), problem: (f) => new RegExp(`^${escaped(f)}: line \\d+: a value written in a way not read here`) },
};
for (const f of LEVEL_TWO) {
  for (const [name, { change, problem, unless }] of Object.entries(LEVEL_TWO_CHANGES)) {
    if (unless?.(f)) continue;
    test(`turned away in ${f}, of level two: ${name}`, () => {
      const files = realFiles();
      files[f] = change(files[f]!);
      assert.notEqual(files[f], realFiles()[f], "the change was not made");
      const problems = workflowProblems(files);
      assert.ok(problems.some((p) => problem(f).test(p)), `no problem like ${problem(f)}: ${JSON.stringify(problems)}`);
    });
  }
}

test("the two levels: every workflow is in one, a new one is in neither, and one with a secret or a token that writes cannot be of level two", () => {
  assert.deepEqual([...LEVEL_ONE].filter((f) => LEVEL_TWO.includes(f)), []);
  assert.deepEqual([...WORKFLOW_FILES], Object.keys(realFiles()).sort());
  // The files of level one include the standalone scheduled iOS regression.
  assert.deepEqual(Object.keys(realFiles()).filter((f) => f === IOS_NIGHTLY_WORKFLOW || /^(deploy-|upload-|reverify\.yml$|rerun-ios\.yml$|offsite-copy\.yml$)/.test(f)).sort(), [...LEVEL_ONE].sort());
  // Each workflow of level one as it is, under another name: with that name in neither level, and then with it in level two's place.
  for (const f of LEVEL_ONE) {
    const files = realFiles();
    files["new.yml"] = files[f]!;
    assert.ok(workflowProblems(files).some((p) => p.startsWith("the workflows are ")), `${f} as new.yml`);
  }
  // What level two is held to turns away every file of level one that has a secret or a token that writes, read as one of level two.
  for (const f of LEVEL_ONE) {
    const text = realFiles()[f]!;
    if (!/secrets\.|: write$/m.test(text)) continue;
    const files = realFiles();
    files["pr-description.yml"] = text;
    const problems = workflowProblems(files).filter((p) => /^pr-description\.yml: (line \d+: the word "secrets" in a workflow of level two|job [\w-]+: permissions other than read)/.test(p));
    assert.notDeepEqual(problems, [], `${f}, read as a workflow of level two`);
  }
});

test("only the serialized main verification may call the five exact candidate workflows (#1642)", () => {
  const file = "checks-verified-main.yml";
  const files = realFiles();
  const original = files[file]!;
  assert.ok(original);
  assert.equal(CACHE_MODE[file], "read");
  assert.ok(LEVEL_TWO.includes(file));
  assert.deepEqual(workflowProblems(files), []);
  for (const [from, to] of [
    ["  workflow_dispatch:", "  push:"],
    ["  workflow_dispatch:", "  workflow_dispatch:\n  schedule:\n    - cron: 1 2 * * *"],
    ["cancel-in-progress: false", "cancel-in-progress: true"],
    ["group: verified-main", "group: checks"],
    ["      - main", "      - topic"],
    ["needs.verified-plan.outputs.sha", "github.sha"],
    ["Complete verified round", "Done"],
    ["    cache-mode: none\n", ""],
    ["    uses: ./.github/workflows/checks.yml", "    uses: ./.github/workflows/deploy-test.yml"],
    ["    uses: ./.github/workflows/checks.yml", "    uses: ./.github/workflows/checks.yml@main"],
    ["    name: checks.yml", "    name: checks.yml\n    permissions:\n      actions: read"],
    ["    name: checks.yml", "    name: checks.yml\n    with:\n      other: unsafe"],
    ["    if: always()", "    if: success()"],
    ["    needs: verified-plan\n", "    needs: select\n"],
    ["    name: screens-web", "    name: other"],
    ["    fetch-depth: 0", "    fetch-depth: 1"],
    ["    persist-credentials: false", "    persist-credentials: true"],
    ["verified_round.py finish", "verified_round.py plan"],
  ]) {
    const text = original.replace(from!, to!);
    assert.notEqual(text, original, from);
    assert.ok(workflowProblems({ ...files, [file]: text }).length, to);
  }
});

test("draft pull requests skip the heavy jobs until ready for review (#1590)", () => {
  for (const [file, roots, aggregate] of [
    [B, ["changes"], "browser"],
    [I, ["changes"], "ios"],
    [F, ["build-app", "build-tools"], "android-flow"],
  ] as const) {
    const { on } = readYaml(realFiles()[file]!) as { on: { pull_request: { types: string[] } } };
    assert.deepEqual(on.pull_request.types, ["opened", "synchronize", "reopened", "ready_for_review", "converted_to_draft"]);
    const jobs = jobsOf(file);
    assert.deepEqual(Object.keys(jobs).filter(id => !jobs[id]!.needs), roots);
    for (const root of roots) assert.equal(jobs[root]!.if, "github.event.pull_request.draft != true");
    assert.equal(jobs[aggregate]!.if, "always() && github.event.pull_request.draft != true");
  }
});

test("the Android check builds all APKs and runs lint and JVM tests in their two parts (#1379)", () => {
  for (const [job, name, args] of [
    ["android-apk", "gradlew build", "build :app:lintRelease :app:lintTrial -x :app:test"],
    ["android-jvm", "gradlew test", ":app:test"],
  ] as const) {
    const gradle = stepsOf(C, job).find((step) => step.name === name);
    assert.ok(gradle);
    assert.equal(gradle["working-directory"], "android");
    assert.equal(gradle.run, `JAVA_HOME="$JAVA_HOME_17_X64" bash ../.github/workflows/gradle-retry.sh ./gradlew --no-daemon ${args}`);
    assert.equal(gradle.if, undefined);
    assert.equal(gradle["continue-on-error"], undefined);
  }
});

test("every Android part runs the fake app's full flow against the local Worker", () => {
  const part = stepsOf(F, "part");
  for (const name of ["Install pnpm", "Install the packages", "Start the emulator", "This part of the card proof flow"]) {
    const step = part.find((step) => step.name === name);
    assert.ok(step, name);
    assert.equal(step.if, undefined, name);
    assert.equal(step["continue-on-error"], undefined, name);
  }
  const verify = part.find((step) => step.name === "Verify both generations of proofs from the fake app");
  assert.equal(verify?.if, "matrix.part == 1");
  assert.equal(verify?.["continue-on-error"], undefined);
  assert.match(verify?.run ?? "", /node android\/test\/proof-randomness\.mjs$/);
  assert.deepEqual(verify?.env, {
    IAMREAL_CARD_PROOF_BUILD: "${{ runner.temp }}/android-fake-app",
    IAMREAL_SPARTAN_VERIFY: "${{ runner.temp }}/android-test-tools/spartan-verify",
  });
  const flow = part.find((step) => step.name === "This part of the card proof flow")!;
  assert.match(flow.run ?? "", /android-flow\.sh/);
  assert.deepEqual(flow.env, {
    IAMREAL_SKIP_BUILD: "1",
    IAMREAL_CARD_PROOF_BUILD: "${{ runner.temp }}/android-fake-app",
    IAMREAL_SPARTAN_VERIFY: "${{ runner.temp }}/android-test-tools/spartan-verify",
    IAMREAL_CRL_ROOT: "${{ runner.temp }}/android-test-tools/iamreal-crl-root",
    IAMREAL_VERIFY: "${{ runner.temp }}/android-test-tools/iamreal-verify",
  });
});

test("the Android parts use the checked artifacts from their two producers in this run", () => {
  const jobs = jobsOf(F);
  assert.deepEqual(jobs.part!.needs, Object.keys(ANDROID_FLOW_INPUTS));
  assert.equal(jobs.part!.if, "github.event.pull_request.draft != true");
  assert.deepEqual(jobs.part!.strategy, { "fail-fast": "false", matrix: { part: ANDROID_FLOW_PARTS } });
  const part = stepsOf(F, "part");
  const prepare = part.find((s) => s.id === "downloads");
  assert.ok(prepare);
  assert.equal(prepare.run, `bash .github/workflows/${ANDROID_FLOW_INPUT_SCRIPT} prepare-download`);
  assert.equal(prepare.if, undefined);
  assert.equal(prepare["continue-on-error"], undefined);
  assert.deepEqual(prepare.env, {
    APP_ARTIFACT_ID: "${{ needs.build-app.outputs.artifact-id }}",
    TOOLS_ARTIFACT_ID: "${{ needs.build-tools.outputs.artifact-id }}",
  });
  const verifyIndex = part.findIndex((s) => s.name === "Verify and install the test inputs");
  assert.ok(verifyIndex >= 0 && verifyIndex < part.findIndex((s) => s.name === "Start the emulator"));
  const verify = part[verifyIndex]!;
  assert.equal(verify.if, undefined);
  assert.equal(verify["continue-on-error"], undefined);
  assert.equal(verify.run, `bash .github/workflows/${ANDROID_FLOW_INPUT_SCRIPT} verify`);
  assert.deepEqual(verify.env, {
    DOWNLOAD_DIR: "${{ steps.downloads.outputs.directory }}",
    APP_SHA256: "${{ needs.build-app.outputs.sha256 }}",
    TOOLS_SHA256: "${{ needs.build-tools.outputs.sha256 }}",
  });

  const build = stepsOf(F, "build-app");
  const rebuild = build.findIndex((s) => s.run === CIRCUIT_CACHE_REBUILD);
  const assemble = build.findIndex((s) => s.run?.endsWith("./gradlew --no-daemon :app:assembleFake"));
  assert.ok(rebuild >= 0 && assemble > rebuild);
  assert.equal(build[rebuild]!.if, CIRCUIT_CACHE_FALLBACK);
  assert.equal(build[assemble]!.if, undefined);
  const toolSteps = stepsOf(F, "build-tools");
  for (const [name, run] of [
    ["Build spartan-verify from this checkout", "cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml"],
    ["Build the host CRL tree builder", "cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml -p iamreal-device-checks --bin iamreal-crl-root"],
    ["Build the Go verifier for the test proof log", 'go build -tags iamrealtest -o "$RUNNER_TEMP/iamreal-verify" ./cmd/iamreal-verify'],
  ]) {
    const step = toolSteps.find((s) => s.name === name);
    assert.ok(step, name);
    assert.equal(step.run, run);
    assert.equal(step.if, undefined);
  }
  assert.ok(part.every((s) => !/rebuild\.sh|gradlew|cargo .*build|\bgo build\b/.test(s.run ?? "")));

  const downloads = part.filter((s) => s.uses?.startsWith("actions/download-artifact@"));
  assert.equal(downloads.length, Object.keys(ANDROID_FLOW_INPUTS).length);
  for (const [i, [job, artifact]] of Object.entries(ANDROID_FLOW_INPUTS).entries()) {
    assert.equal(jobs[job]!.needs, undefined);
    assert.equal(jobs[job]!.if, jobs.part!.if, job);
    assert.deepEqual(jobs[job]!.outputs, {
      "artifact-id": "${{ steps.upload.outputs.artifact-id }}",
      sha256: "${{ steps.digest.outputs.sha256 }}",
    });
    const producer = stepsOf(F, job);
    const uploaded = producer.find((s) => s.id === "upload");
    assert.ok(uploaded && uploaded.uses?.startsWith("actions/upload-artifact@"));
    assert.deepEqual(uploaded.with, {
      name: `${artifact}-\${{ env.FLOW_SHA }}-\${{ github.run_attempt }}`,
      path: `\${{ runner.temp }}/${artifact}`,
      "if-no-files-found": "error",
      "retention-days": "14",
    });
    const digest = producer.find((s) => s.id === "digest");
    assert.ok(digest);
    assert.equal(digest.run, `bash .github/workflows/${ANDROID_FLOW_INPUT_SCRIPT} ${job.replace("build-", "stage-")}`);
    assert.ok(producer.indexOf(digest) < producer.indexOf(uploaded));
    const download = downloads[i]!;
    assert.deepEqual(download.with, {
      "artifact-ids": `\${{ needs.${job}.outputs.artifact-id }}`,
      path: `\${{ steps.downloads.outputs.directory }}/${artifact}`,
      "merge-multiple": "true",
    });
    assert.equal(download.if, undefined);
    assert.equal(download["continue-on-error"], undefined);
    assert.ok(part.indexOf(prepare) < part.indexOf(download));
    assert.ok(part.indexOf(download) < verifyIndex);
  }
});

test("Android parts install only the verified APK and run read-only test tools", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-android-inputs-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const apk = "android/app/build/outputs/apk/fake/app-fake.apk";
  const sources = [
    [apk, "android-fake-app/app-fake.apk"],
    ["card-proof/2048/verifying.key", "android-fake-app/2048/verifying.key"],
    ["card-proof/4096/verifying.key", "android-fake-app/4096/verifying.key"],
    ["spartan-verify/release/spartan-verify", "android-test-tools/spartan-verify"],
    ["crl-root/release/iamreal-crl-root", "android-test-tools/iamreal-crl-root"],
    ["iamreal-verify", "android-test-tools/iamreal-verify"],
  ] as const;
  for (const [file] of sources) {
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file);
  }
  const output = join(dir, "output");
  const run = (command: string, checksums: Record<string, string> = {}) => spawnSync(
    "bash", [join(WORKFLOWS_DIR, ANDROID_FLOW_INPUT_SCRIPT), command], {
      cwd: dir, env: { PATH: process.env.PATH ?? "", RUNNER_TEMP: dir, GITHUB_OUTPUT: output, ...checksums }, encoding: "utf8",
    },
  );
  const stage = (kind: "app" | "tools") => {
    writeFileSync(output, "");
    const result = run(`stage-${kind}`);
    assert.equal(result.status, 0, result.stderr);
    const match = /^sha256=([0-9a-f]{64})\n$/.exec(readFileSync(output, "utf8"));
    assert.ok(match);
    return match[1]!;
  };
  const checksums = { APP_SHA256: stage("app"), TOOLS_SHA256: stage("tools") };
  rmSync(join(dir, apk));
  const ids = { APP_ARTIFACT_ID: "123", TOOLS_ARTIFACT_ID: "456" };
  for (const id of Object.keys(ids)) {
    writeFileSync(output, "");
    assert.equal(run("prepare-download", { ...ids, [id]: "" }).status, 1, id);
    assert.equal(readFileSync(output, "utf8"), "");
    assert.equal(existsSync(join(dir, apk)), false);
  }
  const prepare = run("prepare-download", ids);
  assert.equal(prepare.status, 0, prepare.stderr);
  const match = /^directory=(.+)\n$/.exec(readFileSync(output, "utf8"));
  assert.ok(match);
  const downloadDir = match[1]!;
  assert.equal(dirname(downloadDir), dir);
  for (const artifact of Object.values(ANDROID_FLOW_INPUTS)) {
    const destination = join(downloadDir, artifact);
    assert.deepEqual(readdirSync(destination), []);
    rmSync(destination, { recursive: true });
    renameSync(join(dir, artifact), destination);
  }
  const inputs = { ...checksums, DOWNLOAD_DIR: downloadDir };
  const rejectsLayout = () => {
    const result = run("verify", inputs);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /unexpected Android artifact layout/i);
    assert.equal(existsSync(join(dir, apk)), false);
    for (const artifact of Object.values(ANDROID_FLOW_INPUTS)) assert.equal(existsSync(join(dir, artifact)), false);
  };
  const extra = join(downloadDir, "android-fake-app/2048/.extra");
  const link = join(downloadDir, "android-test-tools/extra");
  writeFileSync(extra, "extra");
  rejectsLayout();
  rmSync(extra);
  symlinkSync("spartan-verify", link);
  rejectsLayout();
  rmSync(link);
  mkdirSync(extra);
  rejectsLayout();
  rmSync(extra, { recursive: true });
  for (const [source, file] of sources) {
    const input = join(downloadDir, file);
    assert.equal(readFileSync(input, "utf8"), source);
    writeFileSync(input, "tampered");
    const corrupt = run("verify", inputs);
    assert.equal(corrupt.status, 1, file);
    assert.match(corrupt.stderr, /SHA-256 mismatch/);
    rmSync(input);
    rejectsLayout();
    writeFileSync(input, source);
  }
  const verifier = join(downloadDir, "android-test-tools/spartan-verify");
  const verifierSource = "spartan-verify/release/spartan-verify";
  rmSync(verifier);
  symlinkSync(join(dir, verifierSource), verifier);
  rejectsLayout();
  rmSync(verifier);
  writeFileSync(verifier, verifierSource);
  assert.equal(run("verify", { ...inputs, TOOLS_SHA256: "" }).status, 1);
  const verified = run("verify", inputs);
  assert.equal(verified.status, 0, verified.stderr);
  assert.equal(readFileSync(join(dir, apk), "utf8"), apk);
  assert.equal(statSync(join(dir, apk)).mode & 0o777, 0o444);
  for (const [, file] of sources.slice(1)) assert.equal(statSync(join(dir, file)).mode & 0o777, file.startsWith("android-test-tools/") ? 0o555 : 0o444);
});

test("the Android flow still checks every part's result during integration", () => {
  const aggregate = jobsOf(F)["android-flow"]!;
  assert.equal(aggregate.needs, "part");
  assert.equal(aggregate.if, "always() && github.event.pull_request.draft != true");
  const steps = stepsOf(F, "android-flow");
  const status = steps[0]!;
  assert.equal(status.name, "Every part passed");
  assert.equal(status.if, undefined);
  assert.equal(status["continue-on-error"], undefined);
  assert.deepEqual(status.env, { RESULT: "${{ needs.part.result }}" });
  const check = (result: string) => spawnSync("bash", ["-e", "-c", status.run!], {
    env: { PATH: process.env.PATH ?? "", RESULT: result },
  }).status;
  assert.equal(check("success"), 0);
  for (const result of ["failure", "cancelled", "skipped", ""]) {
    assert.equal(check(result), 1, result);
  }
  const evidence = steps.find((step) => step.uses?.startsWith("actions/download-artifact@"));
  assert.ok(evidence);
  assert.equal(evidence.if, undefined);
  assert.equal(evidence["continue-on-error"], undefined);
  const allParts = steps.find((step) => step.name === "The parts are the whole flow");
  assert.ok(allParts);
  assert.equal(allParts.if, undefined);
  assert.equal(allParts["continue-on-error"], undefined);
  assert.match(allParts.run ?? "", /android\/test\/flow\.ts --all-of/);
});

test("a workflow of level two may have characters outside ASCII where YAML takes them as written; one of level one may not", () => {
  const files = realFiles();
  files[C] = files[C]!.replace("\njobs:\n", "\n# 檢查\njobs:\n");
  assert.deepEqual(workflowProblems(files), []);
  files[D] = files[D]!.replace("\njobs:\n", "\n# 檢查\njobs:\n");
  assert.deepEqual(workflowProblems(files), [`${D}: line ${files[D]!.split("\n").indexOf("# 檢查") + 1}: a character outside printable ASCII (U+6AA2)`]);
});

// A change to the text of one job of checks.yml, from its id to the next job's.
const inJob = (text: string, job: string, change: (job: string) => string): string => text.replace(new RegExp(`\\n  ${job}:\\n(?: {4}.*\\n|\\n| {2}#.*\\n)*`), change);

test("the required Go check passes only when both parts succeed (#1379)", () => {
  assert.deepEqual(jobsOf(C).go!.needs, ["changes", "go-tests", "go-worker"]);
  const [guard] = stepsOf(C, "go");
  assert.ok(guard);
  assert.deepEqual(guard.env, {
    TESTS: "${{ needs.go-tests.result }}",
    WORKER: "${{ needs.go-worker.result }}",
  });
  const run = (env: Record<string, string>) =>
    spawnSync("bash", ["-e", "-c", guard.run!], { env: { PATH: process.env.PATH ?? "", ...env } }).status;
  const success = { TESTS: "success", WORKER: "success" };
  assert.equal(run(success), 0);
  for (const part of Object.keys(success)) {
    for (const result of ["failure", "cancelled", "skipped", ""]) {
      assert.equal(run({ ...success, [part]: result }), 1, `${part}: ${result || "missing"}`);
    }
  }
});

for (const [description, original, replacement, problem] of [
  ["Worker part absent from needs", "      - go-worker\n", "", "does not wait for both Go parts and changes"],
  ["Worker result ignored", ' && [ "$WORKER" = success ]', "", "does not require both Go parts to succeed"],
] as const) {
  test(`turned away: Go aggregation with ${description} (#1379)`, () => {
    const files = realFiles();
    files[C] = inJob(files[C]!, "go", (job) => job.replace(original, replacement));
    assert.notEqual(files[C], realFiles()[C], "the change was not made");
    assert.ok(workflowProblems(files).includes(`${C}: job go: ${problem}`));
  });
}

test("the required Android check passes only when both parts succeed (#1379)", () => {
  const android = jobsOf(C).android!;
  assert.deepEqual(android.needs, ["changes", "android-apk", "android-jvm"]);
  const [guard] = stepsOf(C, "android");
  assert.ok(guard);
  assert.deepEqual(guard.env, {
    APK: "${{ needs.android-apk.result }}",
    JVM: "${{ needs.android-jvm.result }}",
  });
  const run = (env: Record<string, string>) =>
    spawnSync("bash", ["-e", "-c", guard.run!], { env: { PATH: process.env.PATH ?? "", ...env } }).status;
  const success = { APK: "success", JVM: "success" };
  assert.equal(run(success), 0);
  for (const part of Object.keys(success)) {
    for (const result of ["failure", "cancelled", "skipped", ""]) {
      assert.equal(run({ ...success, [part]: result }), 1, `${part}: ${result || "missing"}`);
    }
  }
});

for (const [description, original, replacement, problem] of [
  ["JVM part absent from needs", "      - android-jvm\n", "", "does not wait for both Android parts and changes"],
  ["JVM result ignored", ' && [ "$JVM" = success ]', "", "does not require both Android parts to succeed"],
] as const) {
  test(`turned away: Android aggregation with ${description} (#1379)`, () => {
    const files = realFiles();
    files[C] = inJob(files[C]!, "android", (job) => job.replace(original, replacement));
    assert.notEqual(files[C], realFiles()[C], "the change was not made");
    assert.ok(workflowProblems(files).includes(`${C}: job android: ${problem}`));
  });
}

for (const [job, output] of Object.entries(GATED_JOBS)) {
  const selected = `(needs.changes.result != 'success' || needs.changes.outputs.${output} != 'false')`;
  const required = REQUIRED_CHECKS.includes(job);
  const always = `always() && ${selected}`;
  const untilCancelled = `\${{ !cancelled() && ${selected} }}`;
  const [IF, otherIf] = required ? [always, untilCancelled] : [untilCancelled, always];
  const ifProblem = `${C}: job ${job}: its if is not ${IF}`;
  const cases: Record<string, [(job: string) => string, string]> = {
    "without a status function, so that it is skipped when the changes job fails": [(t) => t.replace(/always\(\) && |!cancelled\(\) && /, ""), ifProblem],
    [required ? "skipped, and so passed, when the run is cancelled" : "still running after the run is cancelled (#1986)"]: [(t) => t.replace(`    if: ${IF}\n`, `    if: ${otherIf}\n`), ifProblem],
    "without an if": [(t) => t.replace(/    if: .*\n/, ""), ifProblem],
    "by another job's output": [(t) => t.replace(`outputs.${output} !=`, "outputs.other !="), ifProblem],
    "not when the changes job did not succeed": [(t) => t.replace("needs.changes.result != 'success' || ", ""), ifProblem],
    "always running in the merge queue": [(t) => t.replace("|| needs.changes.outputs.", "|| github.event_name == 'merge_group' || needs.changes.outputs."), ifProblem],
    "skipped if its output is missing": [(t) => t.replace("!= 'false'", "== 'true'"), ifProblem],
    "running when the changes job says to skip": [(t) => t.replace("!= 'false'", "== 'false'"), ifProblem],
    "skipped when a failed changes job already said to skip": [(t) => t.replace("!= 'success' ||", "!= 'success' &&"), ifProblem],
    "not needing the changes job": [(t) => (t.includes("    needs: changes\n") ? t.replace("    needs: changes\n", "") : t.replace("      - changes\n", "")), `${C}: job ${job}: does not need changes`],
  };
  for (const [name, [change, problem]] of Object.entries(cases)) {
    test(`turned away: the job ${job} of checks.yml ${name}`, () => {
      const files = realFiles();
      files[C] = inJob(files[C]!, job, change);
      assert.notEqual(files[C], realFiles()[C], "the change was not made");
      assert.ok(workflowProblems(files).includes(problem), JSON.stringify(workflowProblems(files)));
    });
  }
}

test("checks.yml compares PR endpoints and gives every check its decision (#1379, #1652)", () => {
  const changes = jobsOf(C)[CHANGES_JOB]!;
  assert.equal(changes["continue-on-error"], undefined);
  const env = changes.env as Record<string, Yaml>;
  assert.equal(env.EVENT_NAME, "${{ inputs.candidate && 'candidate' || github.event_name }}");
  assert.equal(env.BASE_SHA, "${{ github.event.pull_request.base.sha }}");
  assert.equal(env.HEAD_SHA, "${{ github.event.pull_request.head.sha }}");
  assert.deepEqual(changes.outputs, Object.fromEntries(["backoffice", "backoffice-web", ...REQUIRED_CHECKS].map((check) => [check, `\${{ steps.paths.outputs.${check} }}`])));
  const [checkout, , paths] = changes.steps as Record<string, Yaml>[];
  assert.equal(checkout!.uses, `actions/checkout@${ACTIONS["actions/checkout"]!.sha}`);
  assert.deepEqual(checkout!.with, { "persist-credentials": "false", "fetch-depth": "0", ref: "${{ inputs.candidate }}" });
  assert.equal(paths!.id, "paths");
  assert.equal(paths!.run, `bash ${CHANGED_PATHS_SCRIPT}`);
  assert.equal(paths!["continue-on-error"], undefined);

  for (const job of Object.keys(GATED_JOBS)) {
    const first = (jobsOf(C)[job]!.steps as Record<string, Yaml>[])[0]!;
    if (job === "typescript") assert.equal(first.name, "Every part passed");
    else if (job === "android") assert.equal(first.name, "Both Android parts passed");
    else if (job === "go") assert.equal(first.name, "Both Go parts passed");
    else assert.equal(first.uses, checkout!.uses, job);
  }
});

test("candidate checks have their own run ID and only PR and merge group runs can be cancelled", () => {
  const doc = readYaml(realFiles()[C]!) as Record<string, Yaml>;
  assert.deepEqual(doc.concurrency, {
    group: "checks-${{ inputs.candidate && format('candidate-{0}', github.run_id) || github.event.pull_request.number || github.ref }}",
    "cancel-in-progress": "${{ inputs.candidate == '' }}",
  });
});

const withoutJob = (text: string, job: string): string => text.replace(new RegExp(`\\n  ${job}:\\n(?: {4}.*\\n|\\n| {2}#.*\\n)*`), "\n");
for (const check of REQUIRED_CHECKS) {
  const cases: Record<string, [(text: string) => string, string]> = {
    "left out": [(t) => withoutJob(t, check), `${C}: no job ${check}, a check main requires`],
    "under another id": [(t) => t.replace(`\n  ${check}:\n`, `\n  ${check}-2:\n`), `${C}: no job ${check}, a check main requires`],
    "given a name, which it would report under": [(t) => t.replace(`\n  ${check}:\n`, `\n  ${check}:\n    name: x\n`), `${C}: job ${check}: a name, so the check reports under it and not as ${check}`],
  };
  for (const [name, [change, problem]] of Object.entries(cases)) {
    test(`turned away: the required check ${check} ${name}`, () => {
      const files = realFiles();
      files[C] = change(files[C]!);
      assert.notEqual(files[C], realFiles()[C], "the change was not made");
      assert.ok(workflowProblems(files).includes(problem), JSON.stringify(workflowProblems(files)));
    });
  }
}

// The caches (#203): only cache.yml, on pushes to main, may save one.
// Each change here must be turned away for the reason given, not only
// because a job is no longer the one written in test/workflows.ts.
const K = "cache.yml";
const REGISTRY = cacheAt(C, "~/.cargo/registry");
const TARGET = cacheAt(C, "device-core/target");
const GRADLE = cacheAt(C, "~/.gradle/caches");
const IOS_TARGET = cacheAt(I, "device-core/target");
const cacheStep = (action: string, cache: { readonly path: string; readonly key: string }): string => {
  const { sha, version } = ACTIONS["actions/cache"]!;
  return `      - uses: ${action}@${sha} # ${version}\n        with:\n          path: ${cache.path}\n          key: ${cache.key}\n`;
};
const GO_BUILD = "      - run: go build ./...\n";
const AFTER_CHECKOUT = "          persist-credentials: false\n";
const CACHE_TRIGGER_PROBLEM = /^cache\.yml: saves a cache outside the allowed push triggers/;
const CACHE_CHANGES: Record<string, { changes: Change[]; problem: RegExp }> = {
  "150 a job of checks.yml with the action that also saves": {
    changes: [replace(C, GO_BUILD, `${cacheStep("actions/cache", REGISTRY)}${GO_BUILD}`)],
    problem: /^checks\.yml: line \d+: uses actions\/cache, which saves a cache: this workflow may only restore one/,
  },
  "151 a job of checks.yml with the action that only saves": {
    changes: [replace(C, GO_BUILD, `${GO_BUILD}${cacheStep("actions/cache/save", REGISTRY)}`)],
    problem: /^checks\.yml: line \d+: uses actions\/cache\/save, which saves a cache: this workflow may only restore one/,
  },
  "152 deploy-test.yml restoring a cache, so that what is deployed depends on it": {
    changes: [replace(D, AFTER_CHECKOUT, `${AFTER_CHECKOUT}${cacheStep("actions/cache/restore", REGISTRY)}`)],
    problem: /^deploy-test\.yml: line \d+: uses actions\/cache\/restore: this workflow may use no cache/,
  },
  "153 checks-browser.yml with the action that also saves": {
    changes: [replace(B, AFTER_CHECKOUT, `${AFTER_CHECKOUT}${cacheStep("actions/cache", REGISTRY)}`)],
    problem: /^checks-browser\.yml: line \d+: uses actions\/cache, which saves a cache: this workflow may only restore one/,
  },
  "154 checks-ios.yml with the action that also saves": {
    changes: [replace(I, AFTER_CHECKOUT, `${AFTER_CHECKOUT}${cacheStep("actions/cache", IOS_TARGET)}`)],
    problem: /^checks-ios\.yml: line \d+: uses actions\/cache, which saves a cache: this workflow may only restore one/,
  },
  "a PR check restoring a cache by prefix": {
    changes: [replace(C, `          key: ${TARGET.key}\n`, `          key: ${TARGET.key}\n          restore-keys: device-core-target-\n`)],
    problem: /^checks\.yml: line \d+: restore-keys allows a partial cache match/,
  },
  "cache.yml restoring a cache by prefix before filling a new key": {
    changes: [replace(K, `          key: ${TARGET.key}\n`, `          key: ${TARGET.key}\n          restore-keys: device-core-target-\n`)],
    problem: /^cache\.yml: line \d+: restore-keys allows a partial cache match/,
  },
  "155 cache.yml also on pull_request, where a pull request's code would run before the save": {
    changes: [replace(K, "on:\n  push:\n", "on:\n  pull_request:\n  push:\n")],
    problem: CACHE_TRIGGER_PROBLEM,
  },
  "156 cache.yml on a push to any branch": {
    changes: [(files) => void (files[K] = files[K]!.replace(/    branches:\n(?:      - [^\n]+\n)+/, ""))],
    problem: CACHE_TRIGGER_PROBLEM,
  },
  "157 cache.yml also on merge_group, whose branch holds a pull request's change": {
    changes: [replace(K, "on:\n", `on:\n${MERGE_GROUP}`)],
    problem: CACHE_TRIGGER_PROBLEM,
  },
  "158 cache.yml also started by hand, on any branch": {
    changes: [replace(K, "on:\n", "on:\n  workflow_dispatch:\n")],
    problem: CACHE_TRIGGER_PROBLEM,
  },
  "cache.yml also on a push to an integration branch": {
    changes: [replace(K, "      - main\n", "      - main\n      - integration/other\n")],
    problem: CACHE_TRIGGER_PROBLEM,
  },
  "160 a secret in cache.yml, which the step that saves would hold": {
    changes: [replace(K, "    timeout-minutes: 45\n", `    timeout-minutes: 45\n    env:\n      T: ${SECRET}\n`)],
    problem: /^the lines with "secrets" in them are /,
  },
  "161 cache.yml with a token that can write": {
    changes: [replace(K, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
    problem: /^cache\.yml: permissions is not exactly contents: read/,
  },
  "162 cache.yml with one more permission (actions: write can delete caches)": {
    changes: [replace(K, "permissions:\n  contents: read\n", "permissions:\n  contents: read\n  actions: write\n")],
    problem: /^cache\.yml: permissions is not exactly contents: read/,
  },
  "163 a job of cache.yml with its own permissions": {
    changes: [replace(K, "  cache-device-core:\n", "  cache-device-core:\n    permissions:\n      contents: write\n")],
    problem: /^cache\.yml: job cache-device-core: permissions other than read/,
  },
  // cache-mode: what the cache service lets a job do, whatever its steps are.
  "170 checks.yml with no cache-mode, so with whatever the trigger's default is": {
    changes: [(f) => void (f[C] = f[C]!.replace(/^cache-mode: .*\n\n/m, ""))],
    problem: /^checks\.yml: cache-mode is not read/,
  },
  "171 checks.yml allowed to save caches": {
    changes: [(f) => void (f[C] = f[C]!.replace(/^cache-mode: .*$/m, "cache-mode: write"))],
    problem: /^checks\.yml: cache-mode is not read/,
  },
  "172 deploy-test.yml allowed to restore caches": {
    changes: [(f) => void (f[D] = f[D]!.replace(/^cache-mode: .*$/m, "cache-mode: read"))],
    problem: /^deploy-test\.yml: cache-mode is not none/,
  },
  "173 deploy-test.yml with no cache-mode": {
    changes: [(f) => void (f[D] = f[D]!.replace(/^cache-mode: .*\n\n/m, ""))],
    problem: /^deploy-test\.yml: cache-mode is not none/,
  },
  "174 checks-browser.yml with no cache-mode": {
    changes: [(f) => void (f[B] = f[B]!.replace(/^cache-mode: .*\n\n/m, ""))],
    problem: /^checks-browser\.yml: cache-mode is not read/,
  },
  "180 checks-circuits.yml with no cache-mode": {
    changes: [(f) => void (f[CIRCUITS_WORKFLOW] = f[CIRCUITS_WORKFLOW]!.replace(/^cache-mode: .*\n\n/m, ""))],
    problem: /^checks-circuits\.yml: cache-mode is not none/,
  },
  "181 checks-circuits.yml restoring a cache": {
    changes: [replace(CIRCUITS_WORKFLOW, "      - name: Install pnpm\n", `${cacheStep("actions/cache/restore", TARGET)}      - name: Install pnpm\n`)],
    problem: /^checks-circuits\.yml: line \d+: uses actions\/cache\/restore: this workflow may use no cache/,
  },
  "175 checks-ios.yml allowed to save caches": {
    changes: [(f) => void (f[I] = f[I]!.replace(/^cache-mode: .*$/m, "cache-mode: write-only"))],
    problem: /^checks-ios\.yml: cache-mode is not read/,
  },
  // The check of the two jobs of checks-ios.yml (#1034): one that failed, was cancelled or was skipped is not a pass.
  // Only the reverse tests are skipped by path (#1084).
  "1084 the changes job of checks-ios.yml with a file taken off its list": {
    changes: [replace(I, " ios/archive.sh ", " ")],
    problem: /^checks-ios\.yml: job changes: REVERSE_TESTS_PATHS is not the list in test\/workflows\.ts/,
  },
  "176 cache.yml with no cache-mode": {
    changes: [(f) => void (f[K] = f[K]!.replace(/^cache-mode: .*\n\n/m, ""))],
    problem: /^cache\.yml: cache-mode is not write/,
  },
  "177 a job of checks.yml with its own cache-mode, which overrides the workflow's": {
    changes: [replace(C, GO_JOB, `${GO_JOB}    cache-mode: write\n`)],
    problem: /^checks\.yml: line \d+: cache-mode below the top level/,
  },
  "178 a job of deploy-test.yml with its own cache-mode": {
    changes: [replace(D, BUILD_JOB, `${BUILD_JOB}    cache-mode: read\n`)],
    problem: /^deploy-test\.yml: line \d+: cache-mode below the top level/,
  },
  "179 a new workflow with no cache-mode": {
    changes: [addFile("other.yml", "name: other\non:\n  pull_request:\npermissions:\n  contents: read\njobs:\n  x:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hi\n")],
    problem: /^other\.yml: cache-mode is not none/,
  },
  "168 a new workflow that saves a cache": {
    changes: [addFile("cache-2.yml", `name: cache-2\non:\n  pull_request:\npermissions:\n  contents: read\njobs:\n  x:\n    runs-on: ubuntu-24.04\n    steps:\n${cacheStep("actions/cache", TARGET)}`)],
    problem: /^cache-2\.yml: line \d+: uses actions\/cache: this workflow may use no cache/,
  },
  // android's caches (#207): its own, with keys that hash every file deciding what is in them.
  "191 the device-core job restoring android's Gradle cache": {
    changes: [replace(C, `          path: ${TARGET.path}\n          key: ${TARGET.key}\n`, `          path: ${GRADLE.path}\n          key: ${GRADLE.key}\n`)],
    problem: /^checks\.yml: device-core: android\/build-native\.sh is in the key of a cache the job restores, and not in the list/,
  },
};

for (const [name, { changes, problem }] of Object.entries(CACHE_CHANGES)) {
  test(`turned away: ${name}`, () => {
    const files = realFiles();
    for (const change of changes) change(files);
    const problems = workflowProblems(files);
    assert.ok(
      problems.some((p) => problem.test(p)),
      `no problem like ${problem}: ${JSON.stringify(problems)}`,
    );
  });
}

// upload-android.yml (#175): by hand, on main; the build job has no secret and the upload job runs no build.
const A = "upload-android.yml";
const SIGN_ENV = "        env:\n          ANDROID_UPLOAD_KEYSTORE_BASE64: ${{ secrets.ANDROID_UPLOAD_KEYSTORE_BASE64 }}\n          ANDROID_UPLOAD_KEYSTORE_PASSWORD: ${{ secrets.ANDROID_UPLOAD_KEYSTORE_PASSWORD }}\n";
const PLAY_ENV = "        env:\n          PLAY_SERVICE_ACCOUNT_JSON: ${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}\n";
const BUNDLE_RELEASE = '        run: JAVA_HOME="$JAVA_HOME_17_X64" bash ../.github/workflows/gradle-retry.sh ./gradlew --no-daemon bundleRelease';
const UPLOAD_JOBS_PROBLEM = /^upload-android\.yml: the jobs are not exactly the ones in test\/workflows\.ts/;
const T = "upload-android-test.yml";
const UPLOAD_TEST_JOBS_PROBLEM = /^upload-android-test\.yml: the jobs are not exactly the ones in test\/workflows\.ts/;
const SECRETS_PROBLEM = /^the lines with "secrets" in them are/;

const UPLOAD_ANDROID_CHANGES: Record<string, { changes: Change[]; problem: RegExp }> = {
  "250 upload-android.yml started by a push to main too": {
    changes: [replace(A, "on:\n  workflow_dispatch:\n", "on:\n  workflow_dispatch:\n  push:\n    branches:\n      - main\n")],
    problem: /^upload-android\.yml: not triggered by hand \(workflow_dispatch\) only/,
  },
  "251 upload-android.yml started by another workflow (workflow_run)": {
    changes: [replace(A, "on:\n  workflow_dispatch:\n", "on:\n  workflow_run:\n    workflows:\n      - deploy-test\n")],
    problem: /^upload-android\.yml: not triggered by hand \(workflow_dispatch\) only/,
  },
  "252 upload-android.yml taking more inputs from whoever starts it than the commit": {
    changes: [replace(A, "        type: string\n", "        type: string\n      track:\n        default: production\n")],
    problem: /^upload-android\.yml: not triggered by hand \(workflow_dispatch\) only/,
  },
  "253 the upload key given to the build job, where Gradle runs": {
    changes: [replace(A, `${BUNDLE_RELEASE}`, `${SIGN_ENV.replace("        env:\n", "")}${BUNDLE_RELEASE}`)],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "254 the build job in the environment app-test": {
    changes: [replace(A, "  build:\n    needs: tested\n    runs-on: ubuntu-24.04\n", "  build:\n    needs: tested\n    environment: app-test\n    runs-on: ubuntu-24.04\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "255 the upload job out of the environment app-test (its secrets would be the repository's, on any branch)": {
    changes: [replace(A, "    environment: app-test\n", "")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "256 the upload job building the app itself, with the keys in reach": {
    changes: [replace(A, "      - name: Sign the bundle with the upload key\n", "      - name: Build again\n        working-directory: android\n        run: ./gradlew bundleRelease\n      - name: Sign the bundle with the upload key\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "257 the upload key in the env of the upload to Google Play too": {
    changes: [replace(A, PLAY_ENV, `${PLAY_ENV}          ANDROID_UPLOAD_KEYSTORE_PASSWORD: \${{ secrets.ANDROID_UPLOAD_KEYSTORE_PASSWORD }}\n`)],
    problem: SECRETS_PROBLEM,
  },
  "258 the service account's key put into the command": {
    changes: [replace(A, 'run: bash .github/workflows/play-upload.sh tw.iamreal.app "$RUNNER_TEMP/signed/app-release.aab"', 'run: echo "${{ secrets.PLAY_SERVICE_ACCOUNT_JSON }}" > key.json && bash .github/workflows/play-upload.sh tw.iamreal.app "$RUNNER_TEMP/signed/app-release.aab"')],
    problem: SECRETS_PROBLEM,
  },
  "259 the build job's token given more than the workflow's": {
    changes: [replace(A, "  build:\n    needs: tested\n    runs-on: ubuntu-24.04\n", "  build:\n    needs: tested\n    permissions:\n      actions: write\n    runs-on: ubuntu-24.04\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "260 the upload job's token able to write the code": {
    changes: [replace(A, "    environment: app-test\n", "    environment: app-test\n    permissions:\n      contents: write\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "261 the build job not stopping off main": {
    changes: [replace(A, '      - name: Only from main\n        run: test "$GITHUB_REF" = refs/heads/main\n', "")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "262 an upload cancelled halfway by the next": {
    changes: [replace(A, "  group: upload-android\n  cancel-in-progress: false\n", "  group: upload-android\n  cancel-in-progress: true\n")],
    problem: /^upload-android\.yml: concurrency is not group upload-android/,
  },
  "263 a cache restored in the build job": {
    changes: [replace(A, "      - name: Rebuild and check the G2 and G3 circuit artifacts\n", "      - uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0\n        with:\n          path: ~/.gradle/caches\n          key: x\n      - name: Rebuild and check the G2 and G3 circuit artifacts\n")],
    problem: /^upload-android\.yml: line \d+: uses actions\/cache\/restore: this workflow may use no cache/,
  },
  "264 a step of the upload job continuing when signing fails": {
    changes: [replace(A, "      - name: Sign the bundle with the upload key\n", "      - name: Sign the bundle with the upload key\n        continue-on-error: true\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  // upload-android-test.yml (#483): the same two jobs, for the test app (ADR-0036).
  "265 the test app's upload building the production app": {
    changes: [replace(T, "./gradlew --no-daemon bundleTrial ", "./gradlew --no-daemon bundleRelease ")],
    problem: UPLOAD_TEST_JOBS_PROBLEM,
  },
  "266 the test app's bundle uploaded to the production app": {
    changes: [replace(T, 'play-upload.sh tw.iamreal.app.test "', 'play-upload.sh tw.iamreal.app "')],
    problem: UPLOAD_TEST_JOBS_PROBLEM,
  },
  "267 the test app's build numbers not above the production app's": {
    changes: [replace(T, '"$(date -u +%Y-%m-%dT%H:%M:%SZ)" 1000000 >>', '"$(date -u +%Y-%m-%dT%H:%M:%SZ)" 0 >>')],
    problem: UPLOAD_TEST_JOBS_PROBLEM,
  },
  "268 the test app's upload started by a push to main too": {
    changes: [replace(T, "on:\n  workflow_dispatch:\n", "on:\n  workflow_dispatch:\n  push:\n    branches:\n      - main\n")],
    problem: /^upload-android-test\.yml: not triggered by hand \(workflow_dispatch\) only/,
  },
  "269 the test app's upload key given to its build job, where Gradle runs": {
    changes: [replace(T, '        run: JAVA_HOME="$JAVA_HOME_17_X64" bash ../.github/workflows/gradle-retry.sh ./gradlew --no-daemon bundleTrial', `${SIGN_ENV.replace("        env:\n", "")}        run: JAVA_HOME="$JAVA_HOME_17_X64" bash ../.github/workflows/gradle-retry.sh ./gradlew --no-daemon bundleTrial`)],
    problem: UPLOAD_TEST_JOBS_PROBLEM,
  },
  "270 the upload's build running the wrapper without the retry of gradle-retry.sh": {
    changes: [replace(A, "bash ../.github/workflows/gradle-retry.sh ./gradlew --no-daemon bundleRelease", "./gradlew --no-daemon bundleRelease")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  // The commit the production app's upload builds (#641): one upload-android-test.yml uploaded the test app from.
  "271 upload-android.yml started without a commit": {
    changes: [replace(A, "        required: true\n", "        required: false\n")],
    problem: /^upload-android\.yml: not triggered by hand \(workflow_dispatch\) only/,
  },
  "272 upload-android.yml taking no commit, building main as it is now": {
    changes: [replace(A, "    inputs:\n      commit:\n        description: The commit of main to build, one that upload-android-test.yml uploaded the test app from\n        required: true\n        type: string\n", "")],
    problem: /^upload-android\.yml: not triggered by hand \(workflow_dispatch\) only/,
  },
  "273 the build job building main as it is now, not the tested commit": {
    changes: [replace(A, "          ref: ${{ needs.tested.outputs.commit }}\n", "")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "274 the build job building the commit as given, not the one the first job checked": {
    changes: [replace(A, "          ref: ${{ needs.tested.outputs.commit }}\n", "          ref: ${{ inputs.commit }}\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "275 the build not waiting for the commit to be checked": {
    changes: [replace(A, "  build:\n    needs: tested\n", "  build:\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "276 the commit put into the text of the command, where it could be a command": {
    changes: [replace(A, 'run: bash .github/workflows/tested-commit.sh upload-android-test.yml "$COMMIT"', 'run: bash .github/workflows/tested-commit.sh upload-android-test.yml "${{ inputs.commit }}"')],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "286 no commit in the title of an upload's run (#1771)": {
    changes: [replace(A, "run-name: upload-android ${{ inputs.commit }}\n", "")],
    problem: /^upload-android\.yml: run-name is not upload-android/,
  },
  "287 the title of an upload's run naming another commit (#1771)": {
    changes: [replace(A, "run-name: upload-android ${{ inputs.commit }}\n", "run-name: upload-android ${{ github.sha }}\n")],
    problem: /^upload-android\.yml: run-name is not upload-android/,
  },
  "277 the commit checked against the production app's own uploads": {
    changes: [replace(A, "tested-commit.sh upload-android-test.yml", "tested-commit.sh upload-android.yml")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "278 the first job's token able to start or cancel runs": {
    changes: [replace(A, "      actions: read\n", "      actions: write\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "279 the first job going on when the check fails": {
    changes: [replace(A, "        id: tested\n", "        id: tested\n        continue-on-error: true\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  // The full flow of both apps passed on the commit (#837).
  "281 upload-android.yml not checking the commit's full-flow status": {
    changes: [replace(A, FULL_FLOW_STEP, "")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "282 the first job's token able to write a status": {
    changes: [replace(A, "      statuses: read\n", "      statuses: write\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  "283 the test app's build not waiting for the full-flow status": {
    changes: [replace(T, FULL_FLOW_NEEDED, "  build:\n")],
    problem: UPLOAD_TEST_JOBS_PROBLEM,
  },
  "284 the test app's upload going on when the commit has no full-flow status": {
    changes: [replace(T, FULL_FLOW_TEST_RUN, FULL_FLOW_TEST_RUN.replace("\n", " || true\n"))],
    problem: UPLOAD_TEST_JOBS_PROBLEM,
  },
  "285 the test app's upload without the full-flow job": {
    changes: [replace(T, FULL_FLOW_NEEDED, "  build:\n"), replace(T, "  full-flow:\n", "  unused:\n")],
    problem: UPLOAD_TEST_JOBS_PROBLEM,
  },
  "280 the test app's upload built from a commit given by whoever starts it": {
    changes: [replace(T, "on:\n  workflow_dispatch:\n", "on:\n  workflow_dispatch:\n    inputs:\n      commit:\n        description: The commit of main to build, one that upload-android-test.yml uploaded the test app from\n        required: true\n        type: string\n")],
    problem: /^upload-android-test\.yml: not triggered by hand \(workflow_dispatch\) only/,
  },
};

for (const [name, { changes, problem }] of Object.entries(UPLOAD_ANDROID_CHANGES)) {
  test(`turned away: ${name}`, () => {
    const files = realFiles();
    for (const change of changes) change(files);
    const problems = workflowProblems(files);
    assert.ok(
      problems.some((p) => problem.test(p)),
      `no problem like ${problem}: ${JSON.stringify(problems)}`,
    );
  });
}

// What an upload signs is built from nothing (#838, ADR-0036): no workflow that uploads an app may
// restore a cache. Each file named upload-*.yml, a new one too, is tried, by the rules that hold
// whatever its jobs in test/workflows.ts say.
test("no workflow that uploads an app can restore a cache or tell cargo that the sources are old", () => {
  const uploads = Object.keys(realFiles()).filter((f) => f.startsWith("upload-"));
  for (const f of ["upload-android.yml", "upload-android-test.yml", "upload-ios.yml", "upload-ios-test.yml"]) assert.ok(uploads.includes(f), f);
  for (const f of uploads) {
    assert.equal(CACHE_MODE[f], undefined, `${f} is in CACHE_MODE`);
    assert.match(realFiles()[f]!, /^cache-mode: none$/m, f);
    assert.ok(!/\btouch\b/.test(realFiles()[f]!), `${f} changes the time of a file`);
    for (const cache of [TARGET, IOS_TARGET, cacheAt(C, "device-core/target/aarch64-linux-android")]) {
      const files = realFiles();
      files[f] = files[f]!.replace(AFTER_CHECKOUT, `${AFTER_CHECKOUT}${cacheStep("actions/cache/restore", cache)}`);
      assert.notEqual(files[f], realFiles()[f], `${f}: the step was put in`);
      assert.ok(workflowProblems(files).some((p) => p.startsWith(`${f}: line `) && p.endsWith("uses actions/cache/restore: this workflow may use no cache")), `${f}: ${cache.path}`);
    }
    const files = realFiles();
    files[f] = files[f]!.replace(/^cache-mode: none$/m, "cache-mode: read");
    assert.ok(workflowProblems(files).includes(`${f}: cache-mode is not none`), f);
  }
});

const isTargetCache = ({ path }: Cache): boolean => /^device-core\/target(?:\/|$)/.test(path);
const cacheInputs = (key: string): string[] => [...key.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
const targetCachePaths: Readonly<Record<string, string>> = {
  "device-core-target": "device-core/target",
  "android-target-host": "device-core/target/release",
  "android-target-aarch64-linux-android": "device-core/target/aarch64-linux-android",
  "android-target-x86_64-linux-android": "device-core/target/x86_64-linux-android",
  "ios-target": "device-core/target",
};
const androidTargetCaches = ["android-target-host", "android-target-aarch64-linux-android", "android-target-x86_64-linux-android"];
const cleanWorkspaceStep = "Clean workspace crates from the Rust target cache";

test("Rust target caches reuse dependencies across changes to crate sources (#1380)", () => {
  for (const file of Object.keys(CACHE_MODE)) {
    const targets = cachesOf(file).filter(isTargetCache);
    if (targets.length === 0) continue;
    for (const { key } of targets) {
      for (const input of cacheInputs(key)) {
        if (/^device-core\/(checks|prover)\//.test(input)) {
          assert.match(input, /^device-core\/(checks|prover)\/Cargo\.toml$/, `${file}: ${input} hashes workspace crate sources`);
        }
      }
    }
    for (const job of Object.keys(jobsOf(file))) {
      for (const { run } of stepsOf(file, job)) {
        assert.doesNotMatch(run ?? "", /\btouch\b/, `${file}: ${job} changes source timestamps`);
      }
    }
  }
});

test("the five Rust target cache keys identify their targets and hash dependency build inputs (#1380)", () => {
  const requiredInputs = {
    ".github/workflows/cache.yml": "build commands, target setup and Cargo flags",
    "device-core/Cargo.lock": "resolved dependencies",
    "device-core/rust-toolchain.toml": "the Rust toolchain version",
    "device-core/Cargo.toml": "the workspace release profile",
    "device-core/checks/Cargo.toml": "checks dependencies and their features",
    "device-core/prover/Cargo.toml": "prover dependencies and features",
  };
  const savedTargets: string[] = [];
  for (const file of Object.keys(CACHE_MODE)) {
    for (const { key, path } of cachesOf(file).filter(isTargetCache)) {
      const target = /^([a-z0-9_-]+)-\$\{\{ runner\.os \}\}-\$\{\{ runner\.arch \}\}-\$\{\{ hashFiles\(/.exec(key)?.[1];
      assert.ok(target, `${file}: the key for ${path} must identify the target, runner OS and architecture`);
      assert.equal(targetCachePaths[target], path, `${file}: ${target} is not the key for ${path}`);
      if (file === K) savedTargets.push(target);

      const inputs = cacheInputs(key);
      for (const [input, reason] of Object.entries(requiredInputs)) {
        assert.ok(inputs.includes(input), `${file}: ${target} must hash ${input} for ${reason}`);
      }
      if (target.startsWith("android-target-")) {
        assert.ok(inputs.includes("android/build-native.sh"), `${file}: ${target} must hash the Cargo target and feature flags`);
        assert.ok(inputs.includes("android/app/build.gradle.kts"), `${file}: ${target} must hash Gradle's ABI, NDK and feature settings`);
      }
      if (target === "ios-target") {
        assert.ok(inputs.includes("ios/build-core.sh"), `${file}: ${target} must hash the Cargo targets and feature flags`);
        assert.ok(inputs.includes("ios/Config/Shared.xcconfig"), `${file}: ${target} must hash the iOS deployment target`);
      }
    }
  }
  assert.deepEqual(savedTargets.sort(), Object.keys(targetCachePaths).sort());
});

test("each job restores its exact Rust target archives from the corresponding cache.yml jobs (#1380)", () => {
  const writers = {
    "cache-device-core": ["device-core-target"],
    "cache-android": androidTargetCaches,
    "cache-ios": ["ios-target"],
  };
  const saved = new Map<string, Cache>();
  for (const [job, targets] of Object.entries(writers)) {
    const caches = cachesIn(stepsOf(K, job)).filter(isTargetCache);
    assert.equal(caches.length, targets.length, `${K}: ${job} target caches`);
    for (const target of targets) {
      const cache = caches.find((c) => c.key.startsWith(`${target}-`));
      assert.ok(cache, `${K}: ${job} must save ${target}`);
      assert.equal(cache.path, targetCachePaths[target], `${K}: ${job} path for ${target}`);
      saved.set(target, cache);
    }
  }

  const readers: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
    [C]: {
      "device-core": ["device-core-target"],
      "android-apk": androidTargetCaches,
      "android-jvm": ["android-target-host"],
    },
    "android-flow.yml": { "build-app": androidTargetCaches },
    [I]: { "ios-tests": ["ios-target"], "ios-builds": ["ios-target"], "ios-card-proof-build": ["ios-target"] },
    [IOS_NIGHTLY_WORKFLOW]: { "ios-card-proof-build": ["ios-target"] },
  };
  for (const [file, mode] of Object.entries(CACHE_MODE)) {
    if (mode !== "read") continue;
    const expected = Object.entries(readers[file] ?? {}).map(([job, targets]) => [job, targets.map((target) => saved.get(target))]);
    const actual = Object.entries(jobsOf(file))
      .map(([job, definition]) => [job, cachesIn(definition.steps as Step[]).filter(isTargetCache)] as const)
      .filter(([, caches]) => caches.length > 0);
    assert.deepEqual(Object.fromEntries(actual), Object.fromEntries(expected), `${file}: target caches by job`);
  }
});

test("cache.yml cleans the workspace crates and vendored Spartan2 from all cached targets after building (#1380)", () => {
  const clean = "cargo clean --locked --release -p iamreal-device-checks -p iamreal-device-core -p spartan2";
  const cleanTargets = {
    "cache-device-core": [""],
    "cache-android": ["", " --target aarch64-linux-android --target x86_64-linux-android"],
    "cache-ios": ["", " --target aarch64-apple-ios --target aarch64-apple-ios-sim", " --target-dir target/test-issuers --target aarch64-apple-ios-sim"],
  };
  const targetWriters = Object.entries(jobsOf(K))
    .filter(([, definition]) => cachesIn(definition.steps as Step[]).some(isTargetCache))
    .map(([job]) => job);
  assert.deepEqual(targetWriters.sort(), Object.keys(cleanTargets).sort());
  for (const [job, targets] of Object.entries(cleanTargets)) {
    assert.deepEqual(stepsOf(K, job).at(-1), {
      name: cleanWorkspaceStep,
      if: BUILD_MISSING,
      "working-directory": "device-core",
      run: targets.map((args) => clean + args).join(" && "),
    }, `${K}: ${job} must clean every cached target as its last step`);
  }
});

/** The step of cache.yml that decides whether a job builds, and the condition of the steps after it (#2128). */
const BUILD_MISSING = "steps.missing.outputs.build == 'true'";

test("a job that fills caches builds unless every cache it saves is already there (#2128)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-cache-missing-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  type State = { outcome: string; outputs: Record<string, string> };
  /** Runs a job's conditions in order, and the real command of the step that decides. Every other step that runs succeeds. */
  const ran = (steps: readonly Step[], outputs: Readonly<Record<string, Record<string, string>>>, failed?: string): Step[] => {
    const states: Record<string, State> = {};
    const evaluate = (expression: string): unknown => {
      const js = expression.replace(/steps\.([\w-]+)\.(?:outputs\.([\w-]+)|outcome)/g, (_, id: string, output?: string) =>
        JSON.stringify((output === undefined ? states[id]?.outcome : states[id]?.outputs[output]) ?? ""));
      assert.match(js, /^(?:"[^"]*"|'[^']*'|[\s()!=&|]|always\(\))*$/, expression);
      return new Function("always", `return ${js}`)(() => true);
    };
    return steps.filter((step) => {
      const runs = step.if === undefined || Boolean(evaluate(step.if));
      if (step.id) states[step.id] = !runs ? { outcome: "skipped", outputs: {} }
        : step.id === failed ? { outcome: "failure", outputs: {} }
        : { outcome: "success", outputs: outputs[step.id] ?? {} };
      if (runs && step.id === "missing") {
        const output = join(dir, "output");
        writeFileSync(output, "");
        const env = Object.fromEntries(Object.entries(step.env as unknown as Record<string, string>)
          .map(([name, value]) => [name, String(evaluate(/^\$\{\{ (.*) \}\}$/.exec(value)![1]!))]));
        const result = spawnSync("bash", ["-e", "-c", step.run!], { env: { PATH: process.env.PATH ?? "", GITHUB_OUTPUT: output, ...env }, encoding: "utf8" });
        assert.equal(result.status, 0, result.stderr);
        states[step.id]!.outputs = Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").map((line) => line.split("=")));
      }
      return runs;
    });
  };
  const native = ["gmp-arm64-v8a", "witness-arm64-v8a", "gmp-x86_64", "witness-x86_64"];
  for (const [job, count] of [["cache-device-core", 2], ["cache-android", 10], ["cache-ios", 3]] as const) {
    const steps = stepsOf(K, job);
    const decision = steps.findIndex((step) => step.id === "missing");
    assert.ok(decision > 0, job);
    const saves = steps.filter((step) => step.uses?.startsWith("actions/cache@") || step.id?.startsWith("native-") && step.uses?.startsWith("actions/cache/restore@")).map((step) => step.id!);
    assert.equal(saves.length, count, `${job}: ${saves}`);
    const keys = { "native-keys": Object.fromEntries(native.map((group) => [group, `key-${group}`])) };
    const hits = (ids: readonly string[]) => ({ ...keys, ...Object.fromEntries(ids.map((id) => [id, { "cache-hit": "true" }])), "circuit-checkout": { clean: "true" } });
    const after = (given: Step[]): Step[] => given.filter((step) => steps.indexOf(step) > decision);
    const builds = (given: Step[]): boolean => after(given).some((step) => step.name === cleanWorkspaceStep);

    // Only the lines of the summary are left when nothing is missing.
    assert.deepEqual(after(ran(steps, hits(saves))).filter((step) => !step.run?.includes("cache-summary.py")), [], `${job}: every cache is there`);
    const unconditional = steps.map((step) => step.id === "missing" ? { ...step, run: 'echo "build=true" >> "$GITHUB_OUTPUT"' } : step);
    for (const missing of saves) {
      const given = hits(saves.filter((id) => id !== missing));
      const run = ran(steps, given);
      assert.ok(builds(run), `${job}: builds without ${missing}`);
      assert.equal(after(run).length, after(ran(unconditional, given)).length, `${job}: the whole build runs without ${missing}`);
    }
    if (job === "cache-android") {
      for (const id of ["native-keys", "native-gmp-arm64-v8a"]) assert.ok(builds(ran(steps, hits(saves), id)), `${id} failed`);
    }
    for (const step of steps.slice(decision + 1)) {
      if (step.run && /rebuild\.sh|build\.sh|cargo|gradlew|build-core/.test(step.run) && !step.run.startsWith(CIRCUIT_CACHE_SCRIPT)) {
        const fallback = step.run.endsWith(CIRCUIT_CACHE_REBUILD) ? ` && ${CIRCUIT_CACHE_FALLBACK}` : "";
        assert.equal(step.if, BUILD_MISSING + fallback, `${job}: ${step.name}`);
      }
    }
  }
});

test("a restored Rust target archive rebuilds an older checkout's tests and reuses dependencies (#1380)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "rust-target-cache-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const writer = join(dir, "writer");
  const reader = join(dir, "reader");
  const fixture = {
    "Cargo.toml": '[workspace]\nmembers = ["checks", "prover"]\nexclude = ["dependency", "spartan2"]\nresolver = "3"\n',
    "checks/Cargo.toml": '[package]\nname = "iamreal-device-checks"\nversion = "0.0.0"\nedition = "2024"\n[dependencies]\ncache-fixture-dependency = { path = "../dependency" }\n',
    "checks/src/lib.rs": '#[test]\nfn checkout_marker() { assert_eq!(cache_fixture_dependency::marker(), 1); }\n',
    "checks/tests/checkout-integration.rs": '#[test]\nfn integration_marker() {}\n',
    "spartan2/Cargo.toml": '[package]\nname = "spartan2"\nversion = "0.0.0"\nedition = "2024"\n',
    "spartan2/src/lib.rs": 'pub fn source_marker() {}\n',
    "prover/Cargo.toml": '[package]\nname = "iamreal-device-core"\nversion = "0.0.0"\nedition = "2024"\n[lib]\ncrate-type = ["staticlib", "rlib"]\n[dependencies]\nspartan2 = { path = "../spartan2" }\n',
    "prover/build.rs": 'fn main() { std::fs::write(std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("build-output"), "marker").unwrap(); }\n',
    "prover/src/lib.rs": 'pub fn marker() {}\n',
    "dependency/Cargo.toml": '[package]\nname = "cache-fixture-dependency"\nversion = "0.0.0"\nedition = "2024"\n',
    "dependency/src/lib.rs": 'pub fn marker() -> u8 { 1 }\n',
  };
  for (const [path, content] of Object.entries(fixture)) {
    const file = join(writer, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  const toolchain = /^channel = "([^"]+)"$/m.exec(readFileSync(join(REPO, "device-core/rust-toolchain.toml"), "utf8"))?.[1];
  assert.ok(toolchain, "device-core has a pinned Rust toolchain");
  const env = {
    ...process.env,
    RUSTUP_TOOLCHAIN: toolchain,
    CARGO_HOME: join(dir, "cargo-home"),
    CARGO_TARGET_DIR: "target",
    CARGO_BUILD_BUILD_DIR: "target",
    CARGO_NET_OFFLINE: "true",
    CARGO_INCREMENTAL: "1",
  };
  const cargo = (cwd: string, args: string[]) => spawnSync("cargo", args, { cwd, env, encoding: "utf8" });
  const output = (r: ReturnType<typeof cargo>): string => [r.error, r.stdout, r.stderr].join("\n");
  const lockedRelease = ["--locked", "--release"];

  let result = cargo(writer, ["generate-lockfile"]);
  assert.equal(result.status, 0, output(result));
  cpSync(writer, reader, { recursive: true, preserveTimestamps: true });
  const readerSource = join(reader, "checks/src/lib.rs");
  writeFileSync(readerSource, '#[test]\nfn checkout_marker() { assert_eq!(cache_fixture_dependency::marker(), 2, "from the reader checkout"); }\n');
  utimesSync(readerSource, 1_600_000_000, 1_600_000_000);

  result = cargo(writer, ["test", ...lockedRelease, "--workspace", "--no-run"]);
  assert.equal(result.status, 0, output(result));
  result = cargo(writer, ["build", ...lockedRelease, "-p", "iamreal-device-core", "--lib"]);
  assert.equal(result.status, 0, output(result));
  const target = join(writer, "target");
  assert.ok(existsSync(join(target, "release/libiamreal_device_core.a")), "the writer built a static library");
  const testDepInfo = filesUnder(join(target, "release/.fingerprint"))
    .find((file) => basename(dirname(file)).startsWith("iamreal-device-checks-") && basename(file).startsWith("dep-test-lib-"));
  assert.ok(testDepInfo, "the writer built the checks unit test");
  assert.ok(statSync(readerSource).mtimeMs < statSync(testDepInfo).mtimeMs);
  const clean = spawnSync("bash", ["-e", "-c", commandOf(K, "cache-device-core", cleanWorkspaceStep)], { cwd: writer, env, encoding: "utf8" });
  assert.equal(clean.status, 0, output(clean));
  assert.deepEqual(filesUnder(target).filter((file) => /iamreal[-_]device[-_](checks|core)|spartan2|checkout_integration/.test(relative(target, file))), []);

  cpSync(target, join(reader, "target"), { recursive: true, preserveTimestamps: true });
  result = cargo(reader, ["test", "-v", ...lockedRelease, "-p", "iamreal-device-checks", "--lib", "checkout_marker"]);
  assert.equal(result.status, 101, output(result));
  assert.match(output(result), /Compiling iamreal-device-checks/);
  assert.match(output(result), /Fresh cache-fixture-dependency/);
  assert.match(output(result), /from the reader checkout/);
});

test("every file the caches' keys hash is there: hashFiles would leave a misspelt one out of the key without a word", () => {
  const caches = Object.keys(CACHE_MODE).flatMap(cachesOf);
  assert.ok(caches.length > 0);
  for (const cache of caches) {
    // The Android native key step reads its inputs directly and skips a target on an I/O error.
    if (/^\$\{\{ steps\.native-keys\.outputs\.(gmp|witness)-(arm64-v8a|x86_64) \}\}$/.test(cache.key)) continue;
    const hashed = cacheInputs(cache.key);
    assert.ok(hashed.length > 0, cache.key);
    for (const f of hashed) {
      if (f.endsWith("/**")) assert.ok(readdirSync(join(REPO, f.slice(0, -3))).length > 0, `${f} matches nothing`);
      else assert.ok(existsSync(join(REPO, f)), `${f} is not in the repository`);
    }
  }
});

const restoresCache = (step: Step) => /^actions\/cache(?:\/restore)?@/.test(step.uses ?? "");

const timer = 'python3 -I "$RUNNER_TEMP/cache-summary.py"';
const startTimer = 'git show HEAD:.github/workflows/cache-summary.py > "$RUNNER_TEMP/cache-summary.py" && ' + timer;
const isReport = (step: Step) => step.run?.startsWith(timer + " ");

test("every restore is timed separately and reports its own action output (#1380)", () => {
  for (const file of Object.keys(CACHE_MODE)) {
    for (const [job, definition] of Object.entries(jobsOf(file))) {
      const steps = (definition.steps ?? []) as Step[];
      let clock: string | undefined;
      for (const [i, restore] of steps.entries()) {
        if (!restoresCache(restore)) continue;
        assert.ok(restore.id, `${file}/${job} needs a cache step id`);
        assert.equal(steps.filter(step => step.id === restore.id).length, 1);
        const previous = steps[i - 1]!;
        const report = steps[i + 1]!;
        assert.ok(previous.run === startTimer || isReport(previous), `${file}/${job}: start before ${restore.id}`);
        if (previous.run === startTimer) {
          clock = previous.id;
          assert.ok(clock);
        }
        assert.equal(report.run, `${timer} ${restore.id}`);
        assert.equal(report.if, `always() && steps.${clock}.outcome == 'success'`);
        assert.deepEqual(report.env, {
          RESTORE: "${{ toJSON(steps." + restore.id + ") }}",
          ...(restore.uses!.startsWith("actions/cache@") ? { KEY: (restore.with as unknown as Cache).key } : {}),
        });
      }
    }
  }
});

test("the cache summary distinguishes subsecond hits from misses, failures and skips (#1380)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "restore-time-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const summary = join(dir, "summary");
  const env = { PATH: process.env.PATH, RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: summary };
  const script = join(WORKFLOWS_DIR, "cache-summary.py");
  execFileSync("python3", ["-I", script], { env });
  for (const [outcome, outputs, key, expected] of [
    ["success", { "cache-hit": "true", "cache-primary-key": "font-key" }, "", /fonts.*hit.*\d+\.\d{3} s.*font-key/],
    ["success", { "cache-primary-key": "new-key" }, "", /fonts.*miss.*\d+\.\d{3} s.*new-key/],
    ["success", { "cache-hit": "true" }, "writer-key", /fonts.*hit.*writer-key/],
    ["failure", {}, "", /fonts.*failure/],
    ["skipped", {}, "", /fonts.*skipped.*n\/a/],
  ] as const) {
    execFileSync("python3", ["-I", script, "fonts"], { env: {
      ...env, KEY: key, RESTORE: JSON.stringify({ outcome, outputs }),
    } });
    assert.match(readFileSync(summary, "utf8").trimEnd().split("\n").at(-1)!, expected);
  }
});

test("every restored cache key matches a key saved by cache.yml", () => {
  const savedKeys = new Set(cachesOf(K).map((cache) => cache.key));
  for (const [file, mode] of Object.entries(CACHE_MODE)) {
    if (mode !== "read") continue;
    for (const { key } of cachesOf(file)) {
      assert.ok(savedKeys.has(key), `${file}: no cache.yml key matches ${key}`);
    }
  }
});

test("the Android parts share the writer's exact Gradle, registry and host target caches (#1379)", () => {
  const writer = stepsOf(K, "cache-android");
  assert.match(commandOf(K, "cache-android", "gradlew build"), /\.\/gradlew --no-daemon build$/);
  const stored = cachesIn(writer.filter((step) => step.uses?.startsWith("actions/cache@")));
  const shared = ["~/.cargo/registry", "~/.gradle/caches", "~/.gradle/wrapper", "device-core/target/release"];
  const targets = ["device-core/target/aarch64-linux-android", "device-core/target/x86_64-linux-android"];
  assert.deepEqual(stored.map((cache) => cache.path).sort(), [...shared, ...targets].sort());
  for (const [job, paths] of [
    ["android-apk", [...shared, ...targets]],
    ["android-jvm", shared],
  ] as const) {
    const restored = cachesIn(stepsOf(C, job)).filter((cache) => !cache.path.startsWith("${{ runner.temp }}") && cache.key !== GMP_SOURCE.key);
    assert.deepEqual(restored, stored.filter((cache) => paths.includes(cache.path)), job);
  }
});

test("only the Android build jobs use the native input caches, and only cache-android saves them (#1379)", () => {
  const cross = ["gmp-arm64-v8a", "gmp-x86_64", "witness-arm64-v8a", "witness-x86_64"];
  const consumers: Record<string, Record<string, string[]>> = {
    [C]: { "android-apk": cross },
    [F]: { "build-app": cross },
    [K]: { "cache-android": cross },
  };
  for (const [file, text] of Object.entries(realFiles())) {
    for (const [job, definition] of Object.entries(jobsIn(text))) {
      const groups = consumers[file]?.[job] ?? [];
      const writer = file === K && job === "cache-android";
      const steps = (definition.steps ?? []) as Step[];
      const cacheSteps = steps.filter((step) => {
        const cache = step.with as unknown as Cache | undefined;
        return Boolean(step.uses?.startsWith("actions/cache") &&
          (cache?.path?.includes("/android-native-") || cache?.key?.includes("steps.native-keys.outputs.")));
      });
      const restores = cacheSteps.filter((step) => step.uses?.startsWith("actions/cache/restore@"));
      const saves = cacheSteps.filter((step) => step.uses?.startsWith("actions/cache/save@"));
      assert.equal(restores.length, groups.length, `${file}/${job}: restores`);
      assert.equal(saves.length, writer ? groups.length : 0, `${file}/${job}: saves`);
      assert.equal(cacheSteps.length, restores.length + saves.length, `${file}/${job}: explicit cache actions`);
      for (const group of groups) {
        const key = "${{ steps.native-keys.outputs." + group + " }}";
        const restore = restores.find((step) => step.id === "native-" + group);
        assert.ok(restore, `${file}/${job}: restore ${group}`);
        assert.deepEqual(restore.with, { path: "${{ runner.temp }}/android-native-restore/" + group, key });
        assert.equal(Number(restore["timeout-minutes"]), 1);
        assert.equal(String(restore["continue-on-error"]), "true");
        assert.equal(restore.if, `steps.native-keys.outputs.${group} != ''`);
        if (writer) {
          const save = saves.find((step) => (step.with as unknown as Cache).key === key);
          assert.ok(save, group);
          // Actions includes the paths in the cache version as well as matching the key.
          assert.deepEqual(save.with, restore.with);
          const miss = `steps.native-keys.outputs.${group} != '' && steps.native-${group}.outcome == 'success' && steps.native-${group}.outputs.cache-hit != 'true'`;
          assert.equal(save.if, `${miss} && steps.native-archives.outputs.${group} == 'true'`);
          const build = steps.find((step) => step.name === "gradlew build");
          const env = build?.env as unknown as Record<string, string> | undefined;
          assert.equal(env?.["MISS_" + group.toUpperCase().replaceAll("-", "_")], "${{ " + miss + " }}");
        }
      }
      const readEnv = "IAMREAL_ANDROID_NATIVE_INPUTS";
      const writeEnv = "IAMREAL_ANDROID_NATIVE_CACHE_STAGE";
      const envOf = (step: Step): Record<string, string> => (step.env ?? {}) as unknown as Record<string, string>;
      const readers = steps.filter((step) => Object.hasOwn(envOf(step), readEnv));
      const writers = steps.filter((step) => Object.hasOwn(envOf(step), writeEnv));
      assert.equal(readers.length, groups.length ? 1 : 0, `${file}/${job}: build using verified inputs`);
      assert.equal(writers.length, writer ? 1 : 0, `${file}/${job}: stage native inputs`);
      if (groups.length) {
        const keys = steps.find((step) => step.id === "native-keys");
        assert.equal(keys?.run, 'python3 android/native-cache.py keys "$ANDROID_HOME/ndk/29.0.14206865"');
        const checkoutGuard = steps.find((step) => step.id === "circuit-checkout");
        assert.ok(keys && checkoutGuard);
        for (const restore of [...restores, ...steps.filter(isCircuitArchive)]) {
          assert.ok(steps.indexOf(keys) < steps.indexOf(restore));
          assert.ok(steps.indexOf(restore) < steps.indexOf(checkoutGuard));
        }
        const prepare = steps.find((step) => step.id === "native-inputs");
        assert.ok(prepare);
        assert.equal(prepare.if, "steps.circuit-checkout.outputs.clean == 'true'");
        assert.equal(String(prepare["continue-on-error"]), "true");
        assert.ok(steps.indexOf(prepare) < steps.indexOf(readers[0]!));
        assert.equal(envOf(readers[0]!)[readEnv], "${{ steps.native-inputs.outcome == 'success' && steps.native-inputs.outputs.directory || '' }}");
        assert.deepEqual(envOf(prepare), Object.fromEntries(groups.map((group) => [
          "HIT_" + group.toUpperCase().replaceAll("-", "_"),
          "${{ steps.native-" + group + ".outcome == 'success' && steps.native-" + group + ".outputs.cache-hit == 'true' }}",
        ])));
      }
    }
    if (!consumers[file]) assert.doesNotMatch(text, /IAMREAL_ANDROID_NATIVE_(INPUTS|CACHE_STAGE)|IAMREAL_PREBUILT_(GMP_DIR|WITNESS)/, file);
  }
});

test("Android native keys follow the build inputs, independent of workflow edits (#1658)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-android-native-keys-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const workflows = ["checks.yml", "android-flow.yml", "cache.yml", "gradle-retry.sh"]
    .map((name) => `.github/workflows/${name}`);
  const inputs = [
    "android/native-cache.py", "android/build-native.sh", "android/app/build.gradle.kts",
    "android/install-ci-host-deps.sh", "circuits/sha256.sh", "circuits/card-proof/witness-cpp.sha256",
    "device-core/prover/native", ...workflows,
  ];
  for (const input of inputs) {
    const destination = join(dir, input);
    mkdirSync(dirname(destination), { recursive: true });
    cpSync(join(REPO, input), destination, { recursive: true });
  }
  mkdirSync(join(dir, "ndk"));
  writeFileSync(join(dir, "ndk/source.properties"), "Pkg.Revision = 29.0.14206865\n");
  const output = join(dir, "output");
  const keys = () => {
    writeFileSync(output, "");
    execFileSync("python3", ["android/native-cache.py", "keys", "ndk"], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: output } });
    return Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").map((line) => line.split("=", 2)));
  };
  const before = keys();
  assert.deepEqual(Object.keys(before), ["gmp-arm64-v8a", "witness-arm64-v8a", "gmp-x86_64", "witness-x86_64"]);
  for (const input of workflows) {
    writeFileSync(join(dir, input), "# Unrelated CI change\n", { flag: "a" });
    assert.deepEqual(keys(), before, input);
  }
  for (const input of ["android/build-native.sh", "android/app/build.gradle.kts", "android/install-ci-host-deps.sh",
    "ndk/source.properties", "device-core/prover/native/build-gmp.sh"]) {
    const file = join(dir, input);
    const original = readFileSync(file, "utf8");
    writeFileSync(file, original + "\n# Changed build environment\n");
    const changed = keys();
    assert.deepEqual(Object.keys(changed), Object.keys(before));
    for (const group of Object.keys(before)) {
      assert.notEqual(changed[group], before[group], `${input} must invalidate ${group}`);
    }
    writeFileSync(file, original);
  }
  writeFileSync(join(dir, "device-core/prover/native/calcwit.hpp"), "// A local header found before the generated one.\n");
  const after = keys();
  for (const abi of ["arm64-v8a", "x86_64"]) {
    assert.equal(after[`gmp-${abi}`], before[`gmp-${abi}`]);
    assert.notEqual(after[`witness-${abi}`], before[`witness-${abi}`]);
  }
});

test("Android native cache builds isolate the environment and bypass the cache for explicit flags (#1379, #1658)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-android-native-env-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = "android/build-native.sh";
  const ndk = join(dir, "ndk");
  const host = process.platform === "darwin" ? "darwin-x86_64" : "linux-x86_64";
  const llvm = join(ndk, "toolchains/llvm/prebuilt", host, "bin");
  const prepared = join(dir, "prepared");
  const write = (path: string, contents: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents, { mode: 0o755 });
  };
  write(join(dir, script), readFileSync(join(REPO, script), "utf8"));
  write(join(dir, "device-core/prover/native/build.sh"), [
    "#!/bin/sh",
    "set -eu",
    'printf "GMP source: %s\\n" "${GMP_SOURCE_ARCHIVE-unset}"',
    'printf "Inherited: %s\\n" "${CI_PROBE-unset}"',
    'printf "GMP input: %s\\n" "${IAMREAL_PREBUILT_GMP_DIR:-}"',
    'printf "Witness input: %s\\n" "${IAMREAL_PREBUILT_WITNESS:-}"',
    'mkdir "$2"',
    "",
  ].join("\n"));
  write(join(dir, "bin/cargo"), [
    "#!/bin/sh",
    'printf "Cargo tools: %s,%s,%s,%s\\n" "${CC-unset}" "${CXX-unset}" "${AR-unset}" "${RANLIB-unset}"',
    "",
  ].join("\n"));
  write(join(dir, "bin/python3"), "#!/bin/sh\nprintf 'Staged inputs\\n'\n");
  for (const name of ["aarch64-linux-android29-clang", "aarch64-linux-android29-clang++"]) {
    write(join(llvm, name), "#!/bin/sh\nexit 0\n");
  }
  mkdirSync(join(prepared, "arm64-v8a/gmp"), { recursive: true });
  write(join(prepared, "arm64-v8a/witness/libiamreal_witness.a"), "witness archive");
  const run = (env: Record<string, string>) => execFileSync("sh", [script, "arm64-v8a", "29", "output"], {
    cwd: dir,
    encoding: "utf8",
    env: { PATH: join(dir, "bin") + ":" + (process.env.PATH ?? ""), ANDROID_NDK_ROOT: ndk, CI_PROBE: "outer", ...env },
  });
  const cold = run({});
  assert.match(cold, /^Inherited: outer$/m);
  assert.match(cold, /^GMP input: $/m);
  assert.match(cold, /^Witness input: $/m);
  assert.match(cold, /^Cargo tools: unset,unset,unset,unset$/m);
  const cacheEnv = { IAMREAL_ANDROID_NATIVE_INPUTS: prepared, IAMREAL_ANDROID_NATIVE_CACHE_STAGE: join(dir, "stage") };
  const writer = run({ IAMREAL_ANDROID_NATIVE_CACHE_STAGE: join(dir, "stage"), GMP_SOURCE_ARCHIVE: "local.tar.xz" });
  assert.match(writer, /^GMP source: local.tar.xz$/m);
  assert.match(writer, /^Inherited: unset$/m);
  assert.match(writer, /^Staged inputs$/m);
  const warm = run(cacheEnv);
  assert.match(warm, /^Inherited: unset$/m);
  assert.ok(warm.includes(`GMP input: ${join(prepared, "arm64-v8a/gmp")}`));
  assert.ok(warm.includes(`Witness input: ${join(prepared, "arm64-v8a/witness/libiamreal_witness.a")}`));
  assert.match(warm, /^Staged inputs$/m);
  for (const CFLAGS of ["-O0", ""]) {
    const output = run({ ...cacheEnv, CFLAGS });
    assert.match(output, /bypassing the native cache because CFLAGS is set/);
    assert.match(output, /^Inherited: outer$/m);
    assert.match(output, /^GMP input: $/m);
    assert.match(output, /^Witness input: $/m);
    assert.doesNotMatch(output, /^Staged inputs$/m);
  }
});

test("verified Android native inputs survive an independent cache miss or bad archive (#1379)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-android-native-cache-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const helper = "android/native-cache.py";
  const cache = join(dir, "restore");
  const staging = join(dir, "stage");
  const build = join(dir, "build");
  const circuits = join(dir, "circuits");
  const output = join(dir, "output");
  const write = (path: string, contents: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  };
  const source = "2048/card_proof_rs2048_cpp/fr.cpp";
  const generated = "the checked witness source\n";
  write(join(dir, helper), readFileSync(join(REPO, helper), "utf8"));
  write(join(dir, "circuits/card-proof/witness-cpp.sha256"), `${createHash("sha256").update(generated).digest("hex")}  ${source}\n`);
  write(join(circuits, source), generated);
  write(join(build, "gmp/install/include/gmp.h"), "gmp header");
  write(join(build, "gmp/install/lib/libgmp.a"), "gmp archive");
  write(join(build, "libiamreal_witness.a"), "witness archive");
  const stage = (gmp: boolean, witness: boolean) => execFileSync("python3", [helper, "stage", staging, "arm64-v8a", build, circuits], {
    cwd: dir, env: { ...process.env, MISS_GMP_ARM64_V8A: String(gmp), MISS_WITNESS_ARM64_V8A: String(witness) },
  });
  stage(true, true);
  execFileSync("python3", [helper, "publish", staging, cache], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: output } });
  assert.deepEqual(readFileSync(output, "utf8").trim().split("\n"), ["gmp-arm64-v8a=true", "witness-arm64-v8a=true"]);
  stage(true, false);
  assert.deepEqual(readdirSync(staging), ["gmp-arm64-v8a"]);
  writeFileSync(output, "");
  execFileSync("python3", [helper, "publish", staging, cache], { cwd: dir, env: { ...process.env, GITHUB_OUTPUT: output } });
  assert.equal(readFileSync(output, "utf8"), "");
  const prepare = (gmp: boolean, witness: boolean) => {
    writeFileSync(output, "");
    execFileSync("python3", [helper, "prepare", cache, circuits], {
      cwd: dir,
      env: {
        PATH: process.env.PATH ?? "",
        GITHUB_OUTPUT: output,
        HIT_GMP_ARM64_V8A: String(gmp),
        HIT_WITNESS_ARM64_V8A: String(witness),
      },
    });
    return join(readFileSync(output, "utf8").trim().replace(/^directory=/, ""), "arm64-v8a");
  };
  const hit = prepare(true, true);
  const gmp = "gmp/lib/libgmp.a";
  const witness = "witness/libiamreal_witness.a";
  assert.equal(readFileSync(join(hit, gmp), "utf8"), "gmp archive");
  assert.equal(statSync(join(hit, gmp)).mode & 0o777, 0o444);
  assert.equal(readFileSync(join(hit, witness), "utf8"), "witness archive");
  assert.equal(statSync(join(hit, witness)).mode & 0o777, 0o444);
  assert.ok(!existsSync(join(prepare(false, true), gmp)));
  writeFileSync(join(cache, "witness-arm64-v8a/libiamreal_witness.a"), "corruption");
  const bad = prepare(true, true);
  assert.ok(existsSync(join(bad, gmp)));
  assert.ok(!existsSync(join(bad, witness)));
  writeFileSync(join(cache, "witness-arm64-v8a/libiamreal_witness.a"), "witness archive");
  writeFileSync(join(circuits, source), "different witness input");
  const different = prepare(true, true);
  assert.ok(existsSync(join(different, gmp)));
  assert.ok(!existsSync(join(different, witness)));
});

const BROWSER_PAGES = "needs.changes.outputs.pages == 'true'";
const CIRCUIT_CACHE_FALLBACK = "steps.circuit-artifacts.outcome != 'success'";
const CIRCUIT_CACHE_SCRIPT = "python3 circuits/card-proof/artifact-cache.py";
const CIRCUIT_CACHE_DIR = '"$RUNNER_TEMP/circuit-artifact-cache"';
const CIRCUIT_BUILD = '"$RUNNER_TEMP/card-proof"';
const CIRCUIT_CACHE_CLEANUP = `if [ -d ${CIRCUIT_CACHE_DIR} ] && [ ! -L ${CIRCUIT_CACHE_DIR} ]; then chmod -R u+w ${CIRCUIT_CACHE_DIR} || true; fi; rm -rf -- ${CIRCUIT_CACHE_DIR} || true`;
const CIRCUIT_CACHE_REBUILD = `${CIRCUIT_CACHE_CLEANUP}; circuits/card-proof/rebuild.sh ${CIRCUIT_BUILD}`;
const CLEAN_CIRCUIT_CHECKOUT = "steps.circuit-checkout.outputs.clean == 'true'";
const circuitCacheHit = (group: string): string =>
  `steps.circuit-${group}.outcome == 'success' && steps.circuit-${group}.outputs.cache-hit == 'true'`;
const isCircuitArchive = (step: Step): boolean => {
  const cache = step.with as unknown as Cache | undefined;
  return Boolean(step.uses?.startsWith("actions/cache") &&
    (cache?.key?.startsWith("circuit-artifacts-") || cache?.path?.includes("/circuit-artifact-cache")));
};

test("only the circuit artifact consumers restore exact Linux x64 archives from cache.yml (#1379)", () => {
  const writer = "cache-circuit-artifacts";
  const groups = ["pk", "vk", "witness"];
  const consumers: Record<string, Record<string, string[]>> = {
    [C]: {
      "go-tests": ["vk"], "go-worker": groups,
      "android-apk": ["pk", "witness"], "android-jvm": ["pk", "witness"], "device-core": groups,
    },
    [B]: { "browser-tests": groups },
    [F]: { "build-app": groups },
    [I]: { "ios-circuits": ["pk", "witness"], "ios-card-proof-verify": ["vk"] },
    [K]: { "cache-device-core": groups, "cache-android": ["pk", "witness"] },
  };
  const inputs = [
    "circuits/card-proof/**",
    "circuits/sha256.sh",
    "spec/vectors/poseidon7-t3.txt",
    "spec/vectors/poseidon7-t4.txt",
    "spec/proof-verification.md",
    "device-core/rust-toolchain.toml",
    "spec/vectors/circuit-inputs.json",
    "spec/vectors/revocation-tree-poseidon7.json",
    "spec/vectors/scoped-id.json",
    "spec/vectors/circuit-inputs-circom.json",
    "web/scripts/build-wasm.sh",
  ];
  const saved = new Map<string, Cache>();
  const workflows = realFiles();
  for (const file of [K, ...WORKFLOW_FILES.filter((name) => name !== K)]) {
    const mode = file === K ? "write" : "read";
    for (const [job, definition] of Object.entries(jobsIn(workflows[file]!))) {
      const steps = (definition.steps ?? []) as Step[];
      const isWriter = file === K && job === writer;
      const readGroups = isWriter ? groups : consumers[file]?.[job] ?? [];
      const writes = isWriter ? groups : [];
      const archives = steps.filter(isCircuitArchive);
      assert.equal(archives.length, readGroups.length + writes.length, `${file}: ${job} archive count`);
      const install = steps.filter((step) => step.run?.startsWith(CIRCUIT_CACHE_SCRIPT + " install "));
      if (readGroups.length === 0) {
        assert.equal(install.length, 0, `${file}: ${job} does not use the cache`);
        continue;
      }
      assert.match(workflows[file]!, new RegExp(`^cache-mode: ${mode}$`, "m"));
      assert.equal(definition["runs-on"], "ubuntu-24.04");
      const node = steps.find((step) => step.uses?.startsWith("actions/setup-node@"))?.with as unknown as Record<string, string>;
      for (const [index, group] of [...readGroups, ...writes].entries()) {
        const step = archives[index]!;
        const saving = index >= readGroups.length;
        const action = saving ? "actions/cache/save" : "actions/cache/restore";
        assert.equal(step.uses, `${action}@${ACTIONS[action]!.sha}`);
        assert.equal(step["continue-on-error"], "true");
        const cache = step.with as unknown as Cache;
        assert.deepEqual(Object.keys(cache).sort(), ["key", "path"]);
        assert.equal(cache.path, "${{ runner.temp }}/circuit-artifact-cache/" + group);
        assert.ok(cache.key.startsWith(`circuit-artifacts-v1-${group}-ubuntu-24.04-Linux-X64-node${node["node-version"]}-`));
        assert.deepEqual(cacheInputs(cache.key), inputs);
        if (saving) {
          assert.equal(step.if, `steps.stage-${group}.outcome == 'success'`);
          saved.set(group, cache);
        } else {
          assert.equal(step.id, `circuit-${group}`);
          assert.equal(step["timeout-minutes"], "5");
          if (!isWriter) assert.deepEqual(cache, saved.get(group));
        }
      }
      const checkout = steps.find((step) => step.id === "circuit-checkout")!;
      assert.match(checkout.run!, /git status --porcelain --untracked-files=no/);
      assert.match(checkout.run!, /git restore --source=HEAD --staged --worktree/);
      const selection = file === B ? BROWSER_PAGES : file === K && !isWriter ? BUILD_MISSING : undefined;
      assert.equal(checkout.if, selection);
      const restores = archives.slice(0, readGroups.length);
      assert.ok(restores.every((step) => steps.indexOf(step) < steps.indexOf(checkout)));
      if (isWriter) {
        assert.equal(install.length, 0);
        const inspect = steps.find((step) => step.id === "missing")!;
        assert.equal(inspect.if, CLEAN_CIRCUIT_CHECKOUT);
        assert.ok(steps.indexOf(inspect) > steps.indexOf(checkout));
        for (const group of groups) {
          const restore = archives.find((step) => step.id === `circuit-${group}`)!;
          assert.deepEqual(restore.with, saved.get(group));
          const env = inspect.env as unknown as Record<string, string>;
          assert.equal(env[`${group.toUpperCase()}_HIT`], `\${{ ${circuitCacheHit(group)} }}`);
          assert.equal(env[`${group.toUpperCase()}_KEY`], `\${{ steps.circuit-${group}.outputs.cache-primary-key }}`);
          const stage = steps.find((step) => step.id === `stage-${group}`)!;
          assert.equal(stage.run, `${CIRCUIT_CACHE_SCRIPT} stage ${CIRCUIT_CACHE_DIR} ${group} ${CIRCUIT_BUILD}`);
          assert.equal(stage.if, `steps.missing.outputs.${group} == 'true'`);
        }
        const cleanup = steps.findIndex((step) => step.run === CIRCUIT_CACHE_CLEANUP);
        const prerequisites = steps.findIndex((step) => step.name === "Install the circuit build prerequisites");
        // The vk archive also holds the keys of the table's earlier rows, which only this entry point builds.
        const rebuild = steps.filter((step) => step.run === `verifier/spartan-verify/rebuild-keys.sh ${CIRCUIT_BUILD}`);
        assert.equal((steps[0]!.with as unknown as Record<string, string>)["fetch-depth"], "0");
        assert.ok(cleanup > steps.indexOf(inspect) && cleanup < prerequisites);
        assert.equal(rebuild.length, 1);
        assert.equal(rebuild[0]!.if, "steps.circuit-checkout.outputs.clean != 'true' || steps.missing.outputs.rebuild == 'true'");
        assert.equal(steps[cleanup]!.if, rebuild[0]!.if);
        continue;
      }
      assert.equal(install.length, 1);
      assert.equal(install[0]!.id, "circuit-artifacts");
      assert.equal(install[0]!["continue-on-error"], "true");
      assert.ok(steps.indexOf(install[0]!) > steps.indexOf(checkout));
      const selected = (condition: string) => selection ? `${selection} && ${condition}` : condition;
      assert.equal(install[0]!.if, selected([CLEAN_CIRCUIT_CHECKOUT, ...readGroups.map(circuitCacheHit)].join(" && ")));
      assert.equal(install[0]!.run, `${CIRCUIT_CACHE_SCRIPT} install ${CIRCUIT_CACHE_DIR} ${CIRCUIT_BUILD} ${readGroups.join(" ")}`);
      const rebuild = file === C && job.startsWith("go-")
        ? `${CIRCUIT_CACHE_CLEANUP}; verifier/spartan-verify/rebuild-keys.sh ${CIRCUIT_BUILD}`
        : CIRCUIT_CACHE_REBUILD + (file === I ? " --artifacts-only" : "");
      const fallback = steps[steps.indexOf(install[0]!) + 1]!;
      assert.equal(fallback.if, selected(CIRCUIT_CACHE_FALLBACK));
      assert.equal(fallback.run, rebuild);
      assert.equal(fallback["continue-on-error"], undefined);
      if (file === K) {
        assert.equal(definition.needs, writer);
        assert.equal(definition.if, "${{ !cancelled() }}");
      }
    }
    for (const consumer of Object.keys(consumers[file] ?? {})) assert.ok(jobsOf(file)[consumer], consumer);
  }
  assert.equal(saved.size, groups.length);
  const steps = stepsOf(CIRCUITS_WORKFLOW, "circuits");
  const rebuilt = steps.findIndex((step) => step.run === `circuits/card-proof/rebuild.sh ${CIRCUIT_BUILD}`);
  const checked = steps[rebuilt + 1]!;
  assert.ok(rebuilt >= 0);
  assert.equal(checked.run, 'sha256sum --check "$GITHUB_WORKSPACE/circuits/card-proof/witness-cpp.sha256"');
  assert.equal(checked["working-directory"], "${{ runner.temp }}/card-proof");
  assert.equal(checked.if, undefined);
  assert.equal(checked["continue-on-error"], undefined);
});

test("the C++ witness checksum list covers exactly both generations' six source files (#1379)", () => {
  const paths = readFileSync(join(REPO, "circuits/card-proof/witness-cpp.sha256"), "utf8")
    .split("\n").filter((line) => line.trim()).map((line) => {
      const entry = /^[a-f0-9]{64}  (\S+)$/.exec(line);
      assert.ok(entry, line);
      return entry[1]!;
    });
  const expected = ["2048", "4096"].flatMap((bits) =>
    ["calcwit.cpp", "calcwit.hpp", `card_proof_rs${bits}.cpp`, "circom.hpp", "fr.cpp", "fr.hpp"]
      .map((file) => `${bits}/card_proof_rs${bits}_cpp/${file}`));
  assert.deepEqual(paths.sort(), expected.sort());
});

test("a circuit archive is used only when every requested file is present and verified (#1379)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-circuit-cache-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cache = join(dir, "cache");
  const build = join(dir, "rebuilt");
  const output = join(dir, "input");
  const checkout = join(dir, "checkout");
  const helper = "circuits/card-proof/artifact-cache.py";
  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  // The helper and the reader of the circuit table it imports.
  for (const file of [helper, "circuits/card-proof/circuit_table.py"]) write(join(checkout, file), readFileSync(join(REPO, file), "utf8"));
  const manifest = ["2048", "4096"].map((bits) => {
    const bytes = `rebuilt PK ${bits}\n`;
    write(join(build, bits, "proving.key"), bytes);
    return `${createHash("sha256").update(bytes).digest("hex")}  card_proof_rs${bits}.proving.key`;
  });
  write(join(checkout, "circuits/card-proof/artifacts.sha256"), manifest.join("\n  \n") + "\n");
  write(join(build, "tools/not-an-artifact"), "only part of the full rebuild");
  const run = (...args: string[]) => spawnSync("python3", [helper, ...args], { cwd: checkout, encoding: "utf8" });
  const install = () => run("install", cache, output, "pk");
  const miss = install();
  assert.equal(miss.status, 1);
  assert.ok(!existsSync(output));
  const staged = run("stage", cache, "pk", build);
  assert.equal(staged.status, 0, staged.stderr);
  assert.deepEqual(readdirSync(join(cache, "pk")).sort(), ["2048", "4096"]);
  const key = join(cache, "pk/2048/proving.key");
  const genuine = readFileSync(key, "utf8");
  writeFileSync(key, "corrupted key");
  assert.match(install().stderr, /proving\.key: got [a-f0-9]+, expected/);
  assert.ok(!existsSync(output));
  rmSync(key);
  assert.match(install().stderr, /missing 2048\/proving\.key/);
  symlinkSync(join(cache, "pk/4096/proving.key"), key);
  assert.match(install().stderr, /unexpected path or file type: .*proving\.key/);
  rmSync(key);
  writeFileSync(key, genuine);
  const extra = join(cache, "pk/extra");
  writeFileSync(extra, "extra");
  assert.match(install().stderr, /unexpected path or file type: .*extra/);
  assert.ok(!existsSync(output));
  rmSync(extra);
  const hit = install();
  assert.equal(hit.status, 0, hit.stderr);
  assert.equal(readFileSync(join(output, "2048/proving.key"), "utf8"), genuine);
  assert.equal(statSync(join(output, "2048/proving.key")).mode & 0o777, 0o444);
});

test("both proofs-only entry points reject a same-size corrupt witness before preparing tools (#1379)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-proofs-only-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const checkout = join(dir, "checkout");
  const output = join(dir, "card-proof");
  const circuits = "circuits/card-proof";
  const entries = [`${circuits}/rebuild.sh`, "verifier/spartan-verify/rebuild-keys.sh"];
  const write = (path: string, bytes: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  };
  for (const file of [...entries, `${circuits}/artifact-cache.py`, `${circuits}/circuit_table.py`]) {
    write(join(checkout, file), readFileSync(join(REPO, file), "utf8"));
    chmodSync(join(checkout, file), 0o755);
  }
  write(join(checkout, circuits, "toolchain.py"), 'import sys\nprint("toolchain", *sys.argv[2:])\nsys.exit(78)\n');
  const fresh = "valid fixture\n";
  const changed = "wrong fixture\n";
  assert.equal(Buffer.byteLength(changed), Buffer.byteLength(fresh));
  const digest = createHash("sha256").update(fresh).digest("hex");
  const files = ["2048", "4096"].map((bits) => {
    const name = `card_proof_rs${bits}`;
    const cpp = ["calcwit.cpp", "calcwit.hpp", "circom.hpp", "fr.cpp", "fr.hpp", `${name}.cpp`]
      .map((file) => `${bits}/${name}_cpp/${file}`);
    for (const file of [...cpp, `${bits}/${name}_cpp/${name}.dat`, `${bits}/${name}_js/${name}.wasm`,
      `${bits}/${name}_js/witness_calculator.js`, `${bits}/proving.key`, `${bits}/verifying.key`]) {
      write(join(output, file), fresh);
    }
    // An earlier row of the same issuer comes first: the checkout's key is the last row's.
    const vkRow = (key: string, row = name): string => `| \`${row}\` | ${bits === "2048" ? "`G2` | 23" : "`G3` | 40"} | 100 | \`${key}\` | \`${"0".repeat(40)}\` |`;
    // The earlier row's key is kept by digest, as the vk archive installs it.
    const earlier = `earlier ${bits}\n`;
    const earlierDigest = createHash("sha256").update(earlier).digest("hex");
    write(join(output, "vk", `${earlierDigest}.vk`), earlier);
    const vk = `${vkRow(earlierDigest)}\n${vkRow(digest, `${name}_v2`)}`;
    return { cpp, vk, artifacts: ["dat", "wasm", "proving.key"].map((suffix) => `${name}.${suffix}`) };
  });
  const manifest = (paths: string[]) => paths.map((file) => `${digest}  ${file}`).join("\n") + "\n";
  write(join(checkout, circuits, "artifacts.sha256"), manifest(files.flatMap((f) => f.artifacts)));
  write(join(checkout, circuits, "witness-cpp.sha256"), manifest(files.flatMap((f) => f.cpp)));
  write(join(checkout, "spec/proof-verification.md"), files.map((f) => f.vk).join("\n") + "\n");
  write(join(checkout, "web/scripts/build-wasm.sh"), `calculator_sha256=${digest}\n`);

  const wrapper = join(output, "2048/card_proof_rs2048_js/witness_calculator.js");
  write(wrapper, changed);
  for (const entry of entries) {
    const rejected = spawnSync("sh", [entry, output, "--proofs-only"], { cwd: checkout, encoding: "utf8" });
    assert.match(rejected.stderr, /witness_calculator\.js: got [a-f0-9]+, expected/);
    assert.equal(rejected.status, 78);
    assert.equal(rejected.stdout, "");
  }
  const step = commandOf(C, "go-worker", "Generate and verify fresh proofs from the cached circuit artifacts");
  const runStep = () => spawnSync("bash", ["-e", "-c", step], {
    cwd: checkout, encoding: "utf8", env: { ...process.env, RUNNER_TEMP: dir },
  });
  write(wrapper, fresh);
  const toolchainFailure = runStep();
  assert.equal(toolchainFailure.status, 1, toolchainFailure.stderr);
  assert.equal(toolchainFailure.stdout.trim(), "toolchain --zkid-only");
  assert.ok(existsSync(wrapper));
  write(wrapper, changed);
  const fallback = runStep();
  assert.match(fallback.stderr, /witness_calculator\.js: got [a-f0-9]+, expected/);
  assert.equal(fallback.status, 78, "the cold toolchain failure must propagate");
  assert.equal(fallback.stdout.trim(), "toolchain");
  assert.ok(!existsSync(wrapper));
});

test("the iOS check requires the circuit inputs, ordinary tests, builds and proof jobs (#1377)", (t) => {
  const jobs = jobsOf(I);
  const required = { CIRCUITS: "ios-circuits", TESTS: "ios-tests", BUILDS: "ios-builds", PROOF_BUILD: "ios-card-proof-build", CARD_PROOF: "ios-card-proof", PROOF_VERIFICATION: "ios-card-proof-verify" };
  assert.deepEqual(jobs.ios!.needs, Object.values(required));
  assert.equal(jobs.ios!.if, "always() && github.event.pull_request.draft != true");
  const [report, aggregate] = stepsOf(I, "ios");
  assert.ok(report && aggregate);
  assert.deepEqual(report.env, IOS_PROOF_RESULTS);
  assert.deepEqual(aggregate.env, {
    CIRCUITS: "${{ needs.ios-circuits.result }}",
    TESTS: "${{ needs.ios-tests.result }}",
    BUILDS: "${{ needs.ios-builds.result }}",
    PROOF_BUILD: "${{ needs.ios-card-proof-build.result }}",
    ...IOS_PROOF_RESULTS,
  });
  const success = Object.fromEntries(Object.keys(required).map(key => [key, "success"]));
  const result = (values: Record<string, string>) =>
    spawnSync("bash", ["-e", "-c", aggregate.run as string], { env: { PATH: process.env.PATH ?? "", ...values } }).status;
  assert.equal(result(success), 0);
  for (const [key, id] of Object.entries(required)) {
    assert.ok(jobs[id], `${id} must be defined`);
    if (id !== "ios-card-proof-verify") assert.equal(jobs[id]!.if, id === "ios-card-proof-build" ? "github.event.pull_request.draft != true" : undefined, `${id} must run when its prerequisites pass`);
    for (const state of ["failure", "cancelled", "skipped", ""]) {
      assert.notEqual(result({ ...success, [key]: state }), 0, `${id}: ${state || "missing"}`);
    }
  }
  const dir = mkdtempSync(join(tmpdir(), "ios-proof-summary-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const summary = join(dir, "summary.md");
  const states = { CARD_PROOF: "success", PROOF_VERIFICATION: "success" };
  const reportResult = (values: Record<string, string>) => {
    writeFileSync(summary, "");
    const run = spawnSync("bash", ["-e", "-c", report.run as string], { env: {
      PATH: process.env.PATH ?? "", GITHUB_STEP_SUMMARY: summary, ...values,
    } });
    assert.equal(run.status, 0);
    return readFileSync(summary, "utf8");
  };
  assert.equal(reportResult(states), "ios-card-proof success / ios-card-proof-verify success\n");
  for (const key of Object.keys(states)) {
    for (const status of ["failure", "cancelled", "skipped"]) {
      const values = { ...states, [key]: status };
      assert.equal(reportResult(values), `ios-card-proof ${values.CARD_PROOF} / ios-card-proof-verify ${values.PROOF_VERIFICATION}\n`);
    }
  }
  assert.equal(jobs["ios-card-proof"]!.strategy, undefined);
  assert.equal(jobs["ios-card-proof"]!["continue-on-error"], undefined);
  assert.equal(jobs["ios-card-proof-verify"]!["continue-on-error"], undefined);
  assert.equal(jobs["ios-card-proof-verify"]!.strategy, undefined);
  assert.equal(jobs["ios-card-proof-verify"]!.if, "always() && (needs.ios-card-proof.result == 'success' || needs.ios-card-proof.result == 'failure')");
});

for (const [file, mode, kinds, proofTest, feedback] of [
  [I, "first-record", "first", "testAFirstRecordIsAccepted", false],
  [IOS_NIGHTLY_WORKFLOW, "full", "first,refresh,refresh,refresh,switch,first,withdraw,switch,withdraw", "testACardDeclaresComesAgainSwitchesAndWithdraws", true],
] as const) test(`${file} runs and re-verifies the ${mode} iOS proof flow`, () => {
  const steps = stepsOf(file, "ios-card-proof");
  const build = stepsOf(file, "ios-card-proof-build");
  const verify = stepsOf(file, "ios-card-proof-verify");
  const tests = steps.find((step) => step.run?.includes(`CardProofTests/${proofTest}`));
  const feedbackTest = "-only-testing:IamrealAppTests/FeedbackTests/testAFeedbackReachesTheBackEndAsShown";
  assert.ok(tests, "the card proof flow has a simulator test step");
  assert.equal(tests.if, undefined);
  assert.deepEqual(steps.filter((step) => step.run?.includes(feedbackTest)), feedback ? [tests] : [], "feedback runs with the full card proof flow");
  for (const name of ["Install pnpm", "Install the packages", "Restore the simulator test products on this runner"]) {
    const step = steps.find((candidate) => candidate.name === name);
    assert.ok(step, name);
    assert.equal(step.if, undefined);
    assert.ok(steps.indexOf(step) < steps.indexOf(tests), name);
  }
  assert.ok(verify.some((step) => step.uses?.startsWith("actions/setup-go@") && step.if === undefined));
  assert.ok(verify.some((step) => step.run?.includes(`web/test/verify-ios-proofs.ts "$RUNNER_TEMP/ios-evidence" 1 ${mode} `)), "Linux verifies the recorded frames and published log");
  assert.ok(!steps.some((step) => step.run?.includes("spartan-verify") || step.uses?.startsWith("actions/setup-go@")));
  assert.equal(jobsOf(file)["ios-card-proof-verify"]!.needs, "ios-card-proof");
  assert.equal(jobsOf(file)["ios-card-proof-verify"]!["runs-on"], "ubuntu-24.04");
  assert.equal(jobsOf(file)["ios-card-proof-verify"]!.env, undefined, "the verifier's runner paths are step variables");
  assert.equal(jobsOf(file)["ios-card-proof"]!.needs, "ios-card-proof-build");
  assert.equal(tests["working-directory"], "web");
  const flow = 'python3 ../ios/test-runner-memory.py "$IAMREAL_IOS_PROOF_ARTIFACT/runner-memory.jsonl" node --experimental-strip-types test/app-backend.ts';
  assert.ok(tests.run!.startsWith(`${flow} ${kinds} -- xcodebuild test-without-building -xctestrun `));
  assert.deepEqual(tests.run!.match(/-only-testing:\S+/g), [
    `-only-testing:IamrealAppTests/CardProofTests/${proofTest}`,
    ...(feedback ? [feedbackTest] : []),
  ]);
  assert.doesNotMatch(tests.run!, /-skip-testing/);
  const memory = steps.find((step) => (step.with as unknown as { name?: string })?.name === "ios-proof-1");
  assert.ok(memory, "the runner memory trace has an artifact step");
  assert.ok(memory.uses?.startsWith("actions/upload-artifact@"), "the runner memory trace is uploaded");
  assert.equal(memory.if, "always()");
  assert.ok(build.some((step) => step.run?.endsWith("build build-for-testing")), "the builder produces the test bundle");
  assert.ok(build.some((step) => step.run?.includes("--bin iamreal-crl-root")), "the builder produces the macOS tree builder");
  const masks = steps.find((step) => step.run?.includes("ios/test-proof-randomness.mjs"));
  assert.ok(masks, "the G2 and G3 mask checks run in the proof job");
  assert.equal(masks.if, undefined);
  const quiet = steps.filter((step) => step.run?.includes("quiet-simulator.sh"));
  assert.deepEqual(quiet, [{ name: "Boot the simulator without its background work", run: 'ios/quiet-simulator.sh "iPhone 17"' }]);
  assert.ok(steps.indexOf(quiet[0]!) < steps.indexOf(masks), "the simulator is quiet before its first test (#2068)");
  assert.match(masks.run!, /^python3 ios\/test-runner-memory\.py "\$IAMREAL_IOS_PROOF_ARTIFACT\/mask-runner-memory\.jsonl" node ios\/test-proof-randomness\.mjs .* "\$RUNNER_TEMP"$/);
  const crash = steps.find((step) => step.name === "What Xcode and macOS wrote about the failure");
  assert.equal(crash?.if, "failure()");
  assert.equal(crash.run, 'bash ios/test-simulator-diagnostics.sh "$RUNNER_TEMP"');
  const diagnostics = readFileSync(join(REPO, "ios/test-simulator-diagnostics.sh"), "utf8");
  for (const evidence of ["ios-mask-*.xcresult", "ios-flow*.xcresult", "CoreSimulatorService*.ips", "launchd_sim*.ips", "IamrealApp*.ips", "JetsamEvent*.ips"]) {
    assert.ok(diagnostics.includes(evidence), evidence);
  }
});

const circuitId = "${{ needs.ios-circuits.outputs.artifact-id }}";
const circuitTransfer = [
  {
    name: "Require the circuit artifact ID",
    env: { CIRCUIT_ID: circuitId },
    run: '[[ "$CIRCUIT_ID" =~ ^[0-9]+$ ]]',
  },
  {
    uses: "actions/download-artifact@" + ACTIONS["actions/download-artifact"]!.sha,
    with: { "artifact-ids": circuitId, "merge-multiple": "true", path: "${{ runner.temp }}/ios-circuits" },
  },
  {
    name: "Verify and install the circuit inputs for build-core.sh",
    run: 'mkdir -p ios/build/core && python3 circuits/card-proof/artifact-cache.py install "$RUNNER_TEMP/ios-circuits" ios/build/core/circuit pk witness',
  },
];

test("three iOS builds verify the same run's portable inputs before compiling for their own SDK (#1379)", () => {
  const inputs = jobsOf(I)["ios-circuits"]!;
  assert.equal(inputs.needs, CHANGES_JOB);
  assert.equal(inputs.if, undefined);
  assert.equal(inputs["continue-on-error"], undefined);
  assert.deepEqual(inputs.outputs, { "artifact-id": "${{ steps.publish.outputs.artifact-id }}" });
  assert.deepEqual(stepsOf(I, "ios-circuits").slice(-2), [
    {
      name: "Stage only the verified proving keys and witness files",
      run: 'for group in pk witness; do python3 circuits/card-proof/artifact-cache.py stage "$RUNNER_TEMP/ios-circuits" "$group" "$RUNNER_TEMP/card-proof" || exit 1; done',
    },
    {
      uses: "actions/upload-artifact@" + ACTIONS["actions/upload-artifact"]!.sha,
      id: "publish",
      with: {
        name: "ios-circuits-${{ inputs.candidate || github.sha }}-${{ github.run_attempt }}",
        path: "${{ runner.temp }}/ios-circuits",
        "if-no-files-found": "error",
        "retention-days": "7",
      },
    },
  ]);
  for (const job of ["ios-tests", "ios-builds", "ios-card-proof-build"]) {
    const steps = stepsOf(I, job);
    const build = steps.findIndex(step => step.run === "./build-core.sh simulator");
    assert.ok(build >= circuitTransfer.length);
    assert.deepEqual(steps.slice(build - circuitTransfer.length, build), circuitTransfer);
    const core = steps[build];
    assert.ok(core, `${job} builds the simulator's core`);
    assert.equal(jobsOf(I)[job]!["runs-on"], "xcode-27");
    assert.equal(core["working-directory"], "ios");
    assert.equal(core["continue-on-error"], undefined);
    assert.equal(core.if, undefined);
  }
  assert.deepEqual(stepsOf(I, "ios-builds").filter(step => step.run === "./build-core.sh device"), [
    { name: "Build device-core/ for the iPhone", "working-directory": "ios", run: "./build-core.sh device", env: { GMP_SOURCE_CACHE: GMP_SOURCE.path } },
  ]);
});

test("the iOS check still runs the regular simulator tests and uploads screenshots", () => {
  const suite = stepsOf(I, "ios-tests");
  const simulatorTests = suite.find((step) => step.run?.startsWith("xcodebuild ") && step.run.endsWith("build test"));
  assert.ok(simulatorTests, "the usual simulator suite runs separately");
  assert.equal(simulatorTests.if, undefined);
  const screenshots = suite.find((step) => (step.with as unknown as { name?: string })?.name === "screens-ios");
  assert.ok(screenshots, "the regular suite uploads its screenshots");
  assert.equal(screenshots.if, undefined);

  const { on } = readYaml(realFiles()[I]!) as { on: Record<string, { paths: string[] }> };
  for (const path of ["worker/src/api.ts", "protocol/src/families.ts", "ios/App/Backend.swift", "device-core/Cargo.lock"]) {
    assert.ok(matchesPaths(on.pull_request!.paths, path), path);
  }
});

test("the nightly iOS proof jobs use the same build, runners, evidence and native verifier as the PR jobs", () => {
  for (const [job, definition] of Object.entries(jobsOf(IOS_NIGHTLY_WORKFLOW))) {
    const withoutFlowSelection = (source: Job): Job => ({
      ...source,
      steps: (source.steps as Step[]).filter(step =>
        !step.run?.includes("test/app-backend.ts") && !step.run?.includes("web/test/verify-ios-proofs.ts") &&
        // The nightly run's reverse test of check-app.sh (#1789), checked with the others of #1084.
        !step.run?.startsWith("./check-app-test.sh ") &&
        !(job === "ios-card-proof-verify" &&
          (step.run === startTimer || isReport(step) || isCircuitArchive(step) || step.id === "circuit-artifacts" || step.id === "circuit-checkout")))
        .map((step) => {
          if (job !== "ios-card-proof-verify" || step.if !== CIRCUIT_CACHE_FALLBACK) return step;
          const { if: _condition, ...rebuild } = step;
          return { ...rebuild, run: rebuild.run!.slice(CIRCUIT_CACHE_CLEANUP.length + 2) };
        }),
    });
    const pr = withoutFlowSelection(jobsOf(I)[job]!);
    // Nightly always builds its own event SHA. Only the callable check can pin S.
    const steps = pr.steps as Job[];
    const at = steps.findIndex(step => String(step.uses).startsWith("actions/checkout@"));
    assert.ok(at >= 0);
    assert.equal(steps[at + 1]!.name, "Verify the candidate checkout");
    steps.splice(at + 1, 1);
    const options = steps[at]!.with as Job;
    assert.equal(options.ref, "${{ inputs.candidate }}");
    delete options.ref;
    if (job === "ios-card-proof-build") {
      assert.equal(pr.needs, "ios-circuits");
      delete pr.needs;
      const steps = pr.steps as Step[];
      const build = steps.findIndex(step => step.run === "./build-core.sh simulator");
      assert.deepEqual(steps.splice(build - circuitTransfer.length, circuitTransfer.length), circuitTransfer);
      assert.equal(definition.if, undefined);
      assert.equal(pr.if, "github.event.pull_request.draft != true");
      delete pr.if;
    }
    assert.deepEqual(withoutFlowSelection(definition), pr);
  }
});

test("only the iOS reverse tests are skipped by path (#1084)", () => {
  const jobs = jobsOf(I);
  assert.deepEqual(jobs["ios-tests"]!.needs, [CHANGES_JOB, "ios-circuits"]);
  assert.deepEqual(jobs["ios-builds"]!.needs, [CHANGES_JOB, "ios-circuits"]);
  const tests = stepsOf(I, "ios-tests");
  const builds = stepsOf(I, "ios-builds");
  const reverseSteps = [...tests, ...builds, ...stepsOf(I, "ios-card-proof")]
    .filter(s => !isReport(s) && s.name !== "Verify the candidate checkout")
    .filter((s) => (s.with as unknown as { name?: string })?.name !== "ios-proof-1" || s.if !== "always()")
    .filter((s) => s.if !== undefined && s.if !== "failure()" && s.if !== "${{ false }}");
  assert.deepEqual(reverseSteps.map((s) => [s.if, s.run]), [
    ["needs.changes.outputs.reverse-tests != 'false'", "./check-app-test.sh build/Build/Products/Debug-iphonesimulator/IamrealApp.app"],
    // On main only check-app-test.sh follows the paths; the archive tests always run there (#1789).
    ["needs.changes.outputs.reverse-tests != 'false' || inputs.candidate != ''", "./check-archive-test.sh build/IamrealApp.xcarchive 2026.1.1 1"],
    ["needs.changes.outputs.reverse-tests != 'false' || inputs.candidate != ''", "./check-archive-test.sh --test-app build/IamrealApp-test.xcarchive 2026.1.1 1000001"],
  ]);
  // The nightly run runs check-app-test.sh on the Debug app it restored, whatever changed, after the flow:
  // its failure does not skip the flow, and the Linux job still verifies the flow's evidence (#1789).
  const nightly = stepsOf(IOS_NIGHTLY_WORKFLOW, "ios-card-proof");
  const flow = nightly.findIndex((s) => s.name === "Run the full card proof flow with the local Worker");
  const reverse = nightly.findIndex((s) => s.run === "./check-app-test.sh build/Build/Products/Debug-iphonesimulator/IamrealApp.app");
  assert.ok(flow >= 0 && reverse === flow + 1, "the nightly proof job runs check-app-test.sh right after the flow");
  assert.equal(jobsOf(IOS_NIGHTLY_WORKFLOW)["ios-card-proof-verify"]!.if, "always() && (needs.ios-card-proof.result == 'success' || needs.ios-card-proof.result == 'failure')");
  assert.deepEqual(nightly[reverse], { name: "check-app.sh turns away what it should", "working-directory": "ios", run: "./check-app-test.sh build/Build/Products/Debug-iphonesimulator/IamrealApp.app" });
  const always = builds.filter((s) => s.if === undefined).map((s) => s.run ?? "");
  assert.equal(always.filter((r) => /^xcodebuild .* -configuration Release build$/.test(r)).length, 1);
  assert.deepEqual(always.filter((r) => r.startsWith("./archive.sh ")).map((r) => r.includes("--test-app")), [false, true]);
  assert.match(readFileSync(join(REPO, "ios/archive.sh"), "utf8"), /^"\$here\/check-archive\.sh" /m);
  assert.equal((jobs[CHANGES_JOB]!.env as Job).EVENT_NAME, "${{ inputs.candidate && 'candidate-by-path' || github.event_name }}");
  assert.equal((jobs[CHANGES_JOB]!.env as Job).BASE_SHA, "${{ github.event.pull_request.base.sha || github.event.before }}");
  assert.equal((jobs[CHANGES_JOB]!.env as Job).HEAD_SHA, "${{ github.event.pull_request.head.sha || inputs.candidate }}");
  assert.deepEqual(jobs[CHANGES_JOB]!.outputs, { [IOS_REVERSE_TESTS]: "${{ steps.paths.outputs.reverse-tests }}" });

  // Written out, not read from the list: what the ticket names.
  assert.deepEqual(
    [...IOS_REVERSE_TESTS_PATHS],
    [
      "ios/check-app.sh",
      "ios/check-app-test.sh",
      "ios/check-proving-key.py",
      "ios/check-archive.sh",
      "ios/check-archive-test.sh",
      "ios/archive.sh",
      "ios/Config/**",
      "ios/IamrealApp.xcodeproj/**",
      "ios/App/PrivacyInfo.xcprivacy",
      "ios/App/Bridge.h",
      "ios/Tests/Bridge.h",
      "device-core/prover/src/lib.rs",
      "device-core/include/iamreal_device_core_testing.h",
      ".github/workflows/checks-ios.yml",
      ".github/workflows/changed-paths.sh",
      "worker/test/workflows.ts",
      "worker/test/workflows.test.ts",
    ],
  );
  for (const p of IOS_REVERSE_TESTS_PATHS) {
    assert.match(p, /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*(\/\*\*)?$/, p);
    const path = join(REPO, p.replace(/\/\*\*$/, ""));
    assert.ok(existsSync(path), `${p} is not in the repository`);
    assert.equal(statSync(path).isDirectory(), p.endsWith("/**"), `${p}: a directory is written with /**, a file without`);
  }
  // Every file of ios/ and of device-core/ in the list is one whose change runs the workflow.
  for (const p of IOS_REVERSE_TESTS_PATHS.filter((x) => x.startsWith("ios/") || x.startsWith("device-core/") || x.endsWith("checks-ios.yml"))) assert.ok(matchesPaths(IOS_PATHS, p.replace(/\*\*$/, "x")), p);
});

test("the reader reads the part of YAML the workflows are written in, values as written", () => {
  const doc = readYaml(realFiles()[C]!) as Record<string, Yaml>;
  const { workflow_call, ...native } = doc.on as Job;
  assert.ok(workflow_call);
  assert.deepEqual(native, { pull_request: null, merge_group: { types: ["checks_requested"] } });
  assert.equal(Object.keys(doc.jobs as object)[0], CHANGES_JOB);
  const browserDoc = readYaml(realFiles()[B]!) as Record<string, Yaml>;
  // `paths`: a list of strings under pull_request, each as written (`**` is no special character in YAML here).
  const paths = (browserDoc.on as Record<string, Record<string, Yaml>>).pull_request!.paths as string[];
  assert.equal(paths[0], "web/**");
  assert.equal(paths.at(-1), ".github/workflows/checks-browser.yml");
  const iosDoc = readYaml(realFiles()[I]!) as Record<string, Yaml>;
  assert.deepEqual((iosDoc.on as Record<string, Record<string, Yaml>>).pull_request!.paths, [...IOS_PATHS]);
  const circuitsDoc = readYaml(realFiles()[CIRCUITS_WORKFLOW]!) as Record<string, Yaml>;
  assert.deepEqual((circuitsDoc.on as Record<string, Record<string, Yaml>>).pull_request!.paths, [...CIRCUITS_PATHS]);
  const browser = (browserDoc.jobs as Record<string, Record<string, Yaml>>).browser!;
  assert.deepEqual(browser.env, { CHROME: "/usr/bin/google-chrome" });
  assert.ok((browser.steps as Record<string, Yaml>[]).some((s) => s.run === '"$CHROME" --version'));
  assert.deepEqual(readYaml("a: 'it''s # not a comment' # a comment\nb:\n  - x\n  - y: z\n    w: v\n"), { a: "it's # not a comment", b: ["x", { y: "z", w: "v" }] });
});

test("card-proof tool preparation retries a dropped Git transfer but stops on a missing revision (#1409)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-toolchain-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = join(dir, "git");
  const pin = "81b26d0c899ceb5e2435714c1b6804e2bc5e0c50";
  writeFileSync(git, `#!/bin/sh
if [ "$1" = init ]; then
  mkdir "$3"
  exit
fi
target=$2
shift 2
printf '%s\\n' "$*" >> "$CALLS"
case "$1" in
  fetch)
    count=$(wc -l < "$CALLS")
    case "$FAILURE" in
      missing)
        printf '%s\\n' 'fatal: remote error: upload-pack: not our ref ${pin}' >&2
        exit 128 ;;
      timeout|recover)
        if [ "$FAILURE" = timeout ] || [ "$count" -lt 3 ]; then
          printf '%s\\n' 'error: RPC failed; curl 56 Recv failure: Operation timed out' 'fatal: early EOF' >&2
          exit 128
        fi ;;
    esac ;;
  checkout) [ "$FAILURE" != checkout ] || exit 128 ;;
  apply) printf 'package = []\\n' > "$target/Cargo.lock" ;;
esac
`, { mode: 0o755 });

  const run = (failure: string) => {
    const calls = join(dir, `${failure}.log`);
    const result = spawnSync("python3", [
      "-c", "import runpy, sys, time; time.sleep = lambda seconds: print(seconds, flush=True); sys.argv.pop(0); runpy.run_path(sys.argv[0], run_name='__main__')",
      join(REPO, "circuits/card-proof/toolchain.py"), join(dir, failure), "--zkid-only",
    ], { encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}`, CALLS: calls, FAILURE: failure } });
    return { ...result, calls: readFileSync(calls, "utf8").trim().split("\n") };
  };
  const fetch = `fetch --quiet --depth=1 https://github.com/ethereum/zkID.git ${pin}`;
  const checkout = `checkout --quiet --detach ${pin}`;
  const recovered = run("recover");
  assert.equal(recovered.status, 0, recovered.stderr);
  assert.equal(recovered.stdout.trim(), "5\n10");
  assert.deepEqual(recovered.calls.slice(0, 4), [fetch, fetch, fetch, checkout]);
  assert.match(recovered.calls[4] ?? "", /^apply --unidiff-zero .*zkid-lock\.patch$/);

  for (const [failure, calls, sleeps] of [
    ["timeout", [fetch, fetch, fetch], "5\n10"],
    ["missing", [fetch], ""],
    ["checkout", [fetch, checkout], ""],
  ] as const) {
    const result = run(failure);
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout.trim(), sleeps);
    assert.deepEqual(result.calls, calls);
  }
});

test("card-proof tool preparation retries interrupted HTTP reads only (#1409)", () => {
  const result = spawnSync("python3", ["-c", `
import http.client
import io
import runpy
import ssl
import sys
import time
import urllib.error
import urllib.request
from unittest.mock import Mock

fetch = runpy.run_path(sys.argv[1])["fetch"]
url = "https://example.invalid/input"
for failure, attempts, delays in [
    (http.client.IncompleteRead(b"partial"), 3, [5, 10]),
    (http.client.RemoteDisconnected("peer closed"), 3, [5, 10]),
    (urllib.error.HTTPError(url, 503, "unavailable", None, None), 3, [5, 10]),
    (urllib.error.HTTPError(url, 404, "missing", None, None), 1, []),
    (urllib.error.URLError(ssl.SSLCertVerificationError("untrusted")), 1, []),
]:
    sleeps = []
    time.sleep = sleeps.append
    urllib.request.urlopen = Mock(side_effect=[failure, failure, io.BytesIO(b"complete")])
    if attempts == 3:
        assert fetch(url) == b"complete"
    else:
        try:
            fetch(url)
        except type(failure):
            pass
        else:
            raise AssertionError("permanent failure was swallowed")
    assert urllib.request.urlopen.call_count == attempts
    assert sleeps == delays
`, join(REPO, "circuits/card-proof/toolchain.py")], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

const FONT_STEP = "Install a typeface with Chinese, for the screens";

test("the browser jobs restore the same pinned font package that main caches (#998)", () => {
  const path = "${{ runner.temp }}/browser-fonts";
  const writer = jobsOf("cache.yml")["cache-browser-fonts"];
  assert.ok(writer, "main has a job to cache the font package");
  const [saved] = (writer.steps as Record<string, Yaml>[]).filter((step) => String(step.uses).startsWith("actions/cache@"));
  assert.ok(saved);
  assert.deepEqual(saved.with, { path, key: "browser-fonts-ubuntu-24.04-${{ hashFiles('.github/workflows/browser-fonts.sh') }}" });
  assert.equal(commandOf("cache.yml", "cache-browser-fonts", "Download the verified Chinese typeface package"), `bash ${FONT_SCRIPT} download`);
  assert.ok(BROWSER_PATHS.includes(FONT_SCRIPT));
  for (const [job, mode, nextStep] of [
    ["browser-tests", "install", "The tests of this part, one after the other"],
    ["browser", "install-for-screens", "The screens of design/screens/README.md, with the ones the tests above took"],
  ] as const) {
    const steps = jobsOf(B)[job]!.steps as Record<string, Yaml>[];
    const restore = steps.findIndex((step) => String(step.uses).startsWith("actions/cache/restore@"));
    const install = steps.findIndex((step) => step.name === FONT_STEP);
    assert.ok(restore >= 0 && restore < install && install < steps.findIndex((step) => step.name === nextStep), job);
    assert.deepEqual(steps[restore]!.with, saved.with, job);
    assert.equal(steps[install]!.run, `bash ${FONT_SCRIPT} ${mode}`, job);
    assert.equal(steps[install]!["continue-on-error"], undefined, job);
    assert.equal(steps[install]!.if, undefined, job);
  }
});

test("device-core checks and cache install the same pinned Ubuntu packages as Android (#1409)", () => {
  for (const [file, job] of [[C, "device-core"], ["cache.yml", "cache-device-core"]] as const) {
    assert.equal(commandOf(file, job, "Install m4 and zlib for the host witness and key loader"),
      "sh android/install-ci-host-deps.sh");
  }
  assert.ok(matchesPaths(CHECK_PATHS["device-core"]!, "android/install-ci-host-deps.sh"));
  assert.ok(!readdirSync(WORKFLOWS_DIR).some((file) =>
    /apt-get\s+update/.test(readFileSync(join(WORKFLOWS_DIR, file), "utf8"))));
});

test("browser fonts use the official archive only on a miss and are verified before install (#998)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-browser-fonts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const cache = join(dir, "browser-fonts");
  const archive = join(cache, "fonts-noto-cjk.deb");
  const url = "https://archive.ubuntu.com/ubuntu/pool/main/f/fonts-noto-cjk/fonts-noto-cjk_20230817+repack1-3_all.deb";
  const checksum = "7d64b985f6fe128c99eae5610d5c047338e572bdcfb2bb09736be01b824a7f6c";
  for (const [name, body] of Object.entries({
    sudo: 'exec "$@"',
    sleep: 'echo "sleep $*"',
    "apt-get": 'echo "unexpected apt-get $*"\nexit 99',
    curl: `while [ "$1" != --output ]; do shift; done
out=$2
shift 2
echo "curl $*" >&3
[ "$*" = "${url}" ] || exit 99
case "$DOWNLOAD" in
  fail) exit 28 ;;
  missing) printf 404; exit 22 ;;
esac
printf '%s' "$DOWNLOAD" > "$out"`,
    sha256sum: `echo verify
[ "$*" = "--check --strict" ] || exit 1
read -r hash file
[ "$hash" = "${checksum}" ] && [ "$(cat "$file")" = authentic ]`,
    dpkg: 'echo "dpkg $1"\n[ "$#" = 2 ] && [ "$1" = --install ] && [ "$(cat "$2")" = authentic ]',
  })) writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });

  const install = commandOf(B, "browser-tests", FONT_STEP);
  const download = commandOf("cache.yml", "cache-browser-fonts", "Download the verified Chinese typeface package");
  const run = (cmd: string, result = "authentic") => spawnSync("bash", ["-e", "-c", `exec 3>&1; ${cmd}`], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}`, RUNNER_TEMP: dir, DOWNLOAD: result },
  });
  const commands = (r: ReturnType<typeof run>) => r.stdout.trim().split("\n").filter((line) => !line.startsWith("::"));

  const warm = run(download);
  assert.equal(warm.status, 0, warm.stderr);
  assert.deepEqual(commands(warm), [`curl ${url}`, "verify"]);
  assert.equal(readFileSync(archive, "utf8"), "authentic");

  const hit = run(install, "fail");
  assert.equal(hit.status, 0, hit.stderr);
  assert.deepEqual(commands(hit), ["verify", "dpkg --install"]);

  writeFileSync(archive, "corrupt");
  const corrupt = run(install);
  assert.notEqual(corrupt.status, 0);
  assert.deepEqual(commands(corrupt), ["verify"]);
  assert.match(corrupt.stdout, /SHA-256.*Browser tests did not start/);
  const corruptForScreens = run(commandOf(B, "browser", FONT_STEP));
  assert.notEqual(corruptForScreens.status, 0);
  assert.deepEqual(commands(corruptForScreens), ["verify"]);
  assert.match(corruptForScreens.stdout, /SHA-256.*Screenshot generation did not start/);

  rmSync(archive);
  const miss = run(install);
  assert.equal(miss.status, 0, miss.stderr);
  assert.deepEqual(commands(miss), [`curl ${url}`, "verify", "dpkg --install"]);

  rmSync(archive);
  for (const [result, expected] of [
    ["fail", [`curl ${url}`, "sleep 5", `curl ${url}`, "sleep 10", `curl ${url}`]],
    ["missing", [`curl ${url}`]],
    ["corrupt", [`curl ${url}`, "verify"]],
  ] as const) {
    const failed = run(install, result);
    assert.notEqual(failed.status, 0);
    assert.deepEqual(commands(failed), expected);
    assert.match(failed.stdout, /Chinese font download (?:SHA-256 verification )?failed\. Browser tests did not start\./);
    assert.equal(existsSync(archive), false);
  }
});

const GMP_SCRIPT = "device-core/prover/native/build-gmp.sh";
const GMP_SOURCE = { path: "${{ runner.temp }}/gmp-source", key: `gmp-source-\${{ hashFiles('${GMP_SCRIPT}') }}` };
const gmpSources = (steps: readonly Step[]) => steps.filter((step) => (step.with as unknown as Cache | undefined)?.key === GMP_SOURCE.key);

test("every iOS build of device-core/ restores the GMP source archive that cache-ios saves (#1752)", () => {
  const builders: Record<string, readonly string[]> = {
    [I]: ["ios-tests", "ios-builds", "ios-card-proof-build"],
    [IOS_NIGHTLY_WORKFLOW]: ["ios-card-proof-build"],
    [K]: ["cache-ios"],
  };
  for (const [file, text] of Object.entries(realFiles())) {
    for (const [job, definition] of Object.entries(jobsIn(text))) {
      if (file === C && job === "android-jvm") continue; // the next test
      const steps = (definition.steps ?? []) as Step[];
      const sources = gmpSources(steps);
      const builds = steps.filter((step) => /\.\/build-core\.sh /.test(step.run ?? ""));
      if (!builders[file]?.includes(job)) {
        assert.deepEqual(sources, [], `${file}: ${job} restores the GMP source`);
        // The uploads build from nothing, and checks-old-apps.yml builds an older commit, whose build-gmp.sh may pin
        // another GMP than the one cache-ios keeps (#1771); any other job that builds device-core/ for iOS belongs above.
        if (!file.startsWith("upload-") && file !== OLD_APPS_WORKFLOW) assert.deepEqual(builds, [], `${file}: ${job} builds device-core/ without the GMP source cache`);
        continue;
      }
      assert.equal(sources.length, 1, `${file}: ${job}`);
      const [source] = sources;
      assert.equal(source!.uses, file === K ? `actions/cache@${ACTIONS["actions/cache"]!.sha}` : `actions/cache/restore@${ACTIONS["actions/cache/restore"]!.sha}`);
      assert.deepEqual(source!.with, GMP_SOURCE, `${file}: ${job}`);
      assert.ok(builds.length > 0, `${file}: ${job}`);
      for (const build of builds) {
        assert.ok(steps.indexOf(source!) < steps.indexOf(build), `${file}: ${job}: ${build.name}`);
        assert.deepEqual(build.env, { GMP_SOURCE_CACHE: GMP_SOURCE.path }, `${file}: ${job}: ${build.name}`);
      }
    }
  }
});

test("android-jvm restores the GMP source archive that cache-ios saves on macOS, before Gradle builds the host library (#2142)", () => {
  const steps = stepsOf(C, "android-jvm");
  const sources = gmpSources(steps);
  assert.equal(sources.length, 1);
  const [source] = sources;
  assert.equal(source!.uses, `actions/cache/restore@${ACTIONS["actions/cache/restore"]!.sha}`);
  // The path is what GMP_SOURCE.path expands to in cache-ios, on macOS (.github/docs/caches.md).
  assert.equal(jobsOf(K)["cache-ios"]!["runs-on"], "xcode-27");
  assert.deepEqual(source!.with, { ...GMP_SOURCE, path: GMP_SOURCE.path.replace("${{ runner.temp }}", "/Users/runner/work/_temp") });
  const build = steps.find((step) => step.name === "gradlew test")!;
  assert.ok(steps.indexOf(source!) < steps.indexOf(build));
  assert.equal((build.env as unknown as Record<string, string>).GMP_SOURCE_CACHE, GMP_SOURCE.path);
});

test("build-gmp.sh downloads GMP only on a cache miss, keeps the verified archive and stops on a different one (#1752)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-gmp-source-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const cache = join(dir, "gmp-source");
  const cached = join(cache, "gmp-6.3.0.tar.xz");
  const url = "https://ftp.gnu.org/gnu/gmp/gmp-6.3.0.tar.xz";
  const checksum = "a3c2b80201b89e68616f4ad30bc66aee4927c3ce50e33929ca819d5c43538898";
  for (const [name, body] of Object.entries({
    curl: `while [ "$1" != --output ]; do shift; done
out=$2
shift 2
echo "curl $*" >> "$LOG"
[ "$*" = "${url}" ] || exit 99
[ "$DOWNLOAD" = fail ] && exit 28
printf '%s' "$DOWNLOAD" > "$out"`,
    sleep: ":",
    sha256sum: `if [ "$(cat "$1")" = authentic ]; then echo "${checksum}  $1"; else echo "0000  $1"; fi`,
    tar: `while [ "$1" != -C ]; do shift; done
printf '#!/bin/sh\\necho configure >> "$LOG"\\n' > "$2/configure"
chmod +x "$2/configure"`,
    make: 'echo "make $*" >> "$LOG"',
  })) writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  let builds = 0;
  const build = (download: string) => {
    const log = join(dir, `log-${++builds}`);
    writeFileSync(log, "");
    const result = spawnSync("sh", [join(REPO, GMP_SCRIPT), join(dir, `build-${builds}`)], {
      encoding: "utf8",
      env: { PATH: `${bin}:${process.env.PATH ?? ""}`, GMP_SOURCE_CACHE: cache, DOWNLOAD: download, LOG: log },
    });
    return { ...result, log: readFileSync(log, "utf8").trim().split("\n").filter(Boolean) };
  };

  const miss = build("authentic");
  assert.equal(miss.status, 0, miss.stderr);
  assert.deepEqual(miss.log, [`curl ${url}`, "configure", "make -j2", "make install"]);
  assert.equal(readFileSync(cached, "utf8"), "authentic");
  assert.deepEqual(readdirSync(cache), ["gmp-6.3.0.tar.xz"]);

  const hit = build("fail");
  assert.equal(hit.status, 0, hit.stderr);
  assert.deepEqual(hit.log, ["configure", "make -j2", "make install"]);

  writeFileSync(cached, "corrupt");
  const corrupt = build("authentic");
  assert.notEqual(corrupt.status, 0);
  assert.deepEqual(corrupt.log, []);
  assert.match(corrupt.stderr, /checksum differs from the pinned checksum/);
  assert.equal(readFileSync(cached, "utf8"), "corrupt");

  rmSync(cache, { recursive: true });
  const tampered = build("tampered");
  assert.notEqual(tampered.status, 0);
  assert.deepEqual(tampered.log, [`curl ${url}`]);
  assert.match(tampered.stderr, /checksum differs from the pinned checksum/);
  assert.equal(existsSync(cache), false);
});

test("only Browser shards running the card flow prepare circuits and hits skip the native proof generator (#1379)", () => {
  const steps = stepsOf(B, "browser-tests");
  const restores = steps.filter(isCircuitArchive);
  assert.equal(restores.length, 3);
  assert.equal(steps[steps.indexOf(restores[0]!) - 1]!.if, BROWSER_PAGES);
  for (const step of restores) assert.equal(step.if, BROWSER_PAGES);
  const install = steps.findIndex(step => step.id === "circuit-artifacts");
  assert.ok(install >= 0);
  const rebuild = steps[install + 1]!;
  assert.equal(rebuild.name, "Rebuild the fake-card test artifacts");
  assert.deepEqual(steps.filter(step => step.run?.includes("rebuild.sh")), [rebuild]);
  assert.equal(steps[install + 2]!.name, "Build the browser WASM");
});

test("the browser shards build their own WASM and run against the same circuit directory (#1379)", () => {
  const steps = stepsOf(B, "browser-tests");
  const build = steps.findIndex(step => step.name === "Build the browser WASM");
  const run = steps.findIndex(step => step.name === "The tests of this part, one after the other");
  assert.ok(build >= 0 && run > build);
  const artifacts = "${{ runner.temp }}/card-proof";
  assert.deepEqual(steps[build], {
    name: "Build the browser WASM",
    if: BROWSER_PAGES,
    env: { IAMREAL_CIRCOM_ARTIFACTS: artifacts },
    run: "sh web/scripts/build-wasm.sh",
  });
  const env = steps[run]!.env as unknown as Record<string, string>;
  assert.equal(env.IAMREAL_CARD_PROOF_BUILD, artifacts);
  assert.equal(env.IAMREAL_CIRCOM_ARTIFACTS, artifacts);
});

test("browser selection only narrows known inputs, including both sides of a rename (#1590)", () => {
  const all = browserSelection();
  assert.deepEqual(all, {
    parts: ["test:ui:1", "test:ui:2", "test:e2e test:worker:pages test:worker:admin test:worker:studio"],
    screens: "pages card-proof studio maintainer", pages: "true",
  });
  for (const path of [
    "design/copy/admin.md", "protocol/src/field.ts", "spec/vector.json", "pnpm-lock.yaml", BROWSER_SELECTOR,
    ".github/workflows/checks-browser.yml", "web/package.json", "studio/package.json", "worker/test/harness.ts",
    "design/screens/README.md", "design/screens/studio-extra.md", "web/test/studio-widths-extra.ts",
    "web/test/e2e/cdp.ts", "web/test/screen-list.ts", "worker/src/admin/frame.tsx", "worker/src/admin/style.ts",
    "worker/src/admin/time.ts", "worker/src/admin/redactions.ts", "worker/src/admin/pages.ts", "worker/src/pages/faq.tsx", "worker/src/index.ts", "worker/src/pages/html.ts",
    "worker/src/admin/new.ts", "worker/src/unknown\nfile.ts",
  ]) {
    assert.ok(matchesPaths(BROWSER_PATHS, path), path);
    assert.deepEqual(browserSelection("web/test/worker-admin.ts", path), all, path);
  }
  for (const path of ["worker/admin-ui/accounts.css", "worker/src/admin/arrange-page.ts", "worker/src/admin/face-assets.ts", "web/test/worker-admin.ts"]) {
    assert.deepEqual(browserSelection(path), { parts: ["test:worker:admin"], screens: "maintainer", pages: "false" }, path);
  }
  for (const path of ["studio/src/index.ts", "web/test/worker-studio-browser.ts", "design/screens/studio.md", "web/test/studio-widths.ts"]) {
    assert.ok(matchesPaths(BROWSER_PATHS, path), path);
    assert.deepEqual(browserSelection(path), { parts: ["test:worker:studio"], screens: "studio", pages: "false" }, path);
  }
  assert.deepEqual(browserSelection("worker/src/admin/arrange-page.ts", "studio/src/style.ts"), {
    parts: ["test:worker:admin test:worker:studio"], screens: "studio maintainer", pages: "false",
  });
  for (const path of ["web/src/index.ts", "web/test/worker-proof-log.ts", "worker/src/pages/prepare.tsx"]) {
    assert.deepEqual(browserSelection(path), {
      parts: ["test:ui:1", "test:ui:2", "test:e2e test:worker:pages"], screens: "pages card-proof", pages: "true",
    }, path);
  }
});

test("only selected browser parts run and the aggregate requires both selection and matrix success (#1590)", () => {
  const jobs = jobsOf(B);
  const changes = jobs.changes!;
  assert.deepEqual(changes.outputs, {
    tests: "${{ steps.paths.outputs.tests }}", screens: "${{ steps.paths.outputs.screens }}", pages: "${{ steps.paths.outputs.pages }}",
  });
  const [checkout, , select] = stepsOf(B, "changes");
  assert.deepEqual(checkout?.with, { "persist-credentials": "false", "fetch-depth": "0", ref: "${{ inputs.candidate }}" });
  assert.equal(select?.id, "paths");
  assert.equal(select?.shell, "bash");
  assert.deepEqual(select?.env, { BASE_SHA: "${{ github.event.pull_request.base.sha }}", HEAD_SHA: "${{ github.event.pull_request.head.sha }}" });
  const matrix = jobs["browser-tests"]!;
  assert.equal(matrix.needs, "changes");
  assert.equal(matrix.if, undefined);
  assert.equal(matrix["continue-on-error"], undefined);
  assert.deepEqual(matrix.strategy, { "fail-fast": "false", matrix: { tests: "${{ fromJSON(needs.changes.outputs.tests) }}" } });
  const run = stepsOf(B, "browser-tests").find(step => step.name === "The tests of this part, one after the other")!;
  assert.equal(run.if, undefined);
  assert.equal(run["continue-on-error"], undefined);
  assert.equal((run.env as unknown as Job).TESTS, "${{ matrix.tests }}");
  const build = stepsOf(B, "browser-tests");
  for (const step of ["Install the pinned Rust toolchain", "Build the CRL tree builder for the Worker"]) {
    // worker-admin.ts -> pagesWorld -> publishCrl also builds a tree.
    assert.equal(build.find(s => s.name === step)?.if, "matrix.tests != 'test:worker:studio'");
  }
  for (const step of ["Build the browser WASM", "Build the verifier for the Worker and proof log replay"]) {
    assert.equal(build.find(s => s.name === step)?.if, BROWSER_PAGES);
  }
  const aggregate = jobs.browser!;
  assert.deepEqual(aggregate.needs, ["changes", "browser-tests"]);
  const first = stepsOf(B, "browser")[0]!;
  assert.equal(first.if, undefined);
  assert.equal(first["continue-on-error"], undefined);
  assert.deepEqual(first.env, { CHANGES: "${{ needs.changes.result }}", RESULT: "${{ needs.browser-tests.result }}" });
  const screens = stepsOf(B, "browser").find(step => step.name?.startsWith("The screens of"));
  assert.deepEqual(screens?.env, { SCREENS: "${{ needs.changes.outputs.screens }}" });
  assert.equal(screens?.run, 'pnpm screens $SCREENS --last-run --out "$RUNNER_TEMP/screens-web"');
});

test("the parts of the browser tests are the scripts of web/ that test in a browser, each once, test:ui in its two halves (#1034)", () => {
  const { scripts } = JSON.parse(readFileSync(join(REPO, "web", "package.json"), "utf8")) as { scripts: Record<string, string> };
  const browserTests = Object.keys(scripts).filter((name) => name.startsWith("test:"));
  assert.deepEqual(browserSelection().parts.flatMap((part) => part.split(" ")).sort(), browserTests.filter((name) => name !== "test:ui" && name !== "test:worker").sort());
  assert.equal(scripts["test:worker"], "pnpm run test:worker:pages && pnpm run test:worker:admin && pnpm run test:worker:studio");
  assert.equal(scripts["test:worker:pages"], "node --experimental-strip-types test/worker-card-proof.ts && node --experimental-strip-types test/worker-proof-log.ts");
  assert.equal(scripts["test:worker:admin"], "node --experimental-strip-types test/worker-admin.ts");
  assert.equal(scripts["test:worker:studio"], "node --experimental-strip-types test/worker-studio.ts");
  for (const half of ["1", "2"]) assert.equal(scripts[`test:ui:${half}`], `${scripts["test:ui"]} ${half}`);
});

test("a part of the browser tests fails when one of its tests does, and the check passes only when every part did: their commands, run (#1034)", (t) => {
  const command = (job: string, name: string): string => commandOf(B, job, name);
  const dir = mkdtempSync(join(tmpdir(), "iamreal-browser-parts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // A pnpm that says what it was asked for, and fails for $FAILS.
  writeFileSync(join(dir, "pnpm"), '#!/bin/sh\necho "$*"\n[ "$2" != "$FAILS" ]\n', { mode: 0o755 });
  const sh = (run: string, env: Record<string, string>) => spawnSync("bash", ["-e", "-c", run], { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH ?? ""}`, ...env } });
  for (const part of browserSelection().parts) {
    const tests = part.split(" ");
    const all = sh(command("browser-tests", "The tests of this part, one after the other"), { TESTS: part, FAILS: "" });
    assert.equal(all.status, 0, all.stderr);
    assert.deepEqual(all.stdout.trim().split("\n"), tests.map((name) => `run ${name}`));
    for (const name of tests) assert.notEqual(sh(command("browser-tests", "The tests of this part, one after the other"), { TESTS: part, FAILS: name }).status, 0, name);
  }
  // In a one-part matrix, unselected scripts cannot fail the run. The selected one still can.
  const [admin] = browserSelection("worker/src/admin/arrange-page.ts").parts;
  assert.ok(admin);
  const runPart = command("browser-tests", "The tests of this part, one after the other");
  for (const FAILS of ["test:worker:studio", "test:ui:1", "test:worker:admin"]) {
    const result = sh(runPart, { TESTS: admin, FAILS });
    const aggregate = sh(command("browser", "Every part passed"), { CHANGES: "success", RESULT: result.status === 0 ? "success" : "failure" });
    assert.equal(aggregate.status === 0, FAILS !== "test:worker:admin", FAILS);
  }
  const results = ["success", "failure", "cancelled", "skipped", ""];
  for (const CHANGES of results) {
    const passing = results.filter((RESULT) =>
      sh(command("browser", "Every part passed"), { CHANGES, RESULT }).status === 0);
    assert.deepEqual(passing, CHANGES === "success" ? ["success"] : []);
  }
});

/** The parts of the typescript check, as the matrix of checks.yml has them: each one's share of worker/'s tests and its other checks. */
const typescriptParts = (): { shard: string; checks: string[] }[] =>
  (jobsOf(C)["typescript-parts"]!.strategy as Record<string, Record<string, Record<string, string>[]>>).matrix!.include!.map((part) => ({ shard: part.shard!, checks: part.checks!.split(" ") }));
/** The command that runs a part's share of worker/'s tests. */
const workerTestShard = (): string => stepsOf(C, "typescript-parts").find((s) => s.run?.includes("--test-shard"))!.run!;

test("only a successful backoffice classification narrows the TypeScript parts (#1611)", () => {
  const parts = jobsOf(C)["typescript-parts"]!;
  const env = parts.env as Record<string, string>;
  assert.equal(env.BACKOFFICE, "${{ needs.changes.result == 'success' && contains(fromJSON('[\"studio\",\"admin\",\"both\"]'), needs.changes.outputs.backoffice) && needs.changes.outputs.backoffice || '' }}");
  const steps = stepsOf(C, "typescript-parts");
  assert.equal(steps.find((s) => s.run?.includes("for check in"))!.if, "env.BACKOFFICE == ''");
  assert.equal(steps.find((s) => s.name === "worker/ test, this part's share of the test files")!.if,
    "env.BACKOFFICE == '' && matrix.shard != 'studio'");
  const selected = steps.filter((s) => s.if?.startsWith("env.BACKOFFICE != ''"));
  assert.deepEqual(selected.map((s) => [s.if, s.run]).slice(0, 3), [
    ["env.BACKOFFICE != '' && env.BACKOFFICE != 'admin' && matrix.shard == 'studio'", "pnpm --dir studio run typecheck"],
    ["env.BACKOFFICE != '' && env.BACKOFFICE != 'studio' && matrix.shard == 'studio'", "pnpm --dir worker run typecheck"],
    ["env.BACKOFFICE != '' && needs.changes.outputs.backoffice-web == 'true' && matrix.shard == 'studio'", "pnpm --dir web run typecheck"],
  ]);
  const tests = selected.slice(3);
  assert.deepEqual(tests.map((s) => s["working-directory"]), ["studio", "studio", "worker", "worker"]);
  assert.deepEqual(tests.map((s) => s.if), [
    "env.BACKOFFICE != '' && env.BACKOFFICE != 'admin' && matrix.shard != 'studio'",
    "env.BACKOFFICE != '' && env.BACKOFFICE == 'admin' && matrix.shard != 'studio'",
    "env.BACKOFFICE != '' && matrix.shard != 'studio'",
    "env.BACKOFFICE != '' && env.BACKOFFICE != 'studio' && matrix.shard != 'studio'",
  ]);
  // worker/'s pages and the admin's frame, which the studio's review pages are in too, are JSX: the tests of both load
  // .tsx with design/ui's loader (design/ui/jsx.ts).
  const shardIn = (_dir: string) => 'node --experimental-strip-types --import iamreal-ui/jsx.ts --test --test-shard="$SHARD" ';
  assert.equal(tests[0]!.run, shardIn("studio") + "test/*.test.ts");
  const [studio, shared, admin] = tests.slice(1).map((step) => {
    const shard = shardIn(step["working-directory"]!);
    assert.ok(step.run!.startsWith(shard));
    const cwd = join(REPO, step["working-directory"]!);
    return step.run!.slice(shard.length).split(" ").map((pattern) => {
      const files = globSync(pattern, { cwd });
      assert.equal(files.length, 1, pattern);
      return files[0]!;
    });
  });
  for (const name of ["apart", "copy", "listing", "publish", "review", "studio-hold"]) assert.ok(studio!.includes(`test/${name}.test.ts`));
  for (const name of ["admin", "privacy-page", "for-studio", "studio-hold", "studio-publish", "font"]) assert.ok(shared!.includes(`test/${name}.test.ts`));
  for (const name of ["harness-early-response", "face-patrol-admin", "redaction-operation", "bundle", "style-sheet", "face-uses", "docs-index", "layout"]) assert.ok(admin!.includes(`test/${name}.test.ts`));
  for (const step of tests) assert.deepEqual(step.env, { SHARD: "${{ matrix.shard }}" });
  for (const step of selected) assert.equal(step["continue-on-error"], undefined);
});

test("the parts of the typescript check are the typecheck and the tests of the five packages, each once, studio in parallel with all worker/ shards (#1660)", () => {
  const scripts = (dir: string): Record<string, string> => (JSON.parse(readFileSync(join(REPO, dir, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
  const packages = ["protocol", "worker", "studio", "web", "design/ui"];
  for (const dir of packages) for (const script of ["typecheck", "test"]) assert.ok(scripts(dir)[script], `${dir} has no ${script}`);
  const others = packages.flatMap((dir) => [`${dir}:typecheck`, `${dir}:test`]).filter((check) => check !== "worker:test");
  assert.deepEqual(typescriptParts().flatMap((part) => part.checks).sort(), others.sort());
  // The share of worker/'s tests: the package's own `test`, on the same files, with the shard and nothing else.
  assert.equal(workerTestShard(), scripts("worker").test!.replace(" --test ", ' --test --test-shard="$SHARD" '));
  assert.equal(workerTestShard(), 'node --experimental-strip-types --import iamreal-ui/jsx.ts --test --test-shard="$SHARD" test/*.test.ts');
  assert.deepEqual(typescriptParts().map((part) => part.shard), ["1/3", "2/3", "3/3", "studio"]);
  assert.deepEqual(typescriptParts().at(-1)!.checks, ["studio:typecheck", "studio:test"]);
  assert.deepEqual(jobsOf(C).typescript!.needs, [CHANGES_JOB, "typescript-parts"]);
});

test("the parts of the typescript check run every test file of worker/ exactly once between them: the command, run for each part on files made here (#1070)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-typescript-shards-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "test"));
  // The loader the command imports (design/ui/jsx.ts), where worker/ has it.
  mkdirSync(join(dir, "node_modules"));
  symlinkSync(join(REPO, "design", "ui"), join(dir, "node_modules", "iamreal-ui"));
  // More files than parts, and not a multiple of them. Each writes its name where $RAN says when it is run.
  const files = ["admin", "api", "compare", "mirror", "publication", "rebuild", "views"].map((name) => `${name}.test.ts`);
  for (const f of files) writeFileSync(join(dir, "test", f), `import { appendFileSync } from "node:fs";\nimport { test } from "node:test";\ntest("runs", () => appendFileSync(process.env.RAN!, "${f}\\n"));\n`);
  const shards = typescriptParts().filter((part) => part.shard !== "studio");
  const n = shards.length;
  const ran: string[][] = [];
  for (let i = 1; i <= n; i++) {
    const out = join(dir, `ran-${i}`);
    writeFileSync(out, "");
    // The node that runs this test, and none of its test runner's own variables: with NODE_TEST_CONTEXT the command would run as a file of this run.
    const r = spawnSync("bash", ["-e", "-c", workerTestShard()], { cwd: dir, encoding: "utf8", env: { PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}`, SHARD: shards[i - 1]!.shard, RAN: out } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    ran.push(readFileSync(out, "utf8").split("\n").filter(Boolean).sort());
  }
  // Part i runs the files whose place in the sorted list is i - 1 modulo n: none is left out, none run twice, no part is empty.
  for (const [i, share] of ran.entries()) assert.deepEqual(share, files.filter((_, place) => place % n === i), `part ${i + 1}`);
  assert.deepEqual(ran.flat().sort(), files);
});

test("a part of the typescript check fails when one of its other checks does, and the check passes only when every part did: their commands, run (#1070)", (t) => {
  const command = (job: string, name: string): string => commandOf(C, job, name);
  const dir = mkdtempSync(join(tmpdir(), "iamreal-typescript-parts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // A pnpm that says what it was asked for, and fails for $FAILS.
  writeFileSync(join(dir, "pnpm"), '#!/bin/sh\necho "$*"\n[ "$2:$4" != "$FAILS" ]\n', { mode: 0o755 });
  const sh = (run: string, env: Record<string, string>) => spawnSync("bash", ["-e", "-c", run], { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH ?? ""}`, ...env } });
  const others = command("typescript-parts", "The other checks of this part, one after the other");
  for (const { checks: part } of typescriptParts()) {
    const all = sh(others, { CHECKS: part.join(" "), FAILS: "" });
    assert.equal(all.status, 0, all.stderr);
    assert.deepEqual(all.stdout.trim().split("\n"), part.map((check) => `--dir ${check.split(":")[0]} run ${check.split(":")[1]}`));
    for (const check of part) assert.notEqual(sh(others, { CHECKS: part.join(" "), FAILS: check }).status, 0, check);
  }
  const passing = ["success", "failure", "cancelled", "skipped", ""].filter((RESULT) => sh(command("typescript", "Every part passed"), { RESULT }).status === 0);
  assert.deepEqual(passing, ["success"]);
});

test("the TypeScript check installs only the application workspaces and runs without bb", () => {
  const job = "typescript-parts";
  const workflow = readYaml(realFiles()[C]!, false) as { env: Record<string, string> };
  assert.doesNotMatch(JSON.stringify([workflow.env, jobsOf(C)[job]]), /\b(?:IAMREAL_BB|bb\.js)\b/);
  assert.equal(commandOf(C, job, "Install pnpm"), INSTALL_PNPM);
  assert.equal(commandOf(C, job, "Install the TypeScript workspace packages"),
    "pnpm install --frozen-lockfile --filter iamreal-protocol --filter iamreal-studio --filter iamreal-ui --filter iamreal-web --filter iamreal-worker");
});

test("the Go parts retain the Go, Rust and Worker verifier checks (#1379)", () => {
  const tests = stepsOf(C, "go-tests");
  const worker = stepsOf(C, "go-worker");
  for (const job of ["go-tests", "go-worker"]) {
    const go = jobsOf(C)[job]!;
    assert.equal(go["continue-on-error"], undefined);
    assert.equal(go["timeout-minutes"], "45");
    assert.doesNotMatch(JSON.stringify(go), /\b(?:IAMREAL_BB|bb\.js|iamrealnoir)\b/);
    assert.equal(commandOf(C, job, "Install pnpm"), INSTALL_PNPM);
    assert.equal(commandOf(C, job, "Install the TypeScript workspace packages"),
      commandOf(C, "typescript-parts", "Install the TypeScript workspace packages"));
  }

  const build = { run: "go build ./...", env: { CGO_ENABLED: "0" } };
  assert.deepEqual(tests.find((step) => step.run === build.run), build);
  assert.deepEqual(tests.find((step) => step.run === "go vet -tags iamrealtest ./..."), {
    run: "go vet -tags iamrealtest ./...",
  });
  assert.deepEqual(tests.find((step) => step.name === "gofmt -l . prints nothing"), {
    name: "gofmt -l . prints nothing",
    run: 'test -z "$(gofmt -l . | tee /dev/stderr)"',
  });

  const verifierTarget = { CARGO_TARGET_DIR: "${{ runner.temp }}/spartan-verify" };
  const checkTail = (steps: Step[], prepare: Step, checks: Job[]) => {
    const install = steps.findIndex((step) => step.id === "circuit-artifacts");
    assert.ok(install >= 0);
    assert.deepEqual(steps.slice(install + 2), [
      {
        ...prepare,
        if: "steps.circuit-artifacts.outcome == 'success'",
      },
      ...checks,
    ]);
  };
  checkTail(tests, {
    name: "Expose the verified cached keys by digest",
    run: `verifier/spartan-verify/rebuild-keys.sh ${CIRCUIT_BUILD} --link-keys-only`,
  }, [
    {
      name: "Test spartan-verify against the shared proof vectors",
      env: { ...verifierTarget, IAMREAL_SPARTAN_KEY_DIR: "${{ runner.temp }}/card-proof/vk" },
      run: "cargo +1.99.1 test --locked --release --manifest-path verifier/spartan-verify/Cargo.toml",
    },
    {
      name: "Test all Go packages with the Spartan2 verifier",
      env: {
        CGO_ENABLED: "0",
        IAMREAL_SPARTAN_VERIFY: "${{ runner.temp }}/spartan-verify/release/spartan-verify",
        IAMREAL_SPARTAN_KEY_DIR: "${{ runner.temp }}/card-proof/vk",
      },
      run: "go test -count=1 -tags iamrealtest ./...",
    },
  ]);
  checkTail(worker, {
    name: "Generate and verify fresh proofs from the cached circuit artifacts",
    run: `result=0; verifier/spartan-verify/rebuild-keys.sh ${CIRCUIT_BUILD} --proofs-only || result=$?; case "$result" in 0) ;; 78) rm -rf -- ${CIRCUIT_BUILD} && verifier/spartan-verify/rebuild-keys.sh ${CIRCUIT_BUILD} ;; *) exit "$result" ;; esac`,
  }, [
    {
      name: "Build the native verifier and tree builder the tests compare with",
      run: 'cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml --target-dir "$RUNNER_TEMP/spartan-verify" && cargo +1.99.1 build --locked --release --manifest-path device-core/Cargo.toml -p iamreal-device-checks --bin iamreal-crl-root',
    },
    {
      name: "Build the verifier in the Worker, and the one the tests make abort",
      run: 'node --experimental-strip-types worker/scripts/verifier-modules.ts --test-entries "$RUNNER_TEMP/card-proof/vk"',
    },
    {
      name: "Verify proofs and build trees in the Worker with the real keys",
      env: { IAMREAL_SPARTAN_VERIFY: "${{ runner.temp }}/spartan-verify/release/spartan-verify" },
      run: 'worker/test/check-worker-verifier.sh "$RUNNER_TEMP/card-proof/vk"',
    },
  ]);
});

test("deploying runs no command of the repository: the wrangler configuration has no build command", () => {
  // wrangler runs `build.command` before it uploads, with --no-bundle too: getEntry
  // (src/deployment-bundle/entry.ts in wrangler 4.171.0) calls runCustomBuild whatever the flag,
  // and Cloudflare's documentation says the command "will be run as part of `wrangler dev` and
  // `npx wrangler deploy`" (https://developers.cloudflare.com/workers/wrangler/custom-builds/).
  // A command there would run in the step that has the token.
  const config = unstable_readConfig({ config: join(WORKER_DIR, "wrangler.jsonc"), env: "test" });
  assert.equal(config.build.command, undefined);
});

test("neither environment has a container, and both run the schedule of the verifier's check", () => {
  for (const env of ["test", "production"]) {
    const config = unstable_readConfig({ config: join(WORKER_DIR, "wrangler.jsonc"), env });
    assert.deepEqual(config.containers ?? [], [], env);
    assert.deepEqual(config.triggers.crons, ["0 * * * *", VERIFIER_CHECK_CRON], env);
  }
});

test("the Gradle wrapper of android/ is the one of the Gradle it names: its jar and the distribution's SHA-256 are the published ones", () => {
  const wrapper = join(REPO, "android", "gradle", "wrapper");
  assert.equal(createHash("sha256").update(readFileSync(join(wrapper, "gradle-wrapper.jar"))).digest("hex"), GRADLE_WRAPPER_JAR_SHA256);
  // The whole file, line by line: a second distributionUrl, however it is spelled, is a line more.
  assert.deepEqual(readFileSync(join(wrapper, "gradle-wrapper.properties"), "utf8").split("\n"), [
    "distributionBase=GRADLE_USER_HOME",
    "distributionPath=wrapper/dists",
    `distributionSha256Sum=${GRADLE_DISTRIBUTION_SHA256}`,
    `distributionUrl=https\\://services.gradle.org/distributions/gradle-${GRADLE_VERSION}-bin.zip`,
    "networkTimeout=10000",
    "retries=0",
    "retryBackOffMs=500",
    "validateDistributionUrl=true",
    "zipStoreBase=GRADLE_USER_HOME",
    "zipStorePath=wrapper/dists",
    "",
  ]);
  // Every plugin and library Gradle downloads is checked against the SHA-256 in the repository:
  // no signature stands in for one, and nothing is exempt.
  const verification = readFileSync(join(REPO, "android", "gradle", "verification-metadata.xml"), "utf8");
  assert.ok(verification.includes("<verify-metadata>true</verify-metadata>"));
  assert.ok(verification.includes("<verify-signatures>false</verify-signatures>"));
  assert.ok(!/<trust|<ignored-key|<key-server/.test(verification), "no artifact is exempt from the check");
  assert.ok(!/<(md5|sha1|pgp)\b/.test(verification), "SHA-256 only");
  // The parts of the SDK the job installs are the ones the build names.
  const build = readFileSync(join(REPO, "android", "app", "build.gradle.kts"), "utf8");
  const named = (re: RegExp): string => re.exec(build)![1]!;
  assert.ok(ANDROID_SDK_PARTS.includes(`"ndk;${named(/ndkVersion = "([^"]+)"/)}"`));
  assert.ok(ANDROID_SDK_PARTS.includes(`"platforms;android-${named(/compileSdk = (\d+)/)}"`));
  assert.ok(ANDROID_SDK_PARTS.includes(`"build-tools;${named(/buildToolsVersion = "([^"]+)"/)}"`));
});

test("no file in the repository changes what the deploy job installs or what wrangler loads", () => {
  // .npmrc: where pnpm and npm fetch from, and pnpm's settings. .pnpmfile.cjs: code pnpm runs
  // while installing (the deploy job passes --ignore-pnpmfile too). worker/.env*, studio/.env*: wrangler loads
  // them unless --env-file names others (scripts/deploy.ts). patches/: pnpm's patches of packages.
  const tracked = execFileSync("git", ["-C", REPO, "ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  assert.ok(tracked.includes("pnpm-lock.yaml"), "the check read the tracked files");
  assert.deepEqual(
    tracked.filter((f) => /(^|\/)\.npmrc$|(^|\/)\.pnpmfile\.c?js$|(^|\/)\.pnpmfile\.mjs$|^(worker|studio)\/(.*\/)?\.env[^/]*$|^patches\//.test(f)),
    [],
  );
});

test("pnpm-workspace.yaml and the lockfile hold no setting that changes the packages installed", () => {
  // patchedDependencies, overrides, packageExtensions, pnpmfile, configDependencies and the like
  // would change wrangler as the deploy job installs it; tried: a patch of wrangler in
  // pnpm-workspace.yaml and the lockfile is applied under --ignore-scripts --ignore-pnpmfile.
  const workspace = readYaml(readFileSync(join(REPO, "pnpm-workspace.yaml"), "utf8")) as Record<string, Yaml>;
  assert.deepEqual(Object.keys(workspace), ["packages", "minimumReleaseAge", "ignoredBuiltDependencies"]);
  const lockKeys = readFileSync(join(REPO, "pnpm-lock.yaml"), "utf8")
    .split("\n")
    .filter((l) => /^[^\s#]/.test(l))
    .map((l) => l.replace(/:.*$/, ""));
  assert.deepEqual(lockKeys, ["lockfileVersion", "settings", "importers", "packages", "snapshots"]);
});

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? filesUnder(p) : [p];
  });
}

/** The workspace's packages (pnpm-workspace.yaml): each one's name in its package.json, and its directory. */
function workspacePackages(): Map<string, string> {
  const workspace = readYaml(readFileSync(join(REPO, "pnpm-workspace.yaml"), "utf8")) as { packages: string[] };
  const found = new Map<string, string>();
  for (const dir of workspace.packages) {
    const pkg = JSON.parse(readFileSync(join(REPO, dir, "package.json"), "utf8")) as { name: string };
    found.set(pkg.name, join(REPO, dir));
  }
  assert.ok(found.size > 1, "the check read the workspace's packages");
  return found;
}

/**
 * What the browser tests (web/'s `pnpm test:e2e`, `pnpm test:ui` and
 * `pnpm test:worker`: test/e2e/run.ts, test/e2e/ui.ts,
 * test/worker-card-proof.ts, test/worker-admin.ts, test/worker-studio.ts and test/worker-proof-log.ts) use, found by reading
 * their source, from every file of web/src/, web/test/e2e/,
 * test/worker-card-proof.ts, test/worker-admin.ts, test/worker-studio.ts, test/worker-proof-log.ts,
 * web/vite.config.ts and the pages' HTML in web/ (Vite builds the page
 * from them), and the files those import (the Worker's test harness among
 * them, and through it the Worker's scripts and code):
 *
 * - `files`: the files reached by an import written `from "…"`,
 *   `import("…")` or `import "…"` with a relative path (JSON included), or
 *   with the name of a package of the workspace (`iamreal-protocol/…` is
 *   protocol/src/…); and by the HTML's `<script src>`;
 * - `named`: the top-level directories in `join(repo, "<dir>"…)`,
 *   `join(web, "..", "<dir>"…)`, `join(web, "../<dir>"…)` (each also broken
 *   over lines), `new URL("../…", import.meta.url)`, and the directory of a
 *   workspace package imported by name;
 * - `goPackages`: the packages in `"go", [… "./<package>"`.
 *
 * Not seen (tried in the review of #123): a path written as a template
 * string (`${repo}/docs`), joined with `+`, or put together some other way
 * when the tests run; an import with a query (`?raw`); CSS `@import`; a Go
 * package named through a variable; what the programs the tests start read
 * at run time (wrangler, which bundles the Worker from worker/ and reads
 * worker/wrangler.jsonc and worker/site/: all of worker/ is in the paths;
 * iamreal-verify reads only the directories the test hands it); npm packages (the lockfile stands for them); the tools on the runner
 * (Chrome, Go, Rust). So this is one more reminder, not the list: whoever
 * makes the tests use another directory adds it to the paths.
 */
/**
 * What one source's text names, as written there: the specifiers of its
 * imports (`from "..."`, `import("...")`, `import "..."`) and of the HTML's
 * `<script src>` (from the root of web/, written `./...`), the paths of
 * relative `new URL("...", import.meta.url)` paths up to the first `${`, and the
 * packages of `"go", [... "./<package>"`. The one place these writings are
 * read, for the browser tests' paths and for the typescript check's.
 */
function namesIn(text: string): { specifiers: string[]; urls: string[]; goPackages: string[] } {
  return {
    specifiers: [
      ...[...text.matchAll(/\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]!),
      ...[...text.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]!.replace(/^\//, "./")),
    ],
    urls: [...text.matchAll(/new URL\(\s*["'`]((?:\.\.?\/)+[^"'`$]*)/g)].map((m) => m[1]!),
    goPackages: [...text.matchAll(/"go",\s*\[[^\]]*?"(\.\/[\w./-]+)"/g)].map((m) => m[1]!),
  };
}

function readBrowserTests(): { used: Set<string>; goPackages: Set<string> } {
  const web = join(REPO, "web");
  const packages = workspacePackages();
  const roots = [
    ...filesUnder(join(web, "src")),
    ...filesUnder(join(web, "test", "e2e")),
    join(web, "test", "worker-card-proof.ts"),
    join(web, "test", "worker-admin.ts"),
    join(web, "test", "worker-studio.ts"),
    join(web, "test", "worker-proof-log.ts"),
    join(web, "vite.config.ts"),
    ...readdirSync(web)
      .filter((f) => f.endsWith(".html"))
      .map((f) => join(web, f)),
  ].filter((f) => /\.(ts|js|mjs|html)$/.test(f));
  assert.ok(roots.some((f) => f.endsWith("index.html")), "the check read the pages' HTML");
  const top = (path: string): string => relative(REPO, path).split(sep)[0]!;
  const seen = new Set<string>();
  const used = new Set<string>();
  const goPackages = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = readFileSync(file, "utf8");
    const names = namesIn(text);
    for (const s of names.specifiers) {
      let target: string | undefined;
      if (s.startsWith(".")) target = resolve(dirname(file), s);
      else {
        const name = [...packages.keys()].find((n) => s === n || s.startsWith(`${n}/`));
        if (name !== undefined) {
          const dir = packages.get(name)!;
          used.add(top(dir));
          const rest = s.slice(name.length + 1);
          // iamreal-protocol's "exports": "./*.ts" is "./src/*.ts".
          target = [join(dir, "src", rest), join(dir, rest)].find((t) => rest !== "" && existsSync(t));
        }
      }
      if (target !== undefined && existsSync(target) && statSync(target).isFile()) queue.push(target);
    }
    for (const m of text.matchAll(/\bjoin\(\s*repo\s*,\s*"([^"/]+)/g)) used.add(m[1]!);
    for (const m of text.matchAll(/\bjoin\(\s*web\s*,\s*"\.\."\s*,\s*"([^"/]+)/g)) used.add(m[1]!);
    for (const m of text.matchAll(/\bjoin\(\s*web\s*,\s*"\.\.\/([^"/]+)/g)) used.add(m[1]!);
    for (const url of names.urls) {
      // `new URL(\`../../${path}\`)` (web/test/vectors.ts) names the repository's root and no more: say so.
      const named = top(resolve(dirname(file), url));
      used.add(named === "" ? `(somewhere in the repository, by ${relative(REPO, file)})` : named);
    }
    for (const g of names.goPackages) goPackages.add(g);
  }
  for (const f of seen) used.add(top(f));
  return { used, goPackages };
}

/** Whether `top`, a top-level directory or file, is in the paths. */
const inPaths = (top: string): boolean => BROWSER_PATHS.includes(existsSync(join(REPO, top)) && statSync(join(REPO, top)).isDirectory() ? `${top}/**` : top);

test("the browser tests run when anything they use changes: each top-level directory and file their source names is in the paths", () => {
  const { used } = readBrowserTests();
  // The check sees the page, the shared rules, the screen's sentences and the back end the tests run against.
  for (const d of ["web", "protocol", "design", "verifier", "worker"]) assert.ok(used.has(d), `the check found ${d}`);
  assert.deepEqual(
    [...used].filter((u) => !inPaths(u)),
    [],
  );
  // What is installed and how: the lockfile and the workspace, and this workflow itself.
  for (const p of ["pnpm-lock.yaml", "pnpm-workspace.yaml", ".github/workflows/checks-browser.yml"]) assert.ok(BROWSER_PATHS.includes(p), p);
});

test("the browser tests and the circuits' check run when a pull request adds a file at the root that changes how every check installs, builds or checks out", () => {
  // Written out (ROOT_FILES, below), independently of ROOT_FILES_PATHS.
  // A .gitattributes file can change the bytes checked by the build scripts.
  for (const [check, list] of Object.entries({ browser: BROWSER_PATHS, circuits: CIRCUITS_PATHS })) {
    assert.deepEqual(
      ROOT_FILES.filter((p) => !list.includes(p)),
      [],
      check,
    );
  }
});

/** Whether `go` runs here. */
const hasGo = ((): boolean => {
  const r = spawnSync("go", ["version"], { encoding: "utf8" });
  return r.error === undefined && r.status === 0;
})();
// The path checks that list Go packages can be skipped on a machine without Go.
// CI or a configured IAMREAL_SPARTAN_VERIFY requires Go and makes these checks
// fail if it is missing.
const goRequired = Boolean(process.env.CI) || Boolean(process.env.IAMREAL_SPARTAN_VERIFY);

test(
  "the browser tests run when the Go programs they build change: the directories of those packages and of every package they import are in the paths",
  { skip: !hasGo && !goRequired ? "go is not installed: the Go packages the browser tests build are not looked at" : false },
  () => {
    assert.ok(hasGo, "go is not installed, and CI or IAMREAL_SPARTAN_VERIFY is set: this check must run here");
    const { goPackages } = readBrowserTests();
    // The one Go program they build re-verifies what the Worker published (#69).
    assert.deepEqual([...goPackages], ["./cmd/iamreal-verify"], "the check read the Go builds");
    const format = '{{if .Module}}{{if eq .Module.Path "github.com/iamreal-tw/iamreal"}}{{.Dir}}{{end}}{{end}}';
    const dirs = execFileSync("go", ["list", "-tags", "iamrealtest", "-deps", "-f", format, ...goPackages], { cwd: REPO, encoding: "utf8" });
    const used = new Set(["go.mod", "go.sum", ...dirs.split("\n").filter(Boolean).map((d) => relative(REPO, d).split(sep)[0]!)]);
    for (const d of ["verifier", "cmd", "crl", "prooflog"]) assert.ok(used.has(d), `the check found ${d}`);
    assert.deepEqual(
      [...used].filter((u) => !inPaths(u)),
      [],
    );
  },
);

test("only the app, circuit inputs, protocol and app-facing Worker API trigger iOS on PRs (#1034)", () => {
  const { on } = readYaml(realFiles()[I]!) as { on: Record<string, { paths: string[] }> };
  const pr = on.pull_request!.paths;
  assert.ok(pr.every(path => !path.startsWith("!")));
  for (const path of [
    "design/copy/privacy/01-opening.md", "design/copy/faq.md", "design/copy/studio.md",
    "worker/src/pages/privacy/01-opening.ts", "worker/src/pages/terms.tsx", "worker/src/pages/face-credit.tsx",
    "worker/src/pages/faq.tsx", "worker/src/pages/home.tsx",
    "worker/src/admin/index.ts", "worker/src/admin/style.ts", "worker/src/admin/pages.ts", "worker/src/admin/feedback-store.ts",
    "worker/admin-ui/accounts.css", "worker/scripts/admin-assets.ts", "worker/src/for-studio.ts", "worker/src/studio-listing.ts",
    "worker/test/pages.test.ts", "worker/test/build.ts", "worker/test/crls.ts", "worker/test/face-pictures.ts",
    "worker/test/harness.ts", "worker/test-build/index.ts", "worker/site/_headers", "worker/wrangler.jsonc",
    "worker/src/future.ts", "studio/package.json", "web/test/e2e/redacted-slot.ts", "web/test/e2e/worker-site.ts",
    "web/test/fixtures/world.ts", "pnpm-lock.yaml", "cmd/iamreal-verify/main.go",
    // The site's pages and the face data behind the app's API (#1709): main verification runs iOS after merging.
    "worker/src/visitor.ts", "worker/src/pages/card-image.ts", "worker/src/pages/proof.ts", "worker/src/pages/proof-card.ts",
    "worker/src/faces.ts", "worker/src/face-list.ts",
  ]) {
    assert.equal(matchesPaths(pr, path), false, path);
  }
  assert.equal(matchesPaths(pr, "studio/src/index.ts"), false);
  for (const path of [
    "design/copy/app.json", "design/copy/app.md", "design/copy/card-proof.json", "design/copy/card-proof.md",
    "design/copy/card-proof/6-hang.md", "design/screens/proof-og-image.png", "docs/api/card-proof/face-preview.md",
    "web/test/app-backend.ts", "web/test/verify-ios-proofs.ts", "worker/test/ios-proof-recording.ts",
    "worker/src/api.ts", "worker/src/submission.ts", "worker/src/record-proof.ts", "worker/src/proof-log.ts",
    "worker/src/card-faces.ts",
    "worker/src/settings.ts", "worker/src/card-proofs-switch.ts", "worker/src/page-data.ts", "worker/src/slot-json.ts",
    "worker/src/counts.ts", "worker/src/feedback.ts", "worker/src/face-copies.ts", "design/face-contract.json",
    "worker/src/min-app.ts", "worker/src/rate-limit.ts", "worker/src/starts.ts",
  ]) {
    assert.ok(matchesPaths(pr, path), path);
  }
  assert.ok(matchesPaths(pr, "design/screens/proof-og-image-over.png"));
  for (const { key } of cachesOf(I)) {
    for (const input of cacheInputs(key)) assert.ok(matchesPaths(pr, input.replace(/\*\*$/, "file")), input);
  }
});

test("main verification runs every iOS job, whatever files the PR paths leave out (#1709)", () => {
  // The PR paths only decide whether a pull request starts checks-ios.yml. Main verification calls it
  // with a candidate and no condition, and the call has no paths (candidateProblems pins the same call).
  const call = jobsOf(VERIFIED_MAIN)["checks-ios"]!;
  assert.equal(call.uses, "./.github/workflows/checks-ios.yml");
  assert.deepEqual(call.with, { candidate: "${{ needs.verified-plan.outputs.sha }}" });
  assert.equal(call.if, undefined);
  const { on } = readYaml(realFiles()[I]!) as { on: Record<string, Record<string, Yaml>> };
  assert.deepEqual(Object.keys(on.workflow_call!).sort(), ["inputs", "outputs"]);
  const passed = (on.workflow_call!.outputs as Record<string, Record<string, string>>).passed!.value!;
  // The only job conditions: skip drafts, and verify the recording whether it passed or failed.
  // A new condition, such as one on the changed files, has to be added here on purpose.
  const conditions = new Set([
    undefined,
    "github.event.pull_request.draft != true",
    "always() && github.event.pull_request.draft != true",
    "always() && (needs.ios-card-proof.result == 'success' || needs.ios-card-proof.result == 'failure')",
  ]);
  for (const [id, job] of Object.entries(jobsOf(I))) {
    assert.ok(passed.includes(`jobs.${id}.result == 'success'`), `passed requires ${id}`);
    assert.ok(conditions.has(job.if as string | undefined), `${id}: ${String(job.if)}`);
    // A step may read what the changes job decided only to run unless it said false. On a candidate it
    // compares the commit with main before its push, and only check-app-test.sh follows that (#1789); every other
    // such step runs on a candidate whatever it said.
    for (const step of (job.steps ?? []) as Step[]) {
      if (!step.if?.includes("changes.outputs")) continue;
      if (step.run?.startsWith("./check-app-test.sh ")) assert.match(step.if, /^needs\.changes\.outputs\.reverse-tests != 'false'$/, `${id}: ${step.name}`);
      else assert.match(step.if, /^needs\.changes\.outputs\.[a-z-]+ != 'false' \|\| inputs\.candidate != ''$/, `${id}: ${step.name}`);
    }
  }
});

test("the paths of checks-ios.yml hold every file of the repository the iOS tests and check-app.sh read", () => {
  // Found by reading their source: `Repository.data("…")`, `.text("…")` and `.vectors("…")` in
  // ios/Tests/, and the paths check-app.sh compares the app's files with (`<name> <path>` lines
  // and "$repo/<path>"). A path put together some other way is not seen: this is a reminder, like
  // the one for checks-browser.yml.
  const read = new Set<string>();
  const tests = join(REPO, "ios", "Tests");
  for (const f of readdirSync(tests, { recursive: true, encoding: "utf8" })) {
    if (!/\.(swift|h)$/.test(f)) continue;
    const text = readFileSync(join(tests, f), "utf8");
    for (const m of text.matchAll(/Repository\.(?:data|text)\("([^"\\]+)"\)/g)) read.add(m[1]!);
    for (const m of text.matchAll(/(?:Repository\.)?vectors\("([^"\\]+)"\)/g)) read.add(`spec/vectors/${m[1]!}`);
    for (const m of text.matchAll(/: "((?:web|verifier|spec|design|device-core)\/[^"]+)"/g)) read.add(m[1]!);
  }
  const copyIndex = readFileSync(join(REPO, "design/copy/card-proof.md"), "utf8");
  for (const m of copyIndex.matchAll(/\]\((card-proof\/[a-z0-9-]+\.md)\)/g)) read.add(`design/copy/${m[1]!}`);
  const project = readFileSync(join(REPO, "ios/IamrealApp.xcodeproj/project.pbxproj"), "utf8");
  for (const m of project.matchAll(/path = "?\.\.\/(design\/[^";]+)"?;/g)) read.add(m[1]!);
  const check = readFileSync(join(REPO, "ios", "check-app.sh"), "utf8");
  for (const m of check.matchAll(/^\S+ ((?:web|verifier|design)\/\S+)$/gm)) read.add(m[1]!);
  for (const m of check.matchAll(/\$repo\/([A-Za-z0-9_.\/-]+)/g)) read.add(m[1]!);
  assert.ok(read.has("spec/vectors/scope.json") && read.has("circuits/card-proof/artifacts.sha256") && read.has("design/copy/app.md") && read.has("design/fonts/GenRyuMin2TW-B.otf"), `the check read the sources: ${[...read].join(", ")}`);
  assert.deepEqual([...read].filter((p) => !matchesPaths(IOS_PATHS, p)), []);
});

/** Follow literal relative imports, including import("..."), without running the modules. */
function checkRelativeImports(paths: readonly string[], entries: readonly string[], expected: readonly string[]): void {
  const queue = [...entries];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const path = queue.pop()!;
    if (seen.has(path)) continue;
    seen.add(path);
    const absolute = join(REPO, path);
    const source = readFileSync(absolute, "utf8").replace(/^import type\b[^;]+;/gm, "");
    for (const specifier of namesIn(source).specifiers) {
      if (!specifier.startsWith(".")) continue;
      const imported = resolve(dirname(absolute), specifier);
      if (existsSync(imported) && statSync(imported).isFile()) queue.push(relative(REPO, imported));
    }
  }
  for (const path of expected) assert.ok(seen.has(path), `the import scan reached ${path}`);
  assert.deepEqual([...seen].filter(path => !matchesPaths(paths, path)).sort(), []);
}

/**
 * Paths named by the active circuit scripts and tests. Read literal paths
 * in joins, URLs relative to a source file, relative imports, and shell
 * references beginning with $root. Toolchain-internal dependencies and
 * paths assembled at runtime are covered by the explicit workflow paths.
 */
function namedByCircuits(): Set<string> {
  const circuits = join(REPO, "circuits");
  const paths = new Set<string>();
  const add = (path: string): void => {
    const found = inRepo(path) ?? inRepo(dirname(path));
    if (found !== undefined) paths.add(found);
  };
  const strings = (args: string): string[] => [...args.matchAll(/"([^"]*)"/g)].map((x) => x[1]!);
  for (const f of trackedFiles("circuits")) {
    if (f.startsWith("circuits/noir/") || !/\.(?:mjs|cjs|js|sh)$/.test(f)) continue;
    const file = join(REPO, f);
    const text = readFileSync(file, "utf8");
    if (/\.(?:mjs|cjs|js)$/.test(f)) {
      for (const m of text.matchAll(/\bjoin\(\s*ROOT\s*((?:,\s*"[^"]*"\s*)+)/g)) add(resolve(circuits, ...strings(m[1]!)));
      for (const m of text.matchAll(/\bjoin\(\s*dirname\(fileURLToPath\(import\.meta\.url\)\)\s*((?:,\s*"[^"]*"\s*)+)/g)) add(resolve(dirname(file), ...strings(m[1]!)));
      const names = namesIn(text);
      for (const url of names.urls) add(resolve(dirname(file), url));
      for (const s of names.specifiers) if (s.startsWith(".")) add(resolve(dirname(file), s));
    } else {
      for (const m of text.matchAll(/\$root\/([A-Za-z0-9_./-]+)/g)) add(join(REPO, m[1]!));
      for (const m of text.matchAll(/\bcompare "([A-Za-z0-9_./-]+)/g)) add(join(REPO, m[1]!));
    }
  }
  return paths;
}

test("the paths of checks-circuits.yml hold every file of the repository the rebuild and the tests of circuits/ use", () => {
  const named = namedByCircuits();
  for (const p of ["circuits/tests/lib/run.mjs", "circuits/tests/vectors/card-proof.jsonl", "spec/vectors/poseidon7-t3.txt"]) assert.ok(named.has(p), `the check found ${p}: ${[...named].join(", ")}`);
  const missing = (list: readonly string[]): string[] => [...named].filter((p) => !holds(list, p));
  assert.deepEqual(missing(CIRCUITS_PATHS), []);
  // And a list without one of them is caught.
  assert.deepEqual(missing(CIRCUITS_PATHS.filter((p) => p !== "spec/vectors/poseidon7-t3.txt")), ["spec/vectors/poseidon7-t3.txt"]);
  // What is installed, and the workflow itself.
  for (const p of ["pnpm-lock.yaml", "pnpm-workspace.yaml", ".github/workflows/checks-circuits.yml"]) assert.ok(CIRCUITS_PATHS.includes(p), p);
});

test("the circuit check replays the circom standard answers without the retired toolchain", () => {
  const workflow = realFiles()[CIRCUITS_WORKFLOW]!;
  const lockfile = readFileSync(join(REPO, "pnpm-lock.yaml"), "utf8");
  const retiredTools = /\b(?:noir_js|nargo|bb|barretenberg)\b/i;
  assert.doesNotMatch(workflow, retiredTools);
  assert.doesNotMatch(lockfile, /@noir-lang\/|@aztec-foundation\/bb\.js/);
  assert.match(workflow, /run: CARD_PROOF_BUILD="\$RUNNER_TEMP\/card-proof" pnpm test/);
});

// Skipping by path (#206): the lists of the four required checks, the script that reads them, and
// what each check uses.

test("the required checks each have a path list with the common paths and supported patterns", () => {
  const files = realFiles();
  const withList = (check: string, list: readonly string[]): CheckLists => ({ ...CHECK_PATHS, [check]: list });
  const without = (check: string, path: string): CheckLists => {
    assert.ok(CHECK_PATHS[check]!.includes(path), `${check} has ${path}`);
    return withList(check, CHECK_PATHS[check]!.filter((p) => p !== path));
  };
  // Each altered set of lists is turned away, for what is wrong with the lists.
  for (const [what, lists] of Object.entries({
    "a list without the lockfile": without("typescript", "pnpm-lock.yaml"),
    "a list without the workflow": without("android", ".github/workflows/checks.yml"),
    "a list without these rules": without("device-core", "worker/test/workflows.ts"),
    "a pattern with one star, which the script does not read": withList("typescript", [...CHECK_PATHS.typescript!, "web/*.ts"]),
    "a pattern with ** in the middle": withList("typescript", [...CHECK_PATHS.typescript!, "web/**/x.ts"]),
    "a negated pattern": withList("go", [...CHECK_PATHS.go!, "!web/README.md"]),
    "a pattern from the root": withList("go", [...CHECK_PATHS.go!, "/cmd/**"]),
    "a pattern for everything": withList("go", [...CHECK_PATHS.go!, "**"]),
    "a pattern with a space, which would be two in the env": withList("go", [...CHECK_PATHS.go!, "cmd/a b"]),
    "no list for a check": Object.fromEntries(Object.entries(CHECK_PATHS).filter(([c]) => c !== "android")),
  })) {
    const problems = workflowProblems(files, lists);
    assert.ok(problems.some((x) => /is not in the list|invalid path pattern|not one for each required check/.test(x)), `${what}: ${problems.join("; ")}`);
  }
  // A file hashed into the key of a job's caches changes what the job restores: a pull request
  // that changes it runs the job. Each altered list leaves out one such file.
  for (const [check, list, file] of [
    ["device-core", CHECK_PATHS["device-core"]!.filter((p) => p !== ".github/workflows/cache.yml"), ".github/workflows/cache.yml"],
    ["android", CHECK_PATHS.android!.filter((p) => p !== ".github/workflows/cache.yml"), ".github/workflows/cache.yml"],
    ["android", CHECK_PATHS.android!.filter((p) => p !== "device-core/**"), "device-core/Cargo.lock"],
    ["android", CHECK_PATHS.android!.map((p) => (p === "android/**" ? "android/app/**" : p)), "android/gradle/verification-metadata.xml"],
    ["device-core", CHECK_PATHS["device-core"]!.map((p) => (p === "device-core/**" ? "device-core/checks/**" : p)), "device-core/rust-toolchain.toml"],
  ] as const) {
    const problems = workflowProblems(files, withList(check, list));
    assert.ok(problems.some((x) => x.includes(`${check}: ${file} is in the key of a cache the job restores, and not in the list`)), `${check} without ${file}: ${problems.join("; ")}`);
  }
  // A directory written without /**: the script takes it for one file's name, and it matches nothing.
  const isDirectory = (path: string): boolean => existsSync(join(REPO, path)) && statSync(join(REPO, path)).isDirectory();
  assert.ok(isDirectory("spec/vectors") && !isDirectory("go.mod"), "the check sees the repository's directories");
  for (const [check, path] of [
    ["go", "spec/vectors"],
    ["android", "device-core"],
    ["typescript", ".github/workflows"],
  ] as const) {
    const problems = pathsProblems(withList(check, [...CHECK_PATHS[check]!, path]), isDirectory);
    assert.ok(problems.some((x) => x.includes(`${check}: a directory without /**: ${path}`)), `${check} ${path}: ${problems.join("; ")}`);
  }
  assert.deepEqual(pathsProblems(CHECK_PATHS, isDirectory), []);
  for (const check of REQUIRED_CHECKS) {
    for (const p of [".github/workflows/checks.yml", ".github/workflows/changed-paths.sh", ".github/workflows/cache-summary.py", "**/.gitattributes", ".cargo/config.toml"]) {
      assert.ok(CHECK_PATHS[check]!.includes(p), `${check}: ${p}`);
    }
  }
  for (const check of ["go", "typescript", "device-core"]) {
    for (const p of ["pnpm-lock.yaml", "pnpm-workspace.yaml", "go.mod", "go.sum", ...ROOT_FILES]) {
      assert.ok(CHECK_PATHS[check]!.includes(p), `${check}: ${p}`);
    }
  }
  for (const check of ["typescript", "device-core"]) {
    for (const p of ["worker/test/workflows.ts", "worker/test/workflows.test.ts"]) assert.ok(CHECK_PATHS[check]!.includes(p), `${check}: ${p}`);
  }
});

test(".github/workflows/ holds the workflows and the scripts they run", () => {
  assert.deepEqual(readdirSync(WORKFLOWS_DIR).sort(), [...WORKFLOW_FILES, ...SCRIPTS].sort());
  // Like the workflows: printable ASCII only. They are read line by line with them (CONTRIBUTING.md).
  for (const f of SCRIPTS) assert.equal(/[^\x20-\x7e\n]/.exec(readFileSync(join(WORKFLOWS_DIR, f), "utf8")), null, f);
});

test("reverify.sh: prints the record count, time, invalid records, and diagnostic result", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-reverify-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // Record the arguments and simulate iamreal-verify's output and exit status.
  const fake = join(dir, "fake-verify");
  writeFileSync(fake, '#!/usr/bin/env bash\nprintf \'%s\\n\' "$@" > "$RUNNER_TEMP/args"\ncat "$FAKE_STDOUT"\necho "iamreal-verify: $FAKE_STDERR" >&2\nexit "$FAKE_EXIT"\n', { mode: 0o755 });
  writeFileSync(join(dir, "grep"), `#!/usr/bin/env bash
export PATH=$REAL_PATH
for file; do :; done
if [[ "$file" == "$RUNNER_TEMP/reverify-test.stderr.txt" ]]; then
  case $DIAGNOSTICS_READ in
    missing) rm "$file" ;;
    truncated)
      sed '$d' "$file" > "$file.truncated" && mv "$file.truncated" "$file"
      ;;
    error)
      grep "$@"
      echo "grep: simulated diagnostics read failure" >&2
      exit 2
      ;;
  esac
fi
exec grep "$@"
`, { mode: 0o755 });
  const stepOutput = join(dir, "github-output");
  const run = (stdout: string, stderr: string, exit: number, { diagnosticsRead = "", args = ["test", "https://test-data.iamreal.tw/"] } = {}) => {
    writeFileSync(join(dir, "stdout"), stdout);
    writeFileSync(stepOutput, "");
    return spawnSync("bash", [join(WORKFLOWS_DIR, REVERIFY_SCRIPT), ...args], {
      encoding: "utf8",
      env: { PATH: `${dir}:${process.env.PATH}`, REAL_PATH: process.env.PATH, DIAGNOSTICS_READ: diagnosticsRead, RUNNER_TEMP: dir, IAMREAL_VERIFY: fake, FAKE_STDOUT: join(dir, "stdout"), FAKE_STDERR: stderr, FAKE_EXIT: String(exit), GITHUB_OUTPUT: stepOutput },
    });
  };
  const state = "\nscope iamreal-test:public:0__________\n  cards:\n    E59ECJ4HET5FATK5W27W376YSBYA54YAQMTWD2AXHH8BQB9A74J0  last card proof 2026-11-25  ordinal 1\n      threads alice\n";

  // It passed: the count, the fingerprint and the time; not the list of every record and card.
  const counts = "proof randomness: 2 verified, 2 checked, 0 retransmitted, 0 incomplete";
  const summary = `${counts}, 0 warnings`;
  const repeatedSummary = `${counts}, 1 warnings`;
  const passed = run(`log file: valid\nrecords: 2\nfingerprint: ${"ab".repeat(32)}\n\nrecords:\n  1 valid threads first\n  2 valid threads refresh\n${state}`, `every fingerprint is the proof log's\niamreal-verify: ${summary}\n\n`, 0);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, new RegExp(`^log file: valid\nrecords: 2\nfingerprint: ${"ab".repeat(32)}\nreverify: the test proof log at https://test-data\\.iamreal\\.tw/ passed: exit code 0, \\d+ seconds\n$`));
  assert.match(passed.stderr, /every fingerprint is the proof log's/);
  assert.equal(readFileSync(stepOutput, "utf8"), "");
  assert.deepEqual(readFileSync(join(dir, "args"), "utf8").split("\n").slice(0, 8), [
    "-spartan-verify", join(dir, "spartan-verify/release/spartan-verify"), "-vk-dir", join(dir, "card-proof/vk"),
    "-proof-log", "test", "-data", "https://test-data.iamreal.tw/",
  ]);

  const warning = "warning: repeated proof randomness: ipa_proof_outer.delta in records 1, 2";
  const batch = "log file: valid\nrecords: 2\nfingerprint: ab\n";
  const repeated = run(batch, `${warning}\niamreal-verify: ${repeatedSummary}`, 0);
  assert.equal(repeated.status, 0);
  assert.match(repeated.stdout, /passed: exit code 0/);
  assert.ok(repeated.stderr.includes(warning));
  assert.equal(readFileSync(stepOutput, "utf8"), "repeated-randomness=true\n");

  const lateDiagnostics = run(batch, `${summary}\niamreal-verify: diagnostics after the summary`, 0);
  assert.equal(lateDiagnostics.status, 2, lateDiagnostics.stdout);
  assert.match(lateDiagnostics.stdout, /proof randomness check incomplete/);
  assert.equal(readFileSync(stepOutput, "utf8"), "");

  const truncated = run(batch, `${warning}\niamreal-verify: ${repeatedSummary}`, 0, { diagnosticsRead: "truncated" });
  assert.equal(truncated.status, 2, truncated.stdout);
  assert.match(truncated.stdout, /proof randomness check incomplete/);
  assert.ok(truncated.stderr.includes(repeatedSummary));
  assert.equal(readFileSync(stepOutput, "utf8"), "");

  for (const mismatchedWarnings of [repeatedSummary, `${warning}\niamreal-verify: ${summary}`]) {
    const mismatched = run(batch, mismatchedWarnings, 0);
    assert.equal(mismatched.status, 2, mismatched.stdout);
    assert.match(mismatched.stdout, /proof randomness check incomplete/);
    assert.equal(readFileSync(stepOutput, "utf8"), "");
  }

  const replayed = run(batch, "proof randomness: 2 verified, 1 checked, 1 retransmitted, 0 incomplete, 0 warnings", 0);
  assert.equal(replayed.status, 0, replayed.stderr);
  assert.equal(readFileSync(stepOutput, "utf8"), "");
  const emptyBatch = "log file: valid\nrecords: 0\nfingerprint: ab\n";
  const emptySummary = "proof randomness: 0 verified, 0 checked, 0 retransmitted, 0 incomplete, 0 warnings";
  const empty = run(emptyBatch, emptySummary, 0);
  assert.equal(empty.status, 0, empty.stderr);
  assert.equal(readFileSync(stepOutput, "utf8"), "");

  for (const [diagnosticsRead, stdout, stderr] of [
    ["missing", batch, summary],
    ["error", batch, `${warning}\niamreal-verify: ${repeatedSummary}`],
    ["error", emptyBatch, emptySummary],
  ] as const) {
    const unreadDiagnostics = run(stdout, stderr, 0, { diagnosticsRead });
    assert.equal(unreadDiagnostics.status, 2, `diagnostics ${diagnosticsRead}: ${unreadDiagnostics.stdout}\n${unreadDiagnostics.stderr}`);
    assert.match(unreadDiagnostics.stdout, /could not be checked \(proof randomness check incomplete; see diagnostics above\): exit code 2/);
    assert.equal(readFileSync(stepOutput, "utf8"), "");
  }
  for (const badSummary of [
    "",
    counts,
    "proof randomness: 1 verified, 2 checked, 0 retransmitted, 0 incomplete, 0 warnings",
    "proof randomness: 2 verified, 1 checked, 0 retransmitted, 0 incomplete, 0 warnings",
    "proof randomness: 2 verified, 1 checked, 0 retransmitted, 1 incomplete, 0 warnings",
    `${summary}\niamreal-verify: ${summary}`,
  ]) {
    const uncheckedSummary = run(batch, badSummary, 0);
    assert.equal(uncheckedSummary.status, 2, `diagnostics ${JSON.stringify(badSummary)}: ${uncheckedSummary.stdout}\n${uncheckedSummary.stderr}`);
    assert.match(uncheckedSummary.stdout, /could not be checked \(proof randomness check incomplete; see diagnostics above\): exit code 2/);
    assert.equal(readFileSync(stepOutput, "utf8"), "");
  }
  const emptyWithoutSummary = run(emptyBatch, "", 0);
  assert.equal(emptyWithoutSummary.status, 2, emptyWithoutSummary.stdout);
  assert.match(emptyWithoutSummary.stdout, /proof randomness check incomplete/);
  assert.equal(readFileSync(stepOutput, "utf8"), "");

  const incomplete = "proof randomness check incomplete for record 3";
  const unchecked = run("log file: valid\nrecords: 3\nfingerprint: ab\n", `${incomplete}\niamreal-verify: ${warning}`, 0);
  assert.equal(unchecked.status, 2);
  assert.match(unchecked.stdout, /could not be checked \(proof randomness check incomplete; see diagnostics above\): exit code 2/);
  assert.ok(unchecked.stderr.includes(incomplete));
  assert.equal(readFileSync(stepOutput, "utf8"), "");

  // A record that is not valid: which, and why; the job fails.
  const invalid = run(`log file: valid\nrecords: 3\nfingerprint: ${"cd".repeat(32)}\n\nrecords:\n  1 valid threads first\n  2 invalid proof (spartan-verify rejected)\n  3 invalid daily_limit\n${state}`, `${warning}\niamreal-verify: ${incomplete}\ncard-state/2026-11-26.jsonl: card x is different`, 1);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stdout, /^records: 3\n/m);
  assert.match(invalid.stdout, /^  2 invalid proof \(spartan-verify rejected\)\n  3 invalid daily_limit\nreverify: the test proof log at \S+ DID NOT PASS .*: exit code 1, \d+ seconds\n$/m);
  assert.doesNotMatch(invalid.stdout, /1 valid|scope|alice/);
  assert.match(invalid.stderr, /card x is different/);
  assert.ok(invalid.stderr.includes(incomplete));
  assert.equal(readFileSync(stepOutput, "utf8"), "");

  // A proof log that is broken: the line and the code.
  const broken = run("log file: broken at line 1001: directory (a file is missing)\n", "", 1);
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /^log file: broken at line 1001: directory \(a file is missing\)\nreverify: .* DID NOT PASS/);

  // It could not be checked: said as that, and the job fails too, so that someone looks.
  const unread = run("", "proof-log/fingerprints.jsonl: 503", 2, { args: ["production", "https://data.iamreal.tw/"] });
  assert.equal(unread.status, 2);
  assert.match(unread.stdout, /^reverify: the production proof log at https:\/\/data\.iamreal\.tw\/ could not be checked \(not a failure of the proof log; the next run starts over\): exit code 2, \d+ seconds\n$/);
  assert.match(unread.stderr, /fingerprints\.jsonl: 503/);

  // It did not run to its end (here: no such file): not said to be one of the two above.
  const missing = spawnSync("bash", [join(WORKFLOWS_DIR, REVERIFY_SCRIPT), "test", "https://test-data.iamreal.tw/"], { encoding: "utf8", env: { PATH: process.env.PATH, RUNNER_TEMP: dir, IAMREAL_VERIFY: join(dir, "none") } });
  assert.equal(missing.status, 127);
  assert.match(missing.stdout, /did not run to its end .*: exit code 127, \d+ seconds\n$/);
  // Without what it reads from the environment it stops as "could not be checked", not as a proof log that did not pass.
  assert.equal(spawnSync("bash", [join(WORKFLOWS_DIR, REVERIFY_SCRIPT), "test", "https://test-data.iamreal.tw/"], { encoding: "utf8", env: { PATH: process.env.PATH } }).status, 2);

  // Without its two arguments it does not run iamreal-verify.
  rmSync(join(dir, "args"));
  assert.equal(spawnSync("bash", [join(WORKFLOWS_DIR, REVERIFY_SCRIPT), "test"], { encoding: "utf8", env: { PATH: process.env.PATH, RUNNER_TEMP: dir, IAMREAL_VERIFY: fake } }).status, 2);
  assert.ok(!existsSync(join(dir, "args")));
});

/** Files at the root that are not there now, and that would change builds or checkout if a pull request added them. */
const ROOT_FILES = [".npmrc", ".pnpmfile.cjs", "package.json", "go.work", "go.work.sum", ".cargo/config.toml", ".gitattributes"];

/** What the changes job of checks.yml, or of checks-ios.yml, is given to decide: `CHECKS` and the `*_PATHS` of its env. */
function listsOfTheChangesJob(file: string = C, checks: readonly string[] = REQUIRED_CHECKS): Record<string, string> {
  const doc = readYaml(realFiles()[file]!) as { jobs: Record<string, { env: Record<string, string> }> };
  const lists = Object.fromEntries(Object.entries(doc.jobs[CHANGES_JOB]!.env).filter(([k]) => k === "CHECKS" || k.endsWith("_PATHS")));
  assert.deepEqual(lists.CHECKS, checks.join(" "));
  assert.deepEqual(Object.keys(lists), ["CHECKS", ...checks.map(pathsEnvName)]);
  if (file === C) {
    const { STUDIO_FILES, ADMIN_FILES } = doc.jobs[CHANGES_JOB]!.env;
    return { ...lists, STUDIO_FILES: STUDIO_FILES!, ADMIN_FILES: ADMIN_FILES! };
  }
  return lists;
}

test("changed-paths.sh filters PRs by path, skips heavy checks in the queue and runs every candidate check (#1652)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-changed-paths-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gitEnv = {
    PATH: process.env.PATH ?? "",
    HOME: dir,
    TMPDIR: dir,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "a",
    GIT_AUTHOR_EMAIL: "a@example.invalid",
    GIT_COMMITTER_NAME: "a",
    GIT_COMMITTER_EMAIL: "a@example.invalid",
  };
  const repo = join(dir, "repo");
  mkdirSync(repo);
  const git = (...args: string[]): string => execFileSync("git", args, { cwd: repo, env: gitEnv, encoding: "utf8" }).trim();
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const commit = (message: string): string => {
    git("add", "--all");
    git("commit", "--quiet", "--message", message);
    return git("rev-parse", "HEAD");
  };
  git("init", "--quiet", "--initial-branch=main");
  for (const f of ["README.md", "crl/old.go", "device-core/gone.rs", "web/page.ts", "docs/a.md", "worker/src/admin/frame.tsx", "design/copy/card-proof/1-before.md", "worker/test/native-verifier.ts"]) write(f, "1\n");
  const fork = commit("where the pull request starts");
  // The base branch moves on after the pull request started: that change is not the pull request's.
  write("web/page.ts", "2\n");
  write("android/new.kt", "2\n");
  const base = commit("the base branch, later");

  const script = join(WORKFLOWS_DIR, CHANGED_PATHS_NAME);
  const lists = listsOfTheChangesJob();
  let n = 0;
  const run = (env: Record<string, string>, given: Record<string, string> = lists): { status: number | null; outputs: Record<string, string>; log: string } => {
    const output = join(dir, `output-${n++}`);
    writeFileSync(output, "");
    const r = spawnSync("bash", [script], { cwd: repo, env: { ...gitEnv, ...given, GITHUB_OUTPUT: output, ...env }, encoding: "utf8" });
    const lines = readFileSync(output, "utf8").split("\n").filter(Boolean);
    return { status: r.status, outputs: Object.fromEntries(lines.map((l) => l.split("=") as [string, string])), log: r.stdout + r.stderr };
  };
  const ALL = [...REQUIRED_CHECKS];
  const every = (value: string): Record<string, string> => Object.fromEntries(ALL.map((c) => [c, value]));
  type Op = (() => void) | string;
  const remove = (path: string) => (): void => rmSync(join(repo, path));
  const move = (from: string, to: string) => (): void => {
    mkdirSync(dirname(join(repo, to)), { recursive: true });
    renameSync(join(repo, from), join(repo, to));
  };
  // No diff or path lists are needed for a merge group.
  const queued = run({ EVENT_NAME: "merge_group" }, { CHECKS: ALL.join(" ") });
  assert.equal(queued.status, 0, queued.log);
  assert.deepEqual(queued.outputs, every("false"));

  // Each case gives the operations and the PR checks.
  const cases: [string, Op[], string[]][] = [
    ["documents only", ["docs/b.md", "README.md", "docs/adr/0001-x.md", "CONTRIBUTING.md"], []],
    ["the GitHub PR template", [".github/pull_request_template.md"], ["typescript"]],
    ...["README.md", "readme", "ReadMe.rst"].map((file): [string, Op[], string[]] => [
      `a GitHub front-page override named ${file}`, [`.github/${file}`], ["typescript"],
    ]),
    ["the workflows' README and the files of docs/ it lists, whose index worker/'s tests read", [".github/docs/README.md", ".github/docs/caches.md"], ["typescript"]],
    ["a new document that the workflow index must list", [".github/docs/new.md"], ["typescript"]],
    ["a document whose name has a space and characters outside ASCII", ["docs/文件 說明.md"], []],
    ["a vector whose name has a space and characters outside ASCII", ["spec/vectors/文 件.json"], ALL],
    ["the workflow rules", ["worker/test/workflows.ts"], ["typescript", "device-core"]],
    ["the workflow tests", ["worker/test/workflows.test.ts"], ["typescript", "device-core"]],
    ["both contracts and a go-worker input", ["worker/test/workflows.ts", "worker/test/workflows.test.ts", "worker/test/harness.ts"], ["go", "typescript", "device-core"]],
    ["a go-worker input renamed to a contract", [move("worker/test/native-verifier.ts", "worker/test/workflows.ts")], ["go", "typescript", "device-core"]],
    ["admin copy mixed with Worker code", ["design/copy/admin.md", "worker/src/x.ts"], ["go", "typescript"]],
    ["an unrelated API document", ["docs/api/card-proof/other.md"], ["typescript"]],
    ["an unrelated timeline", ["design/motion/other.json"], ["typescript"]],
    ["new website copy", ["design/copy/new.md"], ["go", "typescript"]],
    ["the app copy", ["design/copy/app.json"], ["go", "typescript", "android"]],
    ["card proof copy mixed with studio", ["design/copy/card-proof.json", "studio/src/pages.ts"], ["go", "typescript", "android"]],
    ["copy moved out of the JVM inputs", [move("design/copy/card-proof/1-before.md", "design/copy/admin.md")], ["go", "typescript", "android"]],
    ["go.mod", ["go.mod"], ["go", "typescript", "device-core"]],
    ["a Go file at the root", ["new.go"], ["go", "typescript"]],
    ["a Go file in a previously unlisted directory", ["docs/review/new.go"], ["go", "typescript"]],
    ["the legacy Cargo config at the root", [".cargo/config"], []],
    ["a Go vendor manifest", ["vendor/modules.txt"], []],
    ["a Cargo workspace at the root", ["Cargo.toml"], []],
    ["Git checkout attributes in a subdirectory", ["design/.gitattributes"], ALL],
    ["a nested module that changes which packages Go finds", ["docs/review/go.mod"], ["go"]],
    ["a non-Go file in that directory", ["docs/review/new.go.md"], []],
    ["a go.mod that is not the root's", ["docs/go.mod"], ["go"]],
    ["the lockfile", ["pnpm-lock.yaml"], ["go", "typescript", "device-core"]],
    ["the workflow", [".github/workflows/checks.yml"], ALL],
    ["the script", [".github/workflows/changed-paths.sh"], ALL],
    ["another workflow", [".github/workflows/checks-ios.yml"], ["typescript"]],
    ["the workflow that saves the caches the device-core and android jobs restore", [".github/workflows/cache.yml"], ["typescript", "device-core", "android"]],
    ["the Worker", ["worker/src/x.ts"], ["go", "typescript"]],
    ["the proof helper of the Worker", ["worker/test/proofs.ts"], ["go", "typescript"]],
    ["the real Worker proof test", ["worker/test/records-real.test.ts"], ["go", "typescript"]],
    ["the script that runs the Worker verifier tests", ["worker/test/check-worker-verifier.sh"], ["go", "typescript"]],
    ["the Worker test build", ["worker/test-build/index.ts"], ["go", "typescript"]],
    ["reading a card proof submission", ["worker/src/submission.ts"], ["go", "typescript"]],
    ["verifying the declaration in a card proof", ["worker/src/record-proof.ts"], ["go", "typescript"]],
    ["the protocol's account checks and proof log format", ["protocol/src/record.ts"], ["go", "typescript"]],
    ["the proof log's publication", ["worker/src/proof-log.ts"], ["go", "typescript"]],
    ["an admin change with shared code", ["worker/src/admin/redactions.ts", "worker/src/index.ts"], ["go", "typescript"]],
    ["a new file in the admin directory", ["worker/src/admin/new.ts"], ["go", "typescript"]],
    ["studio with an unclassified path", ["studio/src/index.ts", "unknown.md"], ["typescript"]],
    ["Studio and shared inventory", ["design/screens/studio.md", "design/screens/README.md"], ["typescript"]],
    ["Studio and shared reader", ["web/test/studio-widths.ts", "web/test/screen-list.ts"], ["typescript"]],
    ["another inventory", ["design/screens/studio-extra.md"], ["typescript"]],
    ["studio with a shared file", ["studio/src/index.ts", "pnpm-lock.yaml"], ["go", "typescript", "device-core"]],
    ["inside to outside", [move("worker/src/admin/frame.tsx", "worker/src/visitor.ts")], ["go", "typescript"]],
    ["outside to inside", [move("crl/old.go", "studio/src/account.ts")], ["go", "typescript"]],
    ...[
      "worker/src/slot-json.ts", "worker/src/card-table.ts", "worker/src/local-cache.ts", "worker/src/headers.ts",
      "worker/scripts/deploy-environment.ts", "worker/test/native-verifier.ts",
      "worker/scripts/deploy-build-checks.ts", "worker/scripts/face-css.ts",
      "worker/scripts/issuers-in-spec.ts", "worker/scripts/proof-page.ts",
      "worker/site/_headers", "worker/tsconfig.json",
    ].map((file): [string, Op[], string[]] => [`a go-worker input at ${file}`, [file], ["go", "typescript"]]),
    ["a font enumerated by the Worker build", ["design/fonts/web/font.woff2"], ["go", "typescript"]],
    ...[".npmrc", ".pnpmfile.cjs", ".pnpmfile.js", ".pnpmfile.mjs"].map((file): [string, Op[], string[]] => [
      `a package config outside the workspace at ${file}`, [`docs/review/${file}`], ["typescript"],
    ]),
    ...[".pnpmfile.js", ".pnpmfile.mjs"].map((file): [string, Op[], string[]] => [
      `a root pnpm hook at ${file}`, [file], ["go", "typescript"],
    ]),
    ["a pnpm patch file", ["patches/dependency.patch"], ["go", "typescript"]],
    ...["rustfmt.toml", ".rustfmt.toml", "clippy.toml", ".clippy.toml"].map((file): [string, Op[], string[]] => [
      `a workspace-wide Rust lint or formatting config at ${file}`, [file], ["device-core"],
    ]),
    ["the Android theme tokens", ["design/tokens.json"], ["typescript", "android"]],
    ["the face geometry contract shared with the Worker", ["design/face-contract.json"], ["go", "typescript", "android"]],
    ["the reference crop for Android card tests", ["design/screens/proof-og-image-over.png"], ["typescript", "android"]],
    ["the page", ["web/src/x.ts"], ["typescript"]],
    ["the page's document whose headers worker/'s tests read", ["web/docs/page-headers.md"], ["typescript"]],
    ["the app for Android", ["android/app/x.kt"], ["typescript", "android"]],
    ["the app for iOS", ["ios/x.swift"], ["typescript"]],
    ["the Rust core", ["device-core/checks/src/x.rs"], ["go", "typescript", "device-core", "android"]],
    ["a file of the Rust core deleted", [remove("device-core/gone.rs")], ["go", "typescript", "device-core", "android"]],
    ["a Go file moved out to docs/: it counts under its old name", [move("crl/old.go", "docs/old.go")], ["go", "typescript"]],
    ["the copy", ["design/copy/app.md"], ["go", "typescript", "android"]],
    ["the index of the description of the API, which test/docs-index.test.ts reads", ["docs/api/card-proof.md"], ["typescript"]],
    ["the description of the API that says where the card is on its image", ["docs/api/card-proof/face-preview.md"], ["typescript", "android"]],
    ["a specification", ["spec/record-rules.md"], ["go", "typescript", "device-core"]],
    ["the old browser circuits", ["web/circuits/x.json"], ["typescript", "device-core"]],
    ["the pinned download script", ["circuits/download.sh"], ["go", "typescript", "device-core", "android"]],
    ["the shared Ubuntu host dependencies installer", ["android/install-ci-host-deps.sh"], ["typescript", "device-core", "android"]],
    ["the circom circuit artifacts", ["circuits/card-proof/artifacts.sha256"], ["go", "typescript", "device-core", "android"]],
    ["a directory whose name starts like one of a list", ["specs/x.md", "webx/y.ts", "cmd.md"], []],
    ["an unclassified file after a known Worker path", ["worker/src/x.ts", "zzz/unclassified.md"], ["go", "typescript"]],
    ["each path is known to a different check", ["clippy.toml", "web/src/x.ts"], ["typescript", "device-core"]],
    ...ROOT_FILES.map((f): [string, Op[], string[]] => [`${f} at the root`, [f], [".cargo/config.toml", ".gitattributes"].includes(f) ? ALL : ["go", "typescript", "device-core"]]),
    ["a package.json and a .cargo/config.toml that are not the root's", ["docs/package.json", "docs/.cargo/config.toml"], []],
    ["nothing", [], []],
  ];
  let head = fork;
  for (const [what, ops, runs] of cases) {
    git("checkout", "--quiet", "--force", "-B", "pr", fork);
    git("clean", "--quiet", "-fd");
    for (const op of ops) typeof op === "string" ? write(op, "changed\n") : op();
    head = ops.length === 0 ? fork : commit(what);
    const pr = run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head });
    assert.equal(pr.status, 0, `${what}: ${pr.log}`);
    assert.deepEqual(pr.outputs, Object.fromEntries(ALL.map((c) => [c, String(runs.includes(c))])), `${what}: ${pr.log}`);
    // The rules' own reading of the lists says the same.
    const changed = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", `${base}...${head}`], { cwd: repo, env: gitEnv, encoding: "utf8" }).split("\0").filter(Boolean);
    assert.deepEqual(
      ALL.filter((c) => changed.some((f) => matchesPaths(CHECK_PATHS[c]!, f))),
      runs,
      what,
    );
  }

  // Only a nonempty diff entirely inside the exact lists can narrow the TypeScript suite.
  for (const [what, files, scope] of [
    ["studio", ["studio/src/index.ts", "studio/test/works.test.ts", "design/copy/studio.md"], "studio"],
    ["admin", ["worker/src/admin/redactions.ts", "worker/admin-ui/faces.tsx", "design/copy/admin.md"], "admin"],
    ["both", ["studio/src/index.ts", "worker/admin-ui/accounts.css"], "both"],
    ["Studio inventory", ["design/screens/studio.md"], "studio"],
    ["Studio widths", ["web/test/studio-widths.ts"], "studio"],
    ["studio browser", ["web/test/worker-studio.ts"], "studio"],
    ["shared frame", ["worker/src/admin/frame.tsx"], "both"],
  ] as const) {
    git("checkout", "--quiet", "--force", "-B", "pr", fork);
    for (const file of files) write(file, "changed\n");
    const tip = commit(what);
    const result = run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: tip });
    assert.equal(result.status, 0, result.log);
    assert.deepEqual(result.outputs, { ...every("false"), typescript: "true", backoffice: scope, "backoffice-web": String(files.some((file) => file.startsWith("web/"))) }, result.log);
    assert.deepEqual(run({ EVENT_NAME: "push", BASE_SHA: fork, HEAD_SHA: tip }).outputs, every("true"));
  }

  // A file name is the pull request's to choose: one with a new line and `::` in it must not reach
  // the log as a line of its own, where the runner would take it for a workflow command.
  git("checkout", "--quiet", "--force", "-B", "pr", fork);
  git("clean", "--quiet", "-fd");
  write("spec/x\n::error::made up.md", "changed\n");
  write("docs/y\n::add-mask::z.md", "changed\n");
  const oddHead = commit("file names with a new line");
  const oddPR = run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: oddHead });
  assert.deepEqual(oddPR.outputs, { go: "true", typescript: "true", "device-core": "true", android: "false" });
  assert.equal(oddPR.status, 0, oddPR.log);
  assert.deepEqual(
    oddPR.log.split("\n").filter((l) => !/^(go|typescript|device-core|android): (runs|skipped) \(/.test(l) && l !== ""),
    [],
    oddPR.log,
  );
  assert.ok(!/[^\x20-\x7e\n]/.test(oddPR.log) && oddPR.log.includes("spec/x"), oddPR.log);
  git("checkout", "--quiet", "--force", "-B", "pr", fork);
  git("clean", "--quiet", "-fd");
  head = fork;

  // Even with endpoints and both known and unknown paths, the queue skips
  // all four jobs. Full verification of the same change runs them all.
  const group = run({ EVENT_NAME: "merge_group", BASE_SHA: base, HEAD_SHA: oddHead });
  assert.equal(group.status, 0, group.log);
  assert.deepEqual(group.outputs, every("false"), group.log);
  const candidate = { EVENT_NAME: "candidate", BASE_SHA: base, HEAD_SHA: oddHead };
  assert.deepEqual(run(candidate).outputs, every("true"));
  assert.deepEqual(run(candidate, listsOfTheChangesJob(I, [IOS_REVERSE_TESTS])).outputs, { [IOS_REVERSE_TESTS]: "true" });

  // Other events run every check even with no commits to compare.
  assert.deepEqual(run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head }).outputs, every("false"));
  assert.deepEqual(run({ EVENT_NAME: "push", BASE_SHA: base, HEAD_SHA: head }).outputs, every("true"));
  for (const event of ["push", "workflow_dispatch", "candidate"]) {
    const other = run({ EVENT_NAME: event });
    assert.equal(other.status, 0, other.log);
    assert.deepEqual(other.outputs, every("true"), other.log);
  }

  // Run the browser workflow's actual pipeline, including its pipefail on a bad diff.
  const browser = (event: string, tip: string, candidate = "") => {
    const output = join(dir, `browser-${n++}`);
    const result = spawnSync("bash", ["-eo", "pipefail", "-c", commandOf(B, "changes", "Select browser tests and their screens")], {
      cwd: repo, encoding: "utf8", env: { ...gitEnv, CANDIDATE: candidate, GITHUB_EVENT_NAME: event, BASE_SHA: beforeRename, HEAD_SHA: tip, GITHUB_OUTPUT: output },
    });
    return { status: result.status, output: readFileSync(output, "utf8") };
  };
  git("checkout", "--quiet", "--force", "-B", "pr", fork);
  write(BROWSER_SELECTOR, readFileSync(join(REPO, BROWSER_SELECTOR), "utf8"));
  write("worker/src/admin/arrange-page.ts", "first");
  const beforeRename = commit("include browser selector and admin page");
  move("worker/src/admin/arrange-page.ts", "studio/src/style.ts")();
  const afterRename = commit("a rename between back offices");
  assert.deepEqual(browser("pull_request", afterRename, afterRename), browser("workflow_dispatch", afterRename));
  assert.deepEqual(browser("pull_request", afterRename), { status: 0, output: 'tests=["test:worker:admin test:worker:studio"]\nscreens=studio maintainer\npages=false\n' });
  for (const event of ["push", "workflow_dispatch"]) {
    assert.deepEqual(browser(event, afterRename, event === "push" ? afterRename : ""), { status: 0, output: `tests=${JSON.stringify(browserSelection().parts)}\nscreens=pages card-proof studio maintainer\npages=true\n` });
  }
  assert.notEqual(browser("pull_request", "missing").status, 0);

  // The changes job of checks-ios.yml (#1084): the same script, with its one list. The reverse test steps
  // run when the pull request changes a file of that list, and on every other event.
  const iosLists = listsOfTheChangesJob(I, [IOS_REVERSE_TESTS]);
  const iosCases: [string, string[], boolean][] = [
    ["a source of the app", ["ios/App/Screens.swift"], false],
    ["a test of the app", ["ios/Tests/CardProofTests.swift"], false],
    ["the script that builds the core, and the core", ["ios/build-core.sh", "device-core/checks/src/x.rs"], false],
    ["a document of ios/", ["ios/docs/build-checks.md"], false],
    ["a file whose name starts like one of the list", ["ios/check-app.sh.md", "ios/Configs/x", "ios/App/Bridge.hpp"], false],
    ["the check of the app", ["ios/check-app.sh"], true],
    ["the test of the check of the app", ["ios/check-app-test.sh"], true],
    ["the check of the archive", ["ios/check-archive.sh"], true],
    ["the test of the check of the archive", ["ios/check-archive-test.sh"], true],
    ["the script that archives", ["ios/archive.sh"], true],
    ["a setting of the build", ["ios/Config/Shared.xcconfig"], true],
    ["the project file", ["ios/IamrealApp.xcodeproj/project.pbxproj"], true],
    ["the privacy manifest", ["ios/App/PrivacyInfo.xcprivacy"], true],
    ["the app's bridging header", ["ios/App/Bridge.h"], true],
    ["the tests' bridging header", ["ios/Tests/Bridge.h"], true],
    ["the file of the core that has the name the tests of the check look for", ["device-core/prover/src/lib.rs"], true],
    ["the header of the core's functions for tests", ["device-core/include/iamreal_device_core_testing.h"], true],
    ["another source and another header of the core", ["device-core/prover/src/proof.rs", "device-core/include/iamreal_device_core.h"], false],
    ["the workflow", [".github/workflows/checks-ios.yml"], true],
    ["the script", [".github/workflows/changed-paths.sh"], true],
    ["the rules, with a source of the app", ["worker/test/workflows.ts", "ios/App/Screens.swift"], true],
    ["the rules' tests, with a source of the app", ["worker/test/workflows.test.ts", "ios/App/Screens.swift"], true],
  ];
  for (const [what, files, runs] of iosCases) {
    git("checkout", "--quiet", "--force", "-B", "pr", fork);
    git("clean", "--quiet", "-fd");
    for (const f of files) write(f, "changed\n");
    const r = run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: commit(what) }, iosLists);
    assert.equal(r.status, 0, `${what}: ${r.log}`);
    assert.deepEqual(r.outputs, { [IOS_REVERSE_TESTS]: String(runs) }, `${what}: ${r.log}`);
    assert.equal(files.some((f) => matchesPaths(IOS_REVERSE_TESTS_PATHS, f)), runs, what);
  }
  git("checkout", "--quiet", "--force", "-B", "pr", fork);
  git("clean", "--quiet", "-fd");
  // When started by hand, and for the candidates of checks.yml, they always run; `head` here changes nothing of the list.
  assert.deepEqual(run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head }, iosLists).outputs, { [IOS_REVERSE_TESTS]: "false" });
  for (const event of ["candidate", "workflow_dispatch"]) assert.deepEqual(run({ EVENT_NAME: event, BASE_SHA: "", HEAD_SHA: "" }, iosLists).outputs, { [IOS_REVERSE_TESTS]: "true" }, event);
  // On main (#1789): the commit against main before the push, every merge of the push included. A change of the
  // list before the push does not count. A run not started by a push (a retry by hand) has no such commit and runs them.
  git("checkout", "--quiet", "--force", "-B", "main-line", base);
  write("ios/check-app.sh", "changed earlier\n");
  const earlier = commit("an earlier commit of main changes the list");
  git("checkout", "--quiet", "--force", "-B", "topic", earlier);
  write("ios/App/Screens.swift", "a source of the app\n");
  commit("the branch, off the list");
  git("checkout", "--quiet", "main-line");
  git("merge", "--quiet", "--no-ff", "--no-edit", "topic");
  const offList = git("rev-parse", "HEAD");
  git("checkout", "--quiet", "--force", "-B", "topic", offList);
  write("ios/Config/Shared.xcconfig", "changed\n");
  commit("the branch, on the list");
  git("checkout", "--quiet", "main-line");
  write("README.md", "main moves on\n");
  commit("main moves on");
  git("merge", "--quiet", "--no-ff", "--no-edit", "topic");
  const onList = git("rev-parse", "HEAD");
  const pushes: [string, string, string, boolean][] = [
    ["a push of the merge of a branch off the list", earlier, offList, false],
    ["a push of the merge of a branch on the list", offList, onList, true],
    ["a push of two commits, the last off the list and the first on it", base, offList, true],
    ["a push of a commit that changes the list", base, earlier, true],
    ["a retry by hand, with no push", "", offList, true],
  ];
  for (const [what, before, sha, runs] of pushes) {
    const r = run({ EVENT_NAME: "candidate-by-path", BASE_SHA: before, HEAD_SHA: sha }, iosLists);
    assert.equal(r.status, 0, `${what}: ${r.log}`);
    assert.deepEqual(r.outputs, { [IOS_REVERSE_TESTS]: String(runs) }, `${what}: ${r.log}`);
  }
  // A missing commit fails the changes job. The job conditions then skip ios-tests and ios-builds.
  for (const [before, sha] of [[earlier, ""], ["0123456789abcdef0123456789abcdef01234567", offList]]) assert.notEqual(run({ EVENT_NAME: "candidate-by-path", BASE_SHA: before!, HEAD_SHA: sha! }, iosLists).status, 0, `${before} ${sha}`);
  git("checkout", "--quiet", "--force", "-B", "pr", fork);
  git("clean", "--quiet", "-fd");

  // A bad comparison fails the changes job. The job conditions then run every check.
  const pr = { EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head };
  const unavailable = "0123456789abcdef0123456789abcdef01234567";
  const { ANDROID_PATHS: _android, ...withoutAndroid } = lists;
  const failures: [string, Record<string, string>, Record<string, string>?][] = [
    ["a base commit that is not there", { ...pr, BASE_SHA: unavailable }],
    ["no base commit", { ...pr, BASE_SHA: "" }],
    ["no head commit", { ...pr, HEAD_SHA: "" }],
    ["no event name", { ...pr, EVENT_NAME: "" }],
    ["a pattern with one star", { ...pr, ANDROID_PATHS: "android/** web/*.ts" }],
    ["a pattern with ** in the middle", { ...pr, GO_PATHS: "cmd/**/x.go" }],
    ["a basename pattern with a directory", { ...pr, GO_PATHS: "**/cmd/example.go" }],
    ["an unsupported suffix pattern", { ...pr, GO_PATHS: "**/*.kt" }],
    ["a pattern for everything", { ...pr, GO_PATHS: "**" }],
    ["a pattern that goes up", { ...pr, GO_PATHS: "cmd/../docs/**" }],
    ["a pattern that starts by going up", { ...pr, GO_PATHS: "../x" }],
    ["a pattern from the root", { ...pr, GO_PATHS: "/cmd/**" }],
    ["a pattern with an empty part", { ...pr, GO_PATHS: "cmd//x.go" }],
    ["a pattern that ends with a slash", { ...pr, GO_PATHS: "cmd/" }],
    ["an empty list", { ...pr, DEVICE_CORE_PATHS: "" }],
    ["no names of what to decide", { ...pr, CHECKS: "" }],
    ["a name with a list that is not given", { ...pr, CHECKS: "go ios" }],
    ["a name that is not of lowercase letters and -", { ...pr, CHECKS: "go GO" }],
    ["a name that is a pattern", { ...pr, CHECKS: "*" }],
    ["a list that is not given", pr, withoutAndroid],
  ];
  for (const [what, env, given] of failures) {
    const r = run(env, given);
    assert.notEqual(r.status, 0, `${what}: ${r.log}`);
    assert.notDeepEqual(Object.keys(r.outputs), ALL, `${what}: the script wrote an answer for every check`);
  }
});

/** The tracked files under `dirs`, from the repository's root. */
function trackedFiles(...dirs: string[]): string[] {
  const found = execFileSync("git", ["-C", REPO, "ls-files", "-z", "--", ...dirs], { encoding: "utf8" }).split("\0").filter(Boolean);
  assert.ok(found.length > 0, `the check read the tracked files of ${dirs.join(", ")}`);
  return found;
}

let tracked: Set<string> | undefined;

/**
 * `path` from the repository's root, if it is a tracked file or a directory
 * with a tracked file under it, other than the root; else nothing. Every
 * check below finds its paths with this. Only what is tracked: a path that
 * is on disk but not tracked (.env.local, an output directory) is not one
 * CI has, and counting it would make the checks fail where it is (#314).
 */
function inRepo(path: string): string | undefined {
  if (tracked === undefined) {
    tracked = new Set();
    for (const f of trackedFiles()) for (let p = f; p !== "."; p = dirname(p)) tracked.add(p);
  }
  const r = relative(REPO, path).split(sep).join("/");
  return tracked.has(r) ? r : undefined;
}

/** Whether `list` holds `path`: a file, or a directory, every file of which it must then hold. */
const holds = (list: readonly string[], path: string): boolean => matchesPaths(list, path) || matchesPaths(list, `${path}/`);

/**
 * The files and directories of the repository that TypeScript sources name,
 * and the Go packages they build, test or run. Found by reading `files`
 * (.ts, .mjs, .js, .html), the same writings as the check of the browser
 * tests' paths above, on every tracked source and not only the ones the
 * browser tests reach:
 * - an import with a relative path, or with the name of a package of the
 *   workspace; the HTML's `<script src>`;
 * - `join(<base>, "<part>", ...)` where the base is `REPO` or `repo` (the
 *   root), `WORKER_DIR` (worker/), `web` (web/) or `here` (the file's
 *   directory), the names these sources use, with the parts written as
 *   strings;
 * - `new URL("../...", import.meta.url)`, up to the first `${`;
 * - `"go", [... "./<package>"`.
 * A path that names no tracked file or directory of the repository (an
 * output directory, .env.local, the root itself) is left out. Not seen:
 * what the check of the browser tests' paths does not see either
 * (.github/docs/README.md).
 */
function namedByTypeScript(files: readonly string[]): { paths: Set<string>; goPackages: Set<string> } {
  const packages = workspacePackages();
  const bases: Record<string, (file: string) => string> = { REPO: () => REPO, repo: () => REPO, WORKER_DIR: () => WORKER_DIR, web: () => join(REPO, "web"), here: dirname };
  const paths = new Set<string>();
  const goPackages = new Set<string>();
  /** A path, or where it stops in the middle of a name (`../spec/vectors/${name}`), the directory it is in. */
  const add = (path: string): void => {
    const found = inRepo(path) ?? inRepo(dirname(path));
    if (found !== undefined) paths.add(found);
  };
  for (const f of files.filter((x) => /\.(ts|mjs|js|html)$/.test(x))) {
    const file = join(REPO, f);
    const text = readFileSync(file, "utf8");
    const names = namesIn(text);
    for (const s of names.specifiers) {
      if (s.startsWith(".")) add(resolve(dirname(file), s));
      else {
        const name = [...packages.keys()].find((n) => s === n || s.startsWith(`${n}/`));
        if (name !== undefined) add(packages.get(name)!);
      }
    }
    for (const m of text.matchAll(/\bjoin\(\s*(REPO|repo|WORKER_DIR|web|here)\s*((?:,\s*"[^"]*"\s*)+)/g)) {
      const found = inRepo(resolve(bases[m[1]!]!(file), ...[...m[2]!.matchAll(/"([^"]*)"/g)].map((x) => x[1]!)));
      if (found !== undefined) paths.add(found);
    }
    for (const url of names.urls) add(resolve(dirname(file), url));
    for (const g of names.goPackages) goPackages.add(g);
  }
  return { paths, goPackages };
}

/**
 * The files and directories of the repository that Go sources name outside
 * their own directory: a string that starts with `../`, and
 * `filepath.Join("..", "<part>", ...)` with the parts written as strings,
 * both from the file's directory (where `go test` runs a package's tests).
 * Not seen: a path put together any other way, and what a test is handed
 * through the environment.
 */
function namedByGo(files: readonly string[]): Set<string> {
  const paths = new Set<string>();
  for (const f of files.filter((x) => x.endsWith(".go"))) {
    const file = join(REPO, f);
    const text = readFileSync(file, "utf8");
    const add = (path: string): void => {
      const found = inRepo(resolve(dirname(file), path));
      if (found !== undefined) paths.add(found);
    };
    for (const m of text.matchAll(/"((?:\.\.\/)+[^"\s]*)"/g)) add(m[1]!);
    for (const m of text.matchAll(/filepath\.Join\(\s*("\.\."\s*(?:,\s*"[^"]*"\s*)*)/g)) add([...m[1]!.matchAll(/"([^"]*)"/g)].map((x) => x[1]!).join("/"));
  }
  return paths;
}

/** The directories, from the root, of the packages of this module that `packages` are or import, their tests' imports included. */
function goDirectories(packages: readonly string[]): string[] {
  const format = '{{if .Module}}{{if eq .Module.Path "github.com/iamreal-tw/iamreal"}}{{.Dir}}{{end}}{{end}}';
  const dirs = execFileSync("go", ["list", "-tags", "iamrealtest", "-test", "-deps", "-f", format, ...packages], { cwd: REPO, encoding: "utf8" });
  return [...new Set(dirs.split("\n").filter(Boolean).map((d) => relative(REPO, d).split(sep).join("/")))];
}

/**
 * The go list patterns of this module's packages: `./<dir>/...` for each top-level directory with tracked Go
 * sources, `.` if the root has some. Not `./...`: that walks every directory, the untracked ones too, and the
 * tests running at once make and delete directories under worker/test-output/ while go list reads the tree
 * (#304). `./worker/...` would walk it again, so worker/ must have no Go sources.
 */
function goPackagePatterns(): string[] {
  const patterns = [...new Set(trackedFiles("*.go").map((f) => (f.includes("/") ? `./${f.split("/")[0]}/...` : ".")))].sort();
  assert.ok(!patterns.includes("./worker/..."), "worker/ has Go sources: go list would walk worker/test-output/, which the tests running at once change (#304)");
  return patterns;
}

const skipWithoutGo = (what: string): { skip: string | false } => ({ skip: !hasGo && !goRequired ? `go is not installed: ${what}` : false });

test("the go check runs when anything it uses changes: every directory with a Go package, and every file their sources name, is in its list", skipWithoutGo("the Go packages are not looked at"), () => {
  assert.ok(hasGo, "go is not installed, and CI or IAMREAL_SPARTAN_VERIFY is set: this check must run here");
  const list = CHECK_PATHS.go!;
  const dirs = goDirectories(goPackagePatterns());
  for (const d of ["verifier", "cmd/iamreal-verify", "crl", "prooflog"]) assert.ok(dirs.includes(d), `the check found ${d}`);
  const named = namedByGo(trackedFiles(...new Set(dirs.map((d) => d.split("/")[0]!))));
  for (const p of ["spec/vectors", "design/copy/verify.md", "spec/record-rules.md"]) assert.ok(named.has(p), `the check found ${p}: ${[...named].join(", ")}`);
  assert.deepEqual(
    [...dirs, ...named].filter((p) => !holds(list, p)),
    [],
  );
});

test("the Go path list covers the Worker verifier tests' relative imports (#1398)", () => {
  const scripts = stepsOf(C, "go-worker").flatMap(step => step.run?.match(/\bworker\/[\w./-]+\.ts\b/g) ?? []);
  const shell = readFileSync(join(WORKER_DIR, "test/check-worker-verifier.sh"), "utf8");
  const tests = shell.match(/^for test in ([\w -]+); do$/m);
  assert.ok(tests, "read the test loop in check-worker-verifier.sh");
  checkRelativeImports(CHECK_PATHS.go!, [
    ...scripts,
    ...tests[1]!.split(/\s+/).map(name => `worker/test/${name}.test.ts`),
    // Wrangler bundles these entry points in test/build.ts.
    "worker/test-build/index.ts", "worker/test-build/target.ts",
  ], [
    "worker/scripts/verifier-modules.ts", "worker/test/harness.ts", "worker/src/headers.ts",
  ]);
});

test("every check that runs pnpm install at the root runs when a package of the workspace changes its package.json: pnpm compares the lockfile with each", () => {
  const packages = [...workspacePackages().values()].map((dir) => `${relative(REPO, dir).split(sep).join("/")}/package.json`);
  assert.ok(packages.includes("circuits/package.json"), `the check read the workspace: ${packages.join(", ")}`);
  for (const [check, list] of Object.entries({ go: CHECK_PATHS.go!, typescript: CHECK_PATHS.typescript!, browser: BROWSER_PATHS, circuits: CIRCUITS_PATHS })) {
    assert.deepEqual(
      packages.filter((p) => !matchesPaths(list, p)),
      [],
      check,
    );
  }
});

test("the typescript check runs when anything it uses changes: every file and directory the sources of protocol/, worker/, studio/ and web/ name is in its list", () => {
  const list = CHECK_PATHS.typescript!;
  const { paths, goPackages } = namedByTypeScript(trackedFiles("protocol", "worker", "studio", "web"));
  for (const p of ["protocol", "spec/vectors", "design/copy", "crl/testdata", "web/docs/page-headers.md", "crl/README.md", "android/gradle/wrapper", "ios/Tests", ".github/workflows", "circuits"]) assert.ok(paths.has(p), `the check found ${p}: ${[...paths].join(", ")}`);
  assert.ok(goPackages.has("./cmd/iamreal-verify") && goPackages.has("./cmd/iamreal-crl") && goPackages.has("./prooflog"), `the check read the Go commands: ${[...goPackages].join(", ")}`);
  assert.deepEqual(
    [...paths].filter((p) => !holds(list, p)),
    [],
  );
});

test("a path the sources name that is on disk but not tracked (.env.local, an output directory) is not counted as one the checks use", () => {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "untracked-"));
  try {
    const name = relative(REPO, dir).split(sep).join("/");
    writeFileSync(join(dir, "secret.txt"), "not tracked\n");
    writeFileSync(join(dir, "names.ts"), `join(REPO, "${name}", "secret.txt");\njoin(REPO, "${name}");\njoin(REPO, "worker", "package.json");\n`);
    const { paths } = namedByTypeScript([`${name}/names.ts`]);
    assert.deepEqual([...paths], ["worker/package.json"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  "the typescript check runs when the Go programs its tests build, test and run change: their packages' directories, and what those sources name, are in its list",
  skipWithoutGo("the Go packages the tests of worker/ and web/ use are not looked at"),
  () => {
    assert.ok(hasGo, "go is not installed, and CI or IAMREAL_SPARTAN_VERIFY is set: this check must run here");
    const list = CHECK_PATHS.typescript!;
    const { goPackages } = namedByTypeScript(trackedFiles("protocol", "worker", "studio", "web"));
    const dirs = goDirectories([...goPackages]);
    for (const d of ["verifier", "cmd/iamreal-verify", "cmd/iamreal-crl", "crl", "prooflog"]) assert.ok(dirs.includes(d), `the check found ${d}`);
    const named = namedByGo(trackedFiles(...dirs).filter((f) => dirs.includes(dirname(f))));
    assert.ok(named.has("spec/vectors"), `the check read the Go sources: ${[...named].join(", ")}`);
    assert.deepEqual(
      ["go.mod", "go.sum", ...dirs, ...named].filter((p) => !holds(list, p)),
      [],
    );
  },
);

/**
 * The files and directories of the repository that device-core/'s sources
 * name: in the Rust, `repo_file("<path>")` and
 * `repo_file(&format!("<path>{...}"))` (a path from the root, up to the
 * first `{`), `vectors("<name>")` (spec/vectors/), `.join("../...")` from
 * the crate's directory (CARGO_MANIFEST_DIR) and `include_str!`,
 * `include_bytes!` from the file's; in a Cargo.toml, `path = "..."`.
 * Not seen: a path put together any other way, or what a build script or
 * a macro of a dependency reads.
 */
function namedByDeviceCore(): Set<string> {
  const paths = new Set<string>();
  const add = (path: string): void => {
    const found = inRepo(path) ?? inRepo(dirname(path));
    if (found !== undefined) paths.add(found);
  };
  for (const f of trackedFiles("device-core")) {
    const file = join(REPO, f);
    if (f.endsWith("Cargo.toml")) for (const m of readFileSync(file, "utf8").matchAll(/\bpath\s*=\s*"([^"]+)"/g)) add(resolve(dirname(file), m[1]!));
    if (!f.endsWith(".rs")) continue;
    const text = readFileSync(file, "utf8");
    let crate = dirname(file);
    while (!existsSync(join(crate, "Cargo.toml"))) crate = dirname(crate);
    for (const m of text.matchAll(/\brepo_file\(\s*(?:&format!\(\s*)?"([^"{]+)/g)) add(join(REPO, m[1]!));
    for (const m of text.matchAll(/\bvectors\(\s*"([^"{]+)/g)) add(join(REPO, "spec", "vectors", m[1]!));
    for (const m of text.matchAll(/\.join\(\s*"((?:\.\.\/?)+[^"]*)"/g)) {
      const found = inRepo(resolve(crate, m[1]!));
      if (found !== undefined) paths.add(found);
    }
    for (const m of text.matchAll(/\binclude_(?:str|bytes)!\(\s*"([^"]+)"/g)) add(resolve(dirname(file), m[1]!));
  }
  return paths;
}

test("the device-core check runs when anything it uses changes: every file and directory its sources name is in its list", () => {
  const list = CHECK_PATHS["device-core"]!;
  const named = namedByDeviceCore();
  for (const p of ["spec/vectors", "spec/record-rules.md", "spec/proof-verification.md", "crl/testdata", "circuits/card-proof/artifacts.sha256", "device-core/checks", "device-core/include"]) {
    assert.ok([...named].some((x) => x === p || x.startsWith(`${p}/`)), `the check found ${p}: ${[...named].join(", ")}`);
  }
  assert.deepEqual(
    [...named].filter((p) => !holds(list, p)),
    [],
  );
  assert.ok(list.includes("device-core/**"));
  assert.ok(list.includes("verifier/spartan-verify/**"));
});

test("the device-core check verifies C proofs using both rebuilt circuits and this checkout's spartan-verify (#1319)", () => {
  const steps = stepsOf(C, "device-core");
  const proofSteps = steps.filter((step) => step.name && [
    "Rebuild and check the G2 and G3 circuit artifacts",
    "Build the native circom witness calculators",
    "Build spartan-verify from this checkout",
    "cargo test, including C proofs for G2 and G3",
  ].includes(step.name));
  assert.deepEqual(proofSteps.map((step) => [step.if, step.run]), [
    [CIRCUIT_CACHE_FALLBACK, CIRCUIT_CACHE_REBUILD],
    [undefined, 'device-core/prover/native/build.sh "$RUNNER_TEMP/card-proof" "$RUNNER_TEMP/card-proof/native"'],
    [undefined, "cargo +1.99.1 build --locked --release --manifest-path verifier/spartan-verify/Cargo.toml"],
    [undefined, "cargo test --locked --release -- --test-threads=1"],
  ]);
  assert.deepEqual(proofSteps.at(-1)!.env, {
    IAMREAL_CARD_PROOF_BUILD: "${{ runner.temp }}/card-proof",
    IAMREAL_NATIVE_WITNESS_DIR: "${{ runner.temp }}/card-proof/native",
    IAMREAL_SPARTAN_VERIFY: "${{ runner.temp }}/spartan-verify/release/spartan-verify",
  });
});

test("CI checks release entries on the products already built for browser and device-core", () => {
  const script = "node device-core/prover/tests/check-release-entries.mjs";
  for (const [file, job, build, check, args, condition] of [
    [B, "browser-tests", "Build the browser WASM", "Check the release WASM entries", "--wasm web/spartan/browser_proof.wasm", "matrix.tests == 'test:ui:1'"],
    [C, "device-core", "cargo test, including C proofs for G2 and G3", "Check the release native library entries", "--native device-core/target/release/libiamreal_device_core.a", undefined],
  ] as const) {
    const steps = stepsOf(file, job);
    const built = steps.findIndex((s) => s.name === build);
    const checked = steps.findIndex((s) => s.name === check);
    assert.ok(built >= 0 && checked > built);
    assert.equal(steps[checked]!.run, `${script} ${args}`);
    assert.equal(steps[checked]!.if, condition);
    assert.equal(steps[checked]!["continue-on-error"], undefined);
  }
  assert.ok(browserSelection().parts.includes("test:ui:1"));
});

test("the device-core check compares Spartan2 with at most three upstream fetch attempts", () => {
  const step = stepsOf(C, "device-core").find((s) => s.name === "Compare the vendored Spartan2 with the pinned upstream tree");
  assert.equal(step?.run, "python3 device-core/vendor/verify-spartan2.py --fetch-attempts 3");
  assert.equal(step.if, undefined);
  assert.equal(step["continue-on-error"], undefined);
});

test("the device-core cache builds with the same native witness as the check", () => {
  for (const name of ["Rebuild and check the G2 and G3 circuit artifacts", "Build the native circom witness calculators", "cargo clippy"]) {
    assert.equal(commandOf(K, "cache-device-core", name), commandOf(C, "device-core", name));
  }
  const checkClippy = stepsOf(C, "device-core").find((step) => step.name === "cargo clippy")!;
  const cacheSteps = stepsOf(K, "cache-device-core");
  for (const name of ["cargo clippy", "cargo test, built and not run", "cargo build, the library the test c_link links"]) {
    assert.deepEqual(cacheSteps.find((step) => step.name === name)?.env, checkClippy.env);
  }
  const saved = cacheSteps.filter((step) => step.uses?.startsWith("actions/cache@")).map((step) => step.with);
  assert.deepEqual(saved, [REGISTRY, TARGET]);
});

test("the android check covers the files named by Gradle, the native build and JVM tests", () => {
  const list = CHECK_PATHS.android!;
  const named = new Set<string>();
  const add = (path: string): void => {
    const found = inRepo(path);
    if (found !== undefined) named.add(found);
  };
  const android = join(REPO, "android");
  const core = join(REPO, "device-core");
  for (const f of trackedFiles("android")) {
    if (!/\.(kts|sh)$/.test(f) && !/^android\/app\/src\/test\/.*\.kt$/.test(f)) continue;
    const file = join(REPO, f);
    const text = readFileSync(file, "utf8");
    if (f.endsWith(".kt")) {
      // JVM tests name files relative to the repo, iamreal.copy, its parent or the screens directory.
      for (const m of text.matchAll(/"([A-Za-z0-9_./-]+\.[A-Za-z0-9]+)"/g)) {
        for (const base of [".", "design/copy", "design", "design/screens"]) add(resolve(REPO, base, m[1]!));
      }
      continue;
    }
    for (const m of text.matchAll(/rootProject\.file\(\s*"([^"]+)"/g)) {
      if (m[1] !== "../design/copy") add(resolve(android, m[1]!)); // Base for the JVM reads above.
    }
    for (const m of text.matchAll(/\bcore\.resolve\(\s*"([^"]+)"/g)) add(resolve(core, m[1]!));
    for (const m of text.matchAll(/\$here\/([A-Za-z0-9_./-]+)/g)) add(resolve(dirname(file), m[1]!));
    for (const m of text.matchAll(/\$core\/([A-Za-z0-9_./-]+)/g)) add(resolve(core, m[1]!));
  }
  const { timelines } = JSON.parse(readFileSync(join(REPO, "spec/vectors/teaching-animation.json"), "utf8")) as { timelines: Record<string, string> };
  for (const path of Object.values(timelines)) named.add(path);
  for (const p of ["device-core", "device-core/Cargo.lock", "device-core/prover/native", "circuits/card-proof/artifacts.sha256", "circuits/sha256.sh", "spec/vectors", "design/copy/app.md", "design/copy/card-proof/1-before.md", "design/face-contract.json", "design/screens/proof-og-image-over.png", "android/jni"]) assert.ok(named.has(p), `the check found ${p}: ${[...named].join(", ")}`);
  assert.deepEqual(
    [...named].filter((p) => !holds(list, p)),
    [],
  );
  // The app links device-core/ and bundles the files its proofs need: the whole of each.
  for (const p of ["android/**", "device-core/**", "circuits/card-proof/**", "circuits/sha256.sh", "spec/proof-verification.md"]) assert.ok(list.includes(p), p);
});

// The check from outside Cloudflare (watch-test.yml, #53): what would let it hold a secret, write, use a cache,
// run on something other than its schedule, or run code of a package it did not mean to, is turned away.
const W = "watch-test.yml";
const WATCH_CHANGES: Readonly<Record<string, { changes: readonly Change[]; problem: RegExp }>> = {
  "watch-test 1 a secret given to the check": {
    changes: [replace(W, "        working-directory: worker\n", `        working-directory: worker\n        env:\n          CLOUDFLARE_API_TOKEN: ${SECRET}\n`)],
    problem: /^the lines with "secrets" in them are/,
  },
  "watch-test 3 a token that can write": {
    changes: [replace(W, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
    problem: /^watch-test\.yml: permissions is not exactly contents: read/,
  },
  "watch-test 4 allowed to restore caches": {
    changes: [(f) => void (f[W] = f[W]!.replace(/^cache-mode: .*$/m, "cache-mode: read"))],
    problem: /^watch-test\.yml: cache-mode is not none/,
  },
  "watch-test 5 an action at a tag, not at its commit": {
    changes: [replace(W, "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n", "      - uses: actions/checkout@v7\n")],
    problem: /^watch-test\.yml: not an action of the list at its commit/,
  },
};

for (const [name, { changes, problem }] of Object.entries(WATCH_CHANGES)) {
  test(`turned away: ${name}`, () => {
    const files = realFiles();
    for (const change of changes) change(files);
    const problems = workflowProblems(files);
    assert.ok(
      problems.some((p) => problem.test(p)),
      `no problem like ${problem}: ${JSON.stringify(problems)}`,
    );
  });
}

// The check that a description names a ticket (pr-description.yml, #826): what would let the description run as a
// command, run on something else, or hold a secret or a write token is turned away; and the command itself.
const PD = "pr-description.yml";
const PD_CHANGES: Readonly<Record<string, { changes: readonly Change[]; problem: RegExp }>> = {
  "pr-description 2 pull_request_target, which has secrets and a token that writes": {
    changes: [replace(PD, "on:\n  pull_request:\n", "on:\n  pull_request_target:\n")],
    problem: /^pr-description\.yml: triggered by pull_request_target/,
  },
  "pr-description 4 a token that can write": {
    changes: [replace(PD, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
    problem: /^pr-description\.yml: permissions is not exactly contents: read/,
  },
  "pr-description 5 a secret given to the check": {
    changes: [replace(PD, "          MESSAGE:", `          TOKEN: ${SECRET}\n          MESSAGE:`)],
    problem: /^the lines with "secrets" in them are/,
  },
};

for (const [name, { changes, problem }] of Object.entries(PD_CHANGES)) {
  test(`turned away: ${name}`, () => {
    const files = realFiles();
    for (const change of changes) change(files);
    const problems = workflowProblems(files);
    assert.ok(
      problems.some((p) => problem.test(p)),
      `no problem like ${problem}: ${JSON.stringify(problems)}`,
    );
  });
}

// The workflow that runs the iOS check again (rerun-ios.yml, #869): the only one whose GITHUB_TOKEN can write to Actions, so
// what would let it run a pull request's code, hold more, start on something else or run again without end is turned away.
const RI = "rerun-ios.yml";
const RI_JOBS_PROBLEM = /^rerun-ios\.yml: the jobs are not exactly the ones in test\/workflows\.ts/;
const RI_CHECKOUT = "          persist-credentials: false\n";
const RI_CHANGES: Readonly<Record<string, { changes: readonly Change[]; problem: RegExp }>> = {
  "rerun-ios 1 the pull request's code checked out": {
    changes: [replace(RI, RI_CHECKOUT, `${RI_CHECKOUT}          ref: \${{ github.event.workflow_run.head_sha }}\n`)],
    problem: RI_JOBS_PROBLEM,
  },
  "rerun-ios 2 a token that can write to the repository": {
    changes: [replace(RI, "      actions: write\n      contents: read\n", "      actions: write\n      contents: write\n")],
    problem: RI_JOBS_PROBLEM,
  },
  "rerun-ios 3 the write given to the whole workflow": {
    changes: [replace(RI, "permissions:\n  contents: read\n", "permissions:\n  actions: write\n  contents: read\n")],
    problem: /^rerun-ios\.yml: permissions is not exactly contents: read/,
  },
  "rerun-ios 4 run again without end": {
    changes: [replace(RI, " && github.event.workflow_run.run_attempt == 1", "")],
    problem: RI_JOBS_PROBLEM,
  },
  "rerun-ios 5 started by the end of another workflow too": {
    changes: [replace(RI, "      - checks-ios\n", "      - checks-ios\n      - checks\n")],
    problem: /^rerun-ios\.yml: not triggered by the end of a run of checks-ios only/,
  },
  "rerun-ios 6 started by pull_request_target too": {
    changes: [replace(RI, "on:\n", "on:\n  pull_request_target:\n")],
    problem: /^rerun-ios\.yml: not triggered by the end of a run of checks-ios only/,
  },
  "rerun-ios 7 a secret given to the script": {
    changes: [replace(RI, "          RUN_ID:", `          TOKEN: ${SECRET}\n          RUN_ID:`)],
    problem: /^the lines with "secrets" in them are/,
  },
  "rerun-ios 8 text of the pull request put into the command": {
    changes: [replace(RI, '"$RUN_ID"', '"${{ github.event.workflow_run.head_branch }}"')],
    problem: RI_JOBS_PROBLEM,
  },
  "rerun-ios 9 a step more with the token": {
    changes: [replace(RI, "    steps:\n", "    steps:\n      - run: echo hi\n")],
    problem: RI_JOBS_PROBLEM,
  },
  "rerun-ios 10 a cache restored": {
    changes: [replace(RI, "cache-mode: none\n", "cache-mode: read\n")],
    problem: /^rerun-ios\.yml: cache-mode is not none/,
  },
  "rerun-ios 11 the write in the iOS check itself": {
    changes: [replace(I, "permissions:\n  contents: read\n", "permissions:\n  actions: write\n  contents: read\n")],
    problem: /^checks-ios\.yml: permissions is not exactly contents: read/,
  },
};

for (const [name, { changes, problem }] of Object.entries(RI_CHANGES)) {
  test(`turned away: ${name}`, () => {
    const files = realFiles();
    for (const change of changes) change(files);
    const problems = workflowProblems(files);
    assert.ok(
      problems.some((p) => problem.test(p)),
      `no problem like ${problem}: ${JSON.stringify(problems)}`,
    );
  });
}

test("rerun-ios.yml waits for the workflow by the name checks-ios.yml has", () => {
  assert.equal((readYaml(realFiles()[I]!) as { name: string }).name, "checks-ios");
});

test("pr-description.yml's command passes a description that names a ticket and fails one that does not", () => {
  const run = (body: string): number | null => spawnSync("bash", ["-c", commandOf(PD, "ticket", "The description names a ticket")], { env: { PATH: process.env.PATH ?? "/usr/bin:/bin", PR_BODY: body, MESSAGE: "m" } }).status;
  for (const body of ["Closes #826", "x\n\nrefs #12\n", "FIXES: #3", "Resolves #9", "Fixes  #4"]) assert.equal(run(body), 0, body);
  for (const body of ["", "no ticket", "Closes 826", "Disrefs #1", "see #826", "Closes #"]) assert.equal(run(body), 1, body);
});

test("a candidate call pins each checkout to the requested commit before running its code (#1601)", () => {
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
  const caller = "iamreal-tw/iamreal/.github/workflows/checks-verified-main.yml@refs/heads/main";
  for (const file of [C, B, I, CIRCUITS_WORKFLOW]) {
    const doc = readYaml(realFiles()[file]!) as Record<string, Job>;
    assert.deepEqual((doc.on!.workflow_call as Job)?.inputs, { candidate: { type: "string", required: "true" } }, file);
    assert.equal(doc.env!.CANDIDATE, "${{ inputs.candidate }}");
    for (const job of Object.keys(jobsOf(file))) {
      const steps = stepsOf(file, job);
      const at = steps.findIndex(s => s.uses?.startsWith("actions/checkout@"));
      if (at === -1) {
        assert.ok(["go", "typescript", "android", "ios"].includes(job), job);
        continue;
      }
      const checkout = steps[at]!.with as unknown as Job;
      assert.equal(checkout.ref, "${{ inputs.candidate }}");
      assert.equal(checkout["persist-credentials"], "false");
      const guard = steps[at + 1]!;
      assert.equal(guard.if, "github.workflow_ref != job.workflow_ref || inputs.candidate != ''");
      assert.equal(guard["continue-on-error"], undefined);
      const verify = (candidate: string, ref = caller) => spawnSync("bash", ["-e", "-c", guard.run!], {
        cwd: REPO, env: { PATH: process.env.PATH, CANDIDATE: candidate, GITHUB_WORKFLOW_REF: ref },
      }).status;
      assert.equal(verify(sha), 0, job);
      for (const other of [caller.replace("main", "other"), caller.replace("iamreal-tw", "elsewhere"), caller.replace("verified", "other")]) {
        assert.notEqual(verify(sha, other), 0, job);
      }
      for (const wrong of ["", "main", sha.slice(0, 8), SHA, sha.toUpperCase()]) assert.notEqual(verify(wrong), 0, job);
    }
  }
});

test("the four reviewed checks can be called with one input and the complete job set (#1601)", () => {
  for (const file of [C, B, I, CIRCUITS_WORKFLOW]) {
    for (const [from, to] of [
      ["        required: true", "        required: false"],
      ["    inputs:", "    inputs:\n      ref:\n        type: string"],
      ["  workflow_call:", "  push:\n    branches:\n      - main\n  workflow_call:"],
      ["  workflow_call:", "  schedule:\n    - cron: '0 1 * * *'\n  workflow_call:"],
      ["jobs:\n", "jobs:\n  extra:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: true\n"],
      ["          ref: ${{ inputs.candidate }}", "          ref: main"],
      ["  contents: read", "  contents: write"],
    ] as const) {
      const files = realFiles();
      replace(file, from, to)(files);
      assert.ok(workflowProblems(files).length, file + " " + to);
    }
  }
  for (const file of ["pr-description.yml", "watch-test.yml"]) {
    const files = realFiles();
    replace(file, "\non:\n", "\non:\n  workflow_call:\n")(files);
    assert.ok(workflowProblems(files).length, file);
  }
});

test("the Android call requires a candidate string and the complete result", () => {
  for (const [from, to] of [
    ["  workflow_call:", "  workflow_dispatch:"], ["      candidate:", "      ref:"],
    ["        required: true", "        required: false"], ["        type: string", "        type: boolean"],
    ["    inputs:", "    inputs:\n      ref:\n        type: string"],
    ["  workflow_call:", "  workflow_dispatch:\n  workflow_call:"],
  ] as const) {
    const files = realFiles();
    replace(F, from, to)(files);
    assert.ok(workflowProblems(files).some(p => p.startsWith(F + ":")), to);
  }
});

test("candidate matrix receipts require each distinct successful part in its slot (#1601)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-candidate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [file, job, parts] of [
    [C, "typescript", ["1/3", "2/3", "3/3", "studio"]],
    [B, "browser", ["test:ui:1", "test:ui:2", "test:e2e test:worker:pages test:worker:admin test:worker:studio"]],
  ] as const) {
    const matrix = file === C ? "typescript-parts" : "browser-tests";
    const record = stepsOf(file, matrix).at(-1)!;
    assert.equal(record.id, "complete");
    assert.equal(record.if, "inputs.candidate != ''");
    assert.deepEqual(record.env, {
      INDEX: "${{ strategy.job-index }}", COUNT: "${{ strategy.job-total }}",
      PART: file === C ? "${{ matrix.shard }}" : "${{ matrix.tests }}",
    });
    const stepName = file === C ? "Require all four candidate parts" : "Require all three candidate parts";
    const requireAll = stepsOf(file, job).find(s => s.name === stepName)!;
    assert.equal(requireAll.if, "inputs.candidate != ''");
    for (const [index, part] of parts.entries()) {
      const output = join(dir, file + index);
      const emit = (count: string) => spawnSync("bash", ["-e", "-c", record.run!], {
        env: { INDEX: String(index), COUNT: count, PART: part, GITHUB_OUTPUT: output },
      }).status;
      assert.notEqual(emit(String(parts.length - 1)), 0);
      assert.equal(emit(String(parts.length)), 0);
      assert.equal(readFileSync(output, "utf8"), `part${index}=${part}\n`);
      assert.equal((jobsOf(file)[matrix]!.outputs as Job)[`part${index}`], `\${{ steps.complete.outputs.part${index} }}`);
      assert.equal((requireAll.env as unknown as Job)[`PART${index}`], `\${{ needs.${matrix}.outputs.part${index} }}`);
    }
    const run = commandOf(file, job, stepName);
    const result = (values: readonly string[]) => spawnSync("bash", ["-e", "-c", run], {
      env: Object.fromEntries(values.map((v, i) => ["PART" + i, v])),
    }).status;
    assert.equal(result(parts), 0);
    for (const i of parts.keys()) {
      for (const bad of ["", "failure", parts[(i + 1) % parts.length]!]) assert.notEqual(result(parts.map((v, j) => i === j ? bad : v)), 0);
    }
  }
});

// #1602 will register the parent separately. Test its four call sites without
// allowing a new workflow, a new trigger or arbitrary job-level uses here.
test("the candidate caller uses only local checks, a single fixed input and no cache for circuits (#1601)", () => {
  const parent = "checks-verified-main.yml";
  const calls = [C, B, I, CIRCUITS_WORKFLOW, F].map(file => [
    `  ${file.slice(0, -4)}:`,
    `    name: ${file}`,
    "    needs: verified-plan",
    ...(file === CIRCUITS_WORKFLOW ? ["    cache-mode: none"] : []),
    `    uses: ./.github/workflows/${file}`,
    "    with:",
    "      candidate: ${{ needs.verified-plan.outputs.sha }}",
  ].join("\n")).join("\n");
  const fixture = "jobs:\n" + calls + "\n";
  assert.deepEqual(candidateCallProblems(parent, jobsIn(fixture)), []);
  assert.ok(candidateCallProblems("checks-verified.yml", jobsIn(fixture)).length);
  assert.ok(candidateCallProblems(C, jobsIn(fixture)).length);
  for (const [from, to] of [
    ["./.github", "elsewhere/repo/.github"], ["workflows/checks.yml", "workflows/checks.yml@main"],
    ["    name: checks.yml\n", ""], ["name: checks.yml", "name: checks-ios.yml"],
    ["workflows/checks.yml", "workflows/deploy-test.yml"], ["workflows/checks.yml", "workflows/checks-ios.yml"],
    ["needs.verified-plan.outputs.sha", "github.sha"], ["    with:", "    with:\n      ref: main"],
    ["    with:", "    secrets: inherit\n    with:"], ["    with:", "    permissions: write-all\n    with:"],
    ["    cache-mode: none\n", ""], ["cache-mode: none", "cache-mode: read"],
    ["  android-flow:", "  android-flow:\n    if: false"], ["  android-flow:", "  other:"],
    ["  checks-circuits:", "  checks-circuits:\n    if: false"],
  ] as const) {
    assert.ok(candidateCallProblems(parent, jobsIn(fixture.replace(from, to))).length, to);
  }
  assert.ok(candidateCallProblems(parent, jobsIn(fixture.slice(0, fixture.indexOf("  checks-circuits:")))).length);
});
