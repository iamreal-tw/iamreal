// The GitHub Actions workflows (.github/workflows/) against the rules in
// test/workflows.ts, and the files of the repository that the deploy job
// reads or that change what it installs.
//
// This guards against slips and plain changes; it does not replace reading
// each line of a change to the workflows (CONTRIBUTING.md, "部署會執行到的東西").
// test/workflows.ts lists what it does not see. Each altered copy below is
// a change the rules must turn away; all of them are.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";
import { unstable_readConfig } from "wrangler";
import { WORKER_DIR } from "./build.ts";
import {
  ACTIONS,
  ANDROID_CACHES,
  ANDROID_FLOW_SCRIPTS,
  ANDROID_SDK_PARTS,
  APT_INSTALL_LIBCXX,
  BB_AMD64_LINUX_SHA256,
  CACHE_KEY_FILES,
  CACHE_MODE,
  BROWSER_JOBS,
  BROWSER_PARTS,
  BROWSER_PATHS,
  BROWSER_TESTS_JOB,
  CHANGED_PATHS_SCRIPT,
  CHANGES_JOB,
  CHECK_BB,
  CHECK_PATHS,
  CHECKS_GROUP,
  CHECKS_ON,
  CIRCUITS_PATHS,
  type CheckLists,
  DEVICE_CORE_CACHES,
  DEVICE_CORE_SOURCES,
  EVERY_CHECK_PATHS,
  FULL_FLOW_COMMIT_SCRIPT,
  GRADLE_BUILD,
  GRADLE_STEP_ENV,
  GRADLE_CACHES_STEP,
  GRADLE_DISTRIBUTION_SHA256,
  GRADLE_RETRY_SCRIPT,
  GRADLE_VERSION,
  GRADLE_WRAPPER_JAR_SHA256,
  INSTALL_PNPM,
  IOS_CACHES,
  IOS_DEVELOPER_DIR,
  IOS_BUILDS_JOB,
  IOS_CHANGES_JOB,
  IOS_JOB,
  IOS_JOBS,
  IOS_PATHS,
  IOS_REVERSE_TESTS,
  IOS_REVERSE_TESTS_IF,
  IOS_REVERSE_TESTS_PATHS,
  IOS_REVERSE_TEST_STEPS,
  OLD_SOURCES,
  PR_DESCRIPTION_RUN,
  REQUIRED_CHECKS,
  RERUN_IOS_SCRIPT,
  REVERIFY_SCRIPT,
  TESTED_COMMIT_SCRIPT,
  TYPESCRIPT_JOB,
  TYPESCRIPT_JOBS,
  TYPESCRIPT_PARTS,
  TYPESCRIPT_PARTS_JOB,
  UPLOAD_ANDROID_SCRIPTS,
  WAIT_FOR_GITHUB,
  WORKER_TEST,
  WORKER_TEST_SHARD,
  WORKFLOW_FILES,
  type Yaml,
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
const SCRIPTS = [CHANGED_PATHS_NAME, REVERIFY_SCRIPT, ...UPLOAD_ANDROID_SCRIPTS, GRADLE_RETRY_SCRIPT, TESTED_COMMIT_SCRIPT, FULL_FLOW_COMMIT_SCRIPT, RERUN_IOS_SCRIPT, ...ANDROID_FLOW_SCRIPTS];

function realFiles(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(WORKFLOWS_DIR)
      .filter((f) => !SCRIPTS.includes(f))
      .map((f) => [f, readFileSync(join(WORKFLOWS_DIR, f), "utf8")]),
  );
}

test("the workflows keep to the rules", () => {
  assert.deepEqual(workflowProblems(realFiles()), []);
});

const D = "deploy-test.yml";
/** The studio's deploy workflow (#767), and the token only its upload step has. */
const S = "deploy-studio-test.yml";
const STUDIO_SECRET = "${{ secrets.CLOUDFLARE_API_TOKEN_STUDIO_TEST }}";
const C = "checks.yml";
const B = "checks-browser.yml";
const I = "checks-ios.yml";
const CIRCUITS_WORKFLOW = "checks-circuits.yml";
const BROWSER_JOB = "  browser:\n    needs: browser-tests\n";
const SHA = "0123456789abcdef0123456789abcdef01234567";
const SECRET = "${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}";
const UPLOAD_ENV = `        env:\n          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN_TEST }}\n          CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}\n`;
const INSTALL_WRANGLER = "        run: pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-worker\n";
const UPLOAD_RUN = "        run: set -o pipefail; WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true node_modules/.bin/wrangler deploy";
const DOWNLOAD = "      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2\n";
const BUILD_JOB = "  build:\n    runs-on: ubuntu-24.04\n";
const DEPLOY_JOB = "  deploy:\n    needs: build\n";
const GO_JOB = "  go:\n    needs: changes\n";
/** The `if` of a required check of checks.yml, as written there (#206). */
const jobIf = (check: string): string => `    if: always() && (needs.changes.result != 'success' || github.event_name != 'pull_request' || needs.changes.outputs.${check} == 'true')\n`;
const GO_IF = jobIf("go");
/** The first step of every required check, as written there. */
const CHANGES_SUCCEEDED = '      - name: The changes job succeeded\n        env:\n          CHANGES_RESULT: ${{ needs.changes.result }}\n        run: test "$CHANGES_RESULT" = success\n';
/** The typescript check in parts (#1070), as written there: the head of each of its two jobs, and the last part of the three. */
const TS_IF = jobIf("typescript");
const TS_PARTS_HEAD = `  typescript-parts:\n    needs: changes\n${TS_IF}`;
const TS_HEAD = `  typescript:\n    needs:\n      - changes\n      - typescript-parts\n${TS_IF}`;
const TS_LAST_PART = "          - shard: 3/3\n            checks: protocol:typecheck protocol:test worker:typecheck\n";
const GO_HEAD = `${GO_JOB}${GO_IF}    runs-on: ubuntu-24.04\n    timeout-minutes: 30\n    steps:\n${CHANGES_SUCCEEDED}`;
const CHANGES_CHECKOUT = "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n          fetch-depth: 0\n";
const CHANGES_RUN = "        run: bash .github/workflows/changed-paths.sh\n";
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
/** The file without everything from `from` on. */
const cutFrom =
  (file: string, from: string): Change =>
  (files) => {
    assert.ok(files[file]!.includes(from), `${file} has no ${JSON.stringify(from)}`);
    files[file] = files[file]!.slice(0, files[file]!.indexOf(from));
  };
const addFile =
  (file: string, text: string): Change =>
  (files) => {
    files[file] = text;
  };

/** How a workflow that keeps screens cancels (#859): the run before on a pull request, none on main. */
const CANCEL_ON_PR = "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n";
/** The permissions of the job that comments on the pull request, as written there. */
const COMMENT_PERMISSIONS = "    permissions:\n      pull-requests: write\n";
const UPLOAD_SCREENS_WEB =
  "      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2\n        with:\n          name: screens-web\n          path: ${{ runner.temp }}/screens-web\n          if-no-files-found: error\n";
const COMMENT_STEP = "      - name: Comment on the pull request\n";

/** Changes the rules must turn away. 01 to 35 are the review's (#39); the rest are added here. */
const CHANGES: Record<string, Change[]> = {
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
  "09 the last step's run continued on the next line": [(f) => void (f[D] = f[D]!.replace(/(fflush\(\) \}'\n)$/, "$1          ; node scripts/anything.js\n"))],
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
  "23 the deploy job checks out another ref": [replace(D, "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n      - name: Install wrangler", "      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n          ref: some-other-branch\n      - name: Install wrangler")],
  "24 the build job rewrites index.js before handing it on": [replace(D, "      - uses: actions/upload-artifact@", '      - run: node scripts/anything.js > "$RUNNER_TEMP/worker-build/index.js"\n      - uses: actions/upload-artifact@')],
  "25 the artifact of another run, with github.token": [replace(D, "          path: ${{ runner.temp }}/worker-build\n      # The card proof page, to", "          path: ${{ runner.temp }}/worker-build\n          run-id: 123\n          github-token: ${{ github.token }}\n      # The card proof page, to")],
  "25a the card proof page of another run": [replace(D, "          path: worker/site/proof\n      # The build's", "          path: worker/site/proof\n          run-id: 123\n          github-token: ${{ github.token }}\n      # The build's")],
  "25b the deploy job uploads without the card proof page the build job checked": [replace(D, "      - uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333 # v8.0.2\n        with:\n          name: proof-page\n          path: worker/site/proof\n", "")],
  "25c the build job hands on a page from another directory": [replace(D, "          name: proof-page\n          path: worker/site/proof\n          if-no-files-found: error\n", "          name: proof-page\n          path: web/dist\n          if-no-files-found: error\n")],

  "26 an if: on the upload": [replace(D, "      - name: Upload to iamreal-test\n", "      - name: Upload to iamreal-test\n        if: github.actor == 'someone'\n")],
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
  "45 another Node version in one job": [replace(C, "          node-version: 22.23.4", "          node-version: 22.23.5")],
  "46 another pnpm version in one job": [replace(C, "pnpm@10.16.1", "pnpm@10.16.2")],
  "47 pnpm from the registry .npmrc names": [replace(C, " --registry=https://registry.npmjs.org/ pnpm@", " pnpm@")],
  "48 a secret mentioned in a comment": [replace(C, "jobs:\n", `# \${{ secrets.X }}\njobs:\n`)],
  "49 a tab": [replace(C, "    timeout-minutes: 30\n", "    timeout-minutes:\t30\n")],
  "50 a document marker": [(f) => void (f[C] = `---\n${f[C]}`)],
  "51 an anchor and an alias": [replace(C, "      - run: go build ./...", "      - run: &x go build ./...\n      - run: *x")],
  "52 a merge key": [replace(C, GO_JOB, `${GO_JOB}    <<: {}\n`)],
  "53 a double-quoted value with an escape": [replace(C, "      - run: go build ./...", '      - run: "go build ./...\\x3b node x.js"')],
  "54 a local action": [replace(C, "      - run: go build ./...", "      - uses: ./.github/actions/x")],
  "55 a container action": [replace(C, "      - run: go build ./...", "      - uses: docker://alpine:3")],
  "56 an env in a step of checks.yml": [replace(C, "      - run: go build ./...", "      - run: go build ./...\n        env:\n          X: y")],
  "57 container: in a job of checks.yml": [replace(C, GO_JOB, `${GO_JOB}    container: some/image\n`)],
  "58 checks.yml also on push": [replace(C, "on:\n  pull_request:\n", "on:\n  pull_request:\n  push:\n")],
  "59 the deploy also on workflow_dispatch": [replace(D, "on:\n  push:\n", "on:\n  workflow_dispatch:\n  push:\n")],
  "60 checks.yml with write permissions": [replace(C, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "61 a job of checks.yml without the check of bb": [replace(C, '      - name: bb is the one of bb.js 6.0.0\n        run: echo "5bbb', '      - name: bb is the one of bb.js 6.0.0\n        run: echo "0bbb')],
  "62 checkout with a ref in checks.yml": [replace(C, "          persist-credentials: false\n", "          persist-credentials: false\n          ref: main\n")],
  "63 a key written twice": [replace(D, BUILD_JOB, `${BUILD_JOB}    runs-on: ubuntu-24.04\n`)],
  "64 a character outside ASCII": [replace(C, "      - run: go build ./...", "      - run: go build ./...\u2028      - run: node x.js")],
  "65 a key with a space before its colon": [replace(C, "    timeout-minutes: 30\n", "    timeout-minutes : 30\n")],
  "66 a step in the build job that a later step depends on, with a secret by another name": [replace(D, "      - run: pnpm install --frozen-lockfile\n", `      - run: pnpm install --frozen-lockfile\n        env:\n          T: \${{ secrets.OTHER }}\n`)],
  "67 another directory in a step of checks-browser.yml": [replace(B, "        working-directory: web\n        run: pnpm fetch-crs", "        working-directory: ..\n        run: pnpm fetch-crs")],
  "80 paths in checks.yml": [replace(C, "on:\n  pull_request:\n", "on:\n  pull_request:\n    paths:\n      - web/**\n")],
  "81 paths in deploy-test.yml": [replace(D, "    branches:\n      - main\n", "    branches:\n      - main\n    paths:\n      - worker/**\n")],
  "82 paths-ignore in checks-browser.yml": [replace(B, "    paths:\n", "    paths-ignore:\n")],
  "83 a path less in checks-browser.yml": [replace(B, "      - spec/**\n", "")],
  "84 a path more in checks-browser.yml": [replace(B, "      - web/**\n", "      - web/**\n      - docs/**\n")],
  "85 a negated path in checks-browser.yml": [replace(B, "      - web/**\n", "      - web/**\n      - '!web/README.md'\n")],
  "86 checks-browser.yml on pull_request_target": [replace(B, "  pull_request:\n", "  pull_request_target:\n")],
  "87 checks-browser.yml also on push": [replace(B, "on:\n", "on:\n  push:\n")],
  "88 checks-browser.yml in the concurrency group of checks.yml": [replace(B, "  group: checks-browser-", "  group: checks-")],
  "89 checks-browser.yml without cancelling the run before": [replace(B, CANCEL_ON_PR, "  cancel-in-progress: false\n")],
  "89b checks-browser.yml cancelling a run on main": [replace(B, CANCEL_ON_PR, "  cancel-in-progress: true\n")],
  "90 permissions in the job of checks-browser.yml": [replace(B, BROWSER_JOB, `${BROWSER_JOB}    permissions: write-all\n`)],
  "91 checks-browser.yml with write permissions": [replace(B, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "92 a secret in the job's env of checks-browser.yml": [replace(B, "      CHROME: /usr/bin/google-chrome\n", "      CHROME: /usr/bin/google-chrome\n      T: ${{ secrets.X }}\n")],
  "93 checkout with a ref in checks-browser.yml": [replace(B, "          persist-credentials: false\n", "          persist-credentials: false\n          ref: main\n")],
  "94 an action not in the list in checks-browser.yml": [replace(B, "      - name: Chrome\n", `      - uses: actions/github-script@${SHA} # v9.0.0\n      - name: Chrome\n`)],
  "95 CHROME back in a job of checks.yml": [replace(C, GO_JOB, `${GO_JOB}    env:\n      CHROME: /usr/bin/google-chrome\n`)],
  "96 the WRANGLER values in checks-browser.yml": [replace(B, "env:\n  # bb", 'env:\n  WRANGLER_SEND_METRICS: "false"\n  # bb')],
  "97 a fourth workflow": [addFile("checks-other.yml", "name: other\non:\n  pull_request:\npermissions:\n  contents: read\njobs:\n  x:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo hi\n")],
  "98 a job of checks-browser.yml without the check of bb": [replace(B, '        run: echo "5bbb', '        run: echo "0bbb')],
  "99 a job of checks.yml other than device-core without the check of bb": [replace(C, "\n  device-core:\n", "\n  device-core-2:\n")],
  "100 a step of the device-core job in another directory": [replace(C, "        working-directory: device-core\n        run: cargo fmt --check", "        working-directory: device-core/vendor\n        run: cargo fmt --check")],
  "101 the device-core job taking Barretenberg without the script": [replace(C, 'run: BB_LIB_DIR="$(./fetch-barretenberg.sh)" && export BB_LIB_DIR && IAMREAL_BB= cargo test', "run: BARRETENBERG_VERSION=6.0.0 cargo test")],
  "102 cargo of the device-core job run from the root, where .cargo/config.toml is not read": [replace(C, "        working-directory: device-core\n        run: BB_LIB_DIR=\"$(./fetch-barretenberg.sh)\" && export BB_LIB_DIR && IAMREAL_BB= cargo test --locked --release", "        run: cargo test --locked --release --manifest-path device-core/Cargo.toml")],
  "103 a second BB_LIB_DIR after the script": [replace(C, "export BB_LIB_DIR && IAMREAL_BB= cargo test", "export BB_LIB_DIR && BB_LIB_DIR=/x IAMREAL_BB= cargo test")],
  "104 one more step in the device-core job": [replace(C, "      - name: cargo fmt --check\n", "      - run: rm .cargo/config.toml\n        working-directory: device-core\n      - name: cargo fmt --check\n")],
  "105 the iOS check on every pull request": [replace(I, "    paths:\n      - ios/**\n      - device-core/**\n      - spec/vectors/**\n      - design/copy/**\n      - design/fonts/**\n      - design/motion/**\n      - design/tokens.json\n      - design/screens/proof-og-image.png\n      - docs/api/card-proof/**\n      - web/circuits/**\n      - verifier/vk/**\n      - web/scripts/fetch-crs.mjs\n      - .github/workflows/cache.yml\n      - .github/workflows/checks-ios.yml\n", "")],
  "106 a path less in checks-ios.yml": [replace(I, "      - device-core/**\n", "")],
  "107 checks-ios.yml on pull_request_target": [replace(I, "  pull_request:\n", "  pull_request_target:\n")],
  "108 checks-ios.yml on another runner": [replace(I, "    runs-on: xcode-27\n", "    runs-on: macos-latest\n")],
  "109 a job of checks.yml on the macOS runner": [replace(C, `${GO_IF}    runs-on: ubuntu-24.04\n`, `${GO_IF}    runs-on: xcode-27\n`)],
  "110 another Xcode in checks-ios.yml": [replace(I, "Xcode_27.2.app", "Xcode.app")],
  "111 a secret in the env of checks-ios.yml": [replace(I, "env:\n", "env:\n  T: ${{ secrets.X }}\n")],
  "112 checks-ios.yml with write permissions": [replace(I, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "113 checks-ios.yml in the concurrency group of checks.yml": [replace(I, "  group: checks-ios-", "  group: checks-")],
  "114 the iOS job without the script that gets Barretenberg checked": [replace(I, "        run: ./build-core.sh simulator\n", "        run: cargo build --manifest-path ../device-core/Cargo.toml\n")],
  "115 the iOS job taking Barretenberg from somewhere else": [replace(I, "        run: ./build-core.sh simulator\n", "        run: ./build-core.sh simulator && BB_LIB_DIR=/tmp/x cargo build\n")],
  "116 a step of the iOS job in another directory": [replace(I, "        working-directory: ios\n        run: ./build-core.sh", "        working-directory: ios/build\n        run: ./build-core.sh")],
  "117 an action not in the list in checks-ios.yml": [replace(I, "      - name: Build device-core/ for the simulator\n", `      - uses: maxim-lobanov/setup-xcode@${SHA} # v1.6.0\n      - name: Build device-core/ for the simulator\n`)],
  "118 the Xcode of checks-ios.yml in a job of checks.yml": [replace(C, GO_JOB, `${GO_JOB}    env:\n      DEVELOPER_DIR: /Applications/Xcode_27.2.app/Contents/Developer\n`)],
  "119 checks-ios.yml without its Xcode": [replace(I, "  DEVELOPER_DIR: /Applications/Xcode_27.2.app/Contents/Developer\n", "  OTHER: x\n")],
  "120 one more step in the iOS job": [replace(I, "      - name: Build device-core/ for the simulator\n", "      - run: curl -o ../device-core/vendor/x https://example.invalid/x\n        working-directory: ios\n      - name: Build device-core/ for the simulator\n")],
  "121 a job of checks.yml other than device-core and android without the check of bb": [replace(C, "\n  android:\n", "\n  android-2:\n")],
  "122 the android job running a Gradle that is not the wrapper": [replace(C, `run: ${GRADLE_BUILD}`, 'run: JAVA_HOME="$JAVA_HOME_17_X64" gradle build')],
  "123 the android job running the wrapper with something more": [replace(C, `run: ${GRADLE_BUILD}`, `run: ${GRADLE_BUILD} --init-script x.gradle`)],
  "124 the android job running the wrapper of another directory": [replace(C, "        working-directory: android\n        env:\n          GRADLE_CACHE_RESTORED:", "        working-directory: web\n        env:\n          GRADLE_CACHE_RESTORED:")],
  "125 one more step in the android job": [replace(C, "      - name: gradlew build\n", "      - run: sudo snap install zig\n      - name: gradlew build\n")],
  "126 the android job without the parameter files' script": [replace(C, "        working-directory: device-core\n        run: ./fetch-crs.sh", "        working-directory: device-core\n        run: curl -o vendor/crs/bn254_g2.dat https://example.com/g2.dat")],
  "127 the android job running the wrapper without the retry of gradle-retry.sh": [replace(C, `run: ${GRADLE_BUILD}`, 'run: JAVA_HOME="$JAVA_HOME_17_X64" ./gradlew --no-daemon build')],
  "128 the android job running the wrapper through another script": [replace(C, `run: ${GRADLE_BUILD}`, `run: ${GRADLE_BUILD.replace("gradle-retry.sh", "android-version.sh")}`)],
  // The screens (#859): kept as an artifact, and a job that comments on the pull request, the one with a token that can write.
  "400 checks-browser.yml on a push to any branch": [replace(B, "  push:\n    branches:\n      - main\n", "  push:\n")],
  "401 checks-ios.yml on a push to another branch": [replace(I, "      - main\n", "      - main\n      - other\n")],
  "402 a path less on main than on a pull request": [replace(B, "      - main\n    paths:\n      - web/**\n", "      - main\n    paths:\n")],
  "403 the job that comments checks the pull request out": [replace(B, COMMENT_STEP, `      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n${COMMENT_STEP}`)],
  "404 the job that comments may write the repository": [replace(B, COMMENT_PERMISSIONS, `${COMMENT_PERMISSIONS}      contents: write\n`)],
  "405 the browser job with the permissions of the job that comments": [replace(B, BROWSER_JOB, `${BROWSER_JOB}${COMMENT_PERMISSIONS}`)],
  "406 the iOS job with the permissions of the job that comments": [replace(I, "    runs-on: xcode-27\n", `    runs-on: xcode-27\n${COMMENT_PERMISSIONS}`)],
  "407 the job that comments on pull requests from forks too": [replace(B, " && github.event.pull_request.head.repo.full_name == github.repository\n", "\n")],
  "408 the job that comments writes what the job before it hands on": [replace(I, "[screens-ios](", "${{ needs.ios.outputs.x }} [screens-ios](")],
  "409 the pull request's title in the command of the job that comments": [replace(B, "        run: id=$(gh api", "        run: echo ${{ github.event.pull_request.title }}; id=$(gh api")],
  "410 one more step in the job that comments": [replace(I, COMMENT_STEP, `      - run: echo hi\n${COMMENT_STEP}`)],
  "411 the upload of the screens given another directory": [replace(B, "          path: ${{ runner.temp }}/screens-web\n", "          path: ${{ github.workspace }}\n")],
  "412 the job that comments under another name": [replace(B, "  comment-web:\n", "  comment:\n")],
  "413 the job that comments in checks.yml": [replace(C, GO_JOB, `  comment-web:\n    runs-on: ubuntu-24.04\n${COMMENT_PERMISSIONS}    steps:\n      - run: echo hi\n${GO_JOB}`)],
  "414 an upload of an artifact in checks.yml": [replace(C, "      - run: go build ./...", "      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2\n        with:\n          name: worker-build\n          path: ${{ runner.temp }}/worker-build\n          if-no-files-found: error\n      - run: go build ./...")],
  "415 checks-browser.yml without the job that comments": [cutFrom(B, "\n  # Says on the pull request where its screens are")],
  "416 checks-ios.yml without the job that comments": [cutFrom(I, "\n  # Says on the pull request where its screens are")],
  "417 the browser job without the upload of the screens": [replace(B, UPLOAD_SCREENS_WEB, "")],
  "418 the browser job taking other screens": [replace(B, "pnpm screens web --last-run", "pnpm screens pages")],
  // The parts of the browser tests (#1034): each runs, and the check passes only when each passed.
  "440 a part of the browser tests less": [replace(B, "          - test:ui:2\n", "")],
  "441 a part of the browser tests without one of its tests": [replace(B, "          - test:e2e test:worker\n", "          - test:e2e\n")],
  "442 a part of the browser tests excluded": [replace(B, "          - test:e2e test:worker\n", "          - test:e2e test:worker\n        exclude:\n          - tests: test:ui:2\n")],
  "443 the parts of the browser tests allowed to fail": [replace(B, "    strategy:\n", "    continue-on-error: true\n    strategy:\n")],
  "444 a test of a part allowed to fail": [replace(B, 'pnpm run "$test" || exit 1', 'pnpm run "$test"')],
  "445 the browser check skipped when a part failed": [replace(B, "    needs: browser-tests\n    if: always()\n", "    needs: browser-tests\n")],
  "446 the browser check passing when a part was cancelled": [replace(B, '[ "$RESULT" = success ]', '[ "$RESULT" != failure ]')],
  "447 the browser check waiting for no part": [replace(B, "    needs: browser-tests\n    if: always()\n", "    if: always()\n")],
  "448 the parts of the browser tests skipped": [replace(B, "  browser-tests:\n", "  browser-tests:\n    if: github.event_name == 'push'\n")],
  "449 the job that comments waiting for a part alone": [replace(B, "  comment-web:\n    needs: browser\n", "  comment-web:\n    needs: browser-tests\n")],
  "419 an upload given nothing in checks.yml": [replace(C, "      - run: go build ./...", "      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2\n      - run: go build ./...")],
  // The merge queue (#180): checks.yml also runs on merge_group, and nothing else does.
  "130 deploy-test.yml also on merge_group": [replace(D, "on:\n  push:\n", `on:\n${MERGE_GROUP}  push:\n`)],
  "131 checks-browser.yml also on merge_group": [replace(B, "on:\n", `on:\n${MERGE_GROUP}`)],
  "132 checks.yml on merge_group only, so a pull request gets no checks": [replace(C, "  pull_request:\n", "")],
  "133 merge_group in checks.yml with another activity type": [replace(C, MERGE_GROUP, `${MERGE_GROUP}      - destroyed\n`)],
  "134 checks.yml's group by pull request number, so the merge groups' runs share one and cancel each other": [replace(C, `  group: ${CHECKS_GROUP}\n`, "  group: checks-${{ github.event.pull_request.number }}\n")],
  "135 a job of checks.yml renamed, so the check the ruleset of main requires never reports": [replace(C, GO_JOB, "  golang:\n    needs: changes\n")],
  "136 a job of checks.yml given a name, which is the name its check reports": [replace(C, GO_JOB, `${GO_JOB}    name: Go\n`)],
  "137 one job more in checks.yml than the checks main requires": [replace(C, "\n  device-core:\n", `\n  other:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: ${CHECK_BB}\n\n  device-core:\n`)],
  // The typescript check in parts (#1070): every part runs, each its own share, and the check passes only when all did.
  "450 a part of the typescript check left out, so its share of worker/'s test files is never run": [replace(C, TS_LAST_PART, "")],
  "451 two parts of the typescript check with the same share of worker/'s test files": [replace(C, TS_LAST_PART, TS_LAST_PART.replace("3/3", "2/3"))],
  "452 a part of the typescript check without one of its other checks": [replace(C, TS_LAST_PART, TS_LAST_PART.replace(" worker:typecheck", ""))],
  "453 the parts of the typescript check cancelled when one of them fails": [replace(C, "      fail-fast: false\n      matrix:\n        include:\n", "      fail-fast: true\n      matrix:\n        include:\n")],
  "454 a part of the typescript check that goes on when one of its other checks fails": [replace(C, ' run "${check#*:}" || exit 1; done\n', ' run "${check#*:}" || true; done\n')],
  "455 a part of the typescript check that reports success when it fails": [replace(C, TS_PARTS_HEAD, `${TS_PARTS_HEAD}    continue-on-error: true\n`)],
  "456 the parts of the typescript check with another if than the check's: skipped when it runs": [replace(C, TS_PARTS_HEAD, TS_PARTS_HEAD.replace(TS_IF, GO_IF))],
  "457 the parts of the typescript check without the step that fails unless the changes job succeeded": [
    replace(C, `            checks: protocol:typecheck protocol:test worker:typecheck\n    runs-on: ubuntu-24.04\n    timeout-minutes: 30\n    steps:\n${CHANGES_SUCCEEDED}`, "            checks: protocol:typecheck protocol:test worker:typecheck\n    runs-on: ubuntu-24.04\n    timeout-minutes: 30\n    steps:\n"),
  ],
  "458 the typescript check not waiting for its parts": [replace(C, TS_HEAD, `  typescript:\n    needs: changes\n${TS_IF}`)],
  "459 the typescript check with no always(): skipped, which is not a failure, when a part fails": [replace(C, TS_HEAD, TS_HEAD.replace(TS_IF, "    if: needs.changes.outputs.typescript == 'true'\n"))],
  "460 the typescript check passing when its parts were skipped or cancelled": [replace(C, '&& [ "$RESULT" = success ]\n', '&& [ "$RESULT" != failure ]\n')],
  "461 the typescript check reading another job's result for its parts'": [replace(C, "          RESULT: ${{ needs.typescript-parts.result }}\n", "          RESULT: ${{ needs.changes.result }}\n")],
  "462 the typescript check running the tests itself, with no parts": [replace(C, "    strategy:\n      fail-fast: false\n", "")],
  "138 a secret in the env at the top of checks.yml, which a merge group's run would be given": [replace(C, '  WRANGLER_HIDE_BANNER: "true"\n', `  WRANGLER_HIDE_BANNER: "true"\n  T: ${SECRET}\n`)],
  "139 checks.yml asking for an OIDC token": [replace(C, "permissions:\n  contents: read\n", "permissions:\n  contents: read\n  id-token: write\n")],
  "140 checks-ios.yml also on merge_group": [replace(I, "on:\n", `on:\n${MERGE_GROUP}`)],
  // Downloads that fail (#825): apt-get and the runner's network are tried again, and Gradle is told whether its cache was restored.
  "141 a job of checks.yml installing libc++ with one try of apt-get": [replace(C, `run: ${APT_INSTALL_LIBCXX}\n      - name: Install the Rust of rust-toolchain.toml\n`, "run: sudo apt-get update && sudo apt-get install --yes --no-install-recommends libc++-dev libc++abi-dev\n      - name: Install the Rust of rust-toolchain.toml\n")],
  "142 the android job not telling gradle-retry.sh whether Gradle's cache was restored": [replace(C, `        env:\n          GRADLE_CACHE_RESTORED: ${GRADLE_STEP_ENV.GRADLE_CACHE_RESTORED}\n`, "")],
  "143 the android job telling gradle-retry.sh the cache was restored, whatever was": [replace(C, `GRADLE_CACHE_RESTORED: ${GRADLE_STEP_ENV.GRADLE_CACHE_RESTORED}\n`, 'GRADLE_CACHE_RESTORED: "true"\n')],
  "144 the android job telling gradle-retry.sh about another cache": [replace(C, `        id: ${GRADLE_CACHES_STEP}\n        with:\n          path: ~/.gradle/caches\n`, "        with:\n          path: ~/.gradle/caches\n"), replace(C, "        with:\n          path: ~/.gradle/wrapper\n", `        id: ${GRADLE_CACHES_STEP}\n        with:\n          path: ~/.gradle/wrapper\n`)],
  "145 an env on another step of checks.yml": [replace(C, "      - name: cargo fmt --check\n", "      - name: cargo fmt --check\n        env:\n          RUSTFLAGS: -A warnings\n")],
  "146 an id on another step of checks.yml": [replace(C, "      - name: cargo fmt --check\n", "      - name: cargo fmt --check\n        id: fmt\n")],
  "147 checks-ios.yml checking out before the runner reaches github.com": [replace(I, `      - name: Wait until the runner reaches github.com\n        run: ${WAIT_FOR_GITHUB}\n`, "")],
  // Skipping by path (#206): a required check runs through the changes job, always in the merge queue, and fails when that job fails.
  "200 a required check that does not go through the changes job": [replace(C, GO_HEAD, "  go:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 30\n    steps:\n")],
  "201 a required check that does not need the changes job, whose result and output are then empty": [replace(C, GO_JOB, "  go:\n")],
  "202 a required check that needs another job": [replace(C, GO_JOB, "  go:\n    needs: typescript\n")],
  "203 a required check with no if: skipped when the changes job fails": [replace(C, GO_IF, "")],
  "204 a required check whose if has no status function: skipped when the changes job fails": [replace(C, GO_IF, "    if: needs.changes.outputs.go == 'true'\n")],
  "205 a required check whose if does not look at the changes job's result: skipped when that job fails": [replace(C, GO_IF, "    if: always() && (github.event_name != 'pull_request' || needs.changes.outputs.go == 'true')\n")],
  "206 a required check with success() for always(): skipped when the changes job fails": [replace(C, GO_IF, GO_IF.replace("always()", "success()"))],
  "207 a required check with !cancelled() for always(): skipped when the run is cancelled before the changes job ends": [replace(C, GO_IF, `    if: "${GO_IF.slice("    if: ".length, -1).replace("always()", "!cancelled()")}"\n`)],
  "208 a required check that can be skipped on merge_group": [replace(C, GO_IF, "    if: always() && (needs.changes.result != 'success' || needs.changes.outputs.go == 'true')\n")],
  "209 a required check that runs on merge_group only when the changes job says so": [replace(C, GO_IF, "    if: always() && (needs.changes.result != 'success' || (github.event_name != 'pull_request' && needs.changes.outputs.go == 'true') || needs.changes.outputs.go == 'true')\n")],
  "210 a required check that reads another check's output": [replace(C, jobIf("android"), jobIf("go"))],
  "211 a required check skipped when its output is true": [replace(C, GO_IF, GO_IF.replace("== 'true'", "!= 'true'"))],
  "212 a required check without the step that fails unless the changes job succeeded": [replace(C, `${GO_IF}    runs-on: ubuntu-24.04\n    timeout-minutes: 30\n    steps:\n${CHANGES_SUCCEEDED}`, `${GO_IF}    runs-on: ubuntu-24.04\n    timeout-minutes: 30\n    steps:\n`)],
  "213 a required check whose first step succeeds whatever the changes job did": [replace(C, 'run: test "$CHANGES_RESULT" = success\n', 'run: test "$CHANGES_RESULT" != skipped\n')],
  "232 the changes job's result put into the first step's command, not its env": [replace(C, CHANGES_SUCCEEDED, '      - name: The changes job succeeded\n        run: test "${{ needs.changes.result }}" = success\n')],
  "233 the first step reading another job's result": [replace(C, "          CHANGES_RESULT: ${{ needs.changes.result }}\n", "          CHANGES_RESULT: ${{ needs.typescript.result }}\n")],
  "214 the step about the changes job after the others": [replace(C, `${CHANGES_SUCCEEDED}      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n`, `      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1\n        with:\n          persist-credentials: false\n${CHANGES_SUCCEEDED}`)],
  "215 a required check whose if reads something else": [replace(C, GO_IF, GO_IF.replace("always() &&", "always() && github.actor != 'x' &&"))],
  "216 a required check that reports success when it fails": [replace(C, GO_JOB, `${GO_JOB}    continue-on-error: true\n`)],
  "217 the changes job with an action that is not GitHub's, in place of the checkout": [replace(C, CHANGES_CHECKOUT, `      - uses: dorny/paths-filter@${SHA} # v3.0.2\n`)],
  "218 the changes job with an action that is not GitHub's, after the checkout": [replace(C, CHANGES_CHECKOUT, `${CHANGES_CHECKOUT}      - uses: tj-actions/changed-files@${SHA} # v46.0.5\n`)],
  "219 the changes job with an action of the list that it does not need": [replace(C, CHANGES_CHECKOUT, `${CHANGES_CHECKOUT}      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0\n        with:\n          node-version: 22.23.4\n          package-manager-cache: false\n`)],
  "220 the changes job running a command other than the script": [replace(C, CHANGES_RUN, '        run: echo "go=false" >> "$GITHUB_OUTPUT"\n')],
  "221 the changes job running the script and something more": [replace(C, CHANGES_RUN, "        run: bash .github/workflows/changed-paths.sh || true\n")],
  "222 an output of the changes job written in, not the script's": [replace(C, "      go: ${{ steps.paths.outputs.go }}\n", "      go: false\n")],
  "223 an output of the changes job that is another check's": [replace(C, "      go: ${{ steps.paths.outputs.go }}\n", "      go: ${{ steps.paths.outputs.android }}\n")],
  "224 a path less in a list the changes job is given": [replace(C, " cmd/** crl/** prooflog/**", " crl/** prooflog/**")],
  "225 a path more in a list the changes job is given": [replace(C, ' .github/workflows/cache.yml .github/workflows/gradle-retry.sh"\n', ' .github/workflows/cache.yml .github/workflows/gradle-retry.sh docs/**"\n')],
  "226 the changes job without the whole history": [replace(C, "          fetch-depth: 0\n", "")],
  "227 the changes job keeping the token": [replace(C, "          persist-credentials: false\n          fetch-depth: 0\n", "          fetch-depth: 0\n")],
  "228 the changes job with an if": [replace(C, "  changes:\n", "  changes:\n    if: github.event_name == 'pull_request'\n")],
  "229 the changes job that cannot fail": [replace(C, "  changes:\n", "  changes:\n    continue-on-error: true\n")],
  "230 no changes job": [replace(C, "  changes:\n", "  other:\n")],
  "231 the commits put into the script's command, not its env": [replace(C, CHANGES_RUN, "        run: BASE_SHA=${{ github.event.pull_request.base.sha }} bash .github/workflows/changed-paths.sh\n")],
  // checks-circuits.yml (#247): like checks-browser.yml, and its one job exactly as written in test/workflows.ts.
  "300 checks-circuits.yml also on merge_group": [replace(CIRCUITS_WORKFLOW, "on:\n", `on:\n${MERGE_GROUP}`)],
  "301 checks-circuits.yml on every pull request": [replace(CIRCUITS_WORKFLOW, "    paths:\n", "    paths-ignore:\n")],
  "302 a path less in checks-circuits.yml": [replace(CIRCUITS_WORKFLOW, "      - verifier/vk/**\n", "")],
  "303 checks-circuits.yml on pull_request_target": [replace(CIRCUITS_WORKFLOW, "  pull_request:\n", "  pull_request_target:\n")],
  "304 checks-circuits.yml in the concurrency group of checks-browser.yml": [replace(CIRCUITS_WORKFLOW, "  group: checks-circuits-", "  group: checks-browser-")],
  "305 checks-circuits.yml with write permissions": [replace(CIRCUITS_WORKFLOW, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
  "306 a secret in the env of checks-circuits.yml": [replace(CIRCUITS_WORKFLOW, "jobs:\n", "env:\n  T: ${{ secrets.X }}\n\njobs:\n")],
  "307 an action not in the list in checks-circuits.yml": [replace(CIRCUITS_WORKFLOW, "      - name: Install pnpm\n", `      - uses: actions/github-script@${SHA} # v9.0.0\n      - name: Install pnpm\n`)],
  "308 the circuits job running a nargo that is not the one fetch-nargo.sh checked": [replace(CIRCUITS_WORKFLOW, `run: '"$(./fetch-nargo.sh)" test --workspace'`, "run: nargo test --workspace")],
  "309 the circuits job taking circom from somewhere else": [replace(CIRCUITS_WORKFLOW, 'run: circom="$(./fetch-circom.sh)"', 'run: cargo install circom && circom="$(which circom)"')],
  "310 the circuits job without the rebuild": [replace(CIRCUITS_WORKFLOW, "        run: ./rebuild.sh\n", "        run: true\n")],
  "311 the circuits job taking the circom column's \"not run\"": [replace(CIRCUITS_WORKFLOW, "run: diff -u results/equivalence.md out/equivalence.md && ", "run: ")],
  "312 one more step in the circuits job": [replace(CIRCUITS_WORKFLOW, "      - name: pnpm test", "      - run: curl -o .zkID/x https://example.invalid/x\n        working-directory: circuits\n      - name: pnpm test")],
  "313 a step of the circuits job in another directory": [replace(CIRCUITS_WORKFLOW, "        working-directory: circuits\n        run: ./rebuild.sh", "        working-directory: circuits/fuzz\n        run: ./rebuild.sh")],
  "314 the circuits job with an env": [replace(CIRCUITS_WORKFLOW, "    timeout-minutes: ", "    env:\n      ZKID_CIRCOM_BUILD: /tmp/x\n    timeout-minutes: ")],
  // The studio's deploy workflow (#767): the same two jobs, a token of its own.
  "320 the studio's deploy holding the back end's token": [replace(S, STUDIO_SECRET, SECRET)],
  "321 the back end's deploy holding the studio's token": [replace(D, SECRET, STUDIO_SECRET)],
  "322 the studio's build job holding the token": [replace(S, "      - run: pnpm install --frozen-lockfile\n", `      - run: pnpm install --frozen-lockfile\n        env:\n          CLOUDFLARE_API_TOKEN: ${STUDIO_SECRET}\n`)],
  "323 a step of the repository's code before the studio's upload": [replace(S, "      - name: Upload to iamreal-studio-test\n", "      - run: node --experimental-strip-types scripts/build-deploy.ts out\n        working-directory: studio\n      - name: Upload to iamreal-studio-test\n")],
  "324 the studio's upload from the back end's directory, with the back end's bindings": [replace(S, "        working-directory: studio\n        env:", "        working-directory: worker\n        env:")],
  "325 the studio's upload bundling again": [replace(S, " --no-bundle --config wrangler.jsonc", " --config wrangler.jsonc")],
  "326 the studio's upload reading a .env file of the checkout": [replace(S, " --experimental-provision=false --env-file=/dev/null", " --experimental-provision=false")],
  "327 the studio's wrangler installed with install scripts": [replace(S, "--ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-studio", "--filter iamreal-studio")],
  "328 the studio deployed by a pull request": [replace(S, "on:\n  push:\n    branches:\n      - main\n", "on:\n  pull_request:\n")],
  "329 the studio deployed by hand, from any branch": [replace(S, "on:\n  push:\n", "on:\n  workflow_dispatch:\n  push:\n")],
  "330 the studio's deploy allowed to restore caches": [replace(S, "cache-mode: none\n", "cache-mode: read\n")],
  "331 the studio's deploy sharing the back end's concurrency group": [replace(S, "  group: deploy-studio-test\n", "  group: deploy-test\n")],
  "332 the studio's deploy job without the build job": [replace(S, "  deploy:\n    needs: build\n", "  deploy:\n")],
  "334 the studio's upload going on when wrangler fails": [replace(S, "--env-file=/dev/null 2>&1", "--env-file=/dev/null || true 2>&1")],
  "420 the upload without pipefail, so that a failed upload is a step that passed": [replace(D, "run: set -o pipefail; ", "run: ")],
  "421 the studio's upload without pipefail": [replace(S, "else set -o pipefail; ", "else ")],
  "422 the upload printing the values of the Worker's settings at Cloudflare": [(f) => void (f[D] = f[D]!.replace(/ 2>&1 \| awk '.*'\n$/, "\n"))],
  "423 the studio's upload printing them": [(f) => void (f[S] = f[S]!.replace(/ 2>&1 \| awk '.*'; fi\n$/, "; fi\n"))],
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
  CHANGES[`71 ${label} in a comment`] = [replace(C, "jobs:\n", `# a comment${ch}with it\njobs:\n`)];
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
    replace(U, '      - name: Sign the app ad hoc with its entitlements, for the export to read\n        run: codesign --force --sign - --timestamp=none --entitlements ios/Config/IamrealApp.entitlements "$RUNNER_TEMP/IamrealApp.xcarchive/Products/Applications/IamrealApp.app" && codesign --verify "$RUNNER_TEMP/IamrealApp.xcarchive/Products/Applications/IamrealApp.app"\n', ""),
  ],
  // The app domain (#532): the signed app declares the test site's, and only it.
  "ios-upload 17 the signed app's associated domains not checked": [
    replace(U, ` && test "$(/usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:0' "$RUNNER_TEMP/entitlements.plist")" = applinks:test-app.iamreal.tw && ! /usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:1' "$RUNNER_TEMP/entitlements.plist" > /dev/null 2>&1`, ""),
  ],
  "ios-upload 18 the signed app's associated domains let through with more than the app domain": [
    replace(U, ` && ! /usr/libexec/PlistBuddy -c 'Print :com.apple.developer.associated-domains:1' "$RUNNER_TEMP/entitlements.plist" > /dev/null 2>&1`, ""),
  ],
  "ios-upload 19 another app domain": [replace(U, " = applinks:test-app.iamreal.tw && ", " = applinks:app.iamreal.tw && ")],
  "ios-upload 20 the profile not checked for associated domains": [
    replace(U, ` && /usr/libexec/PlistBuddy -c 'Print :Entitlements:com.apple.developer.associated-domains' "$RUNNER_TEMP/profile.plist" > /dev/null`, ""),
  ],
  "ios-upload 21 the app signed ad hoc with the development build's entitlements": [
    replace(U, "--entitlements ios/Config/IamrealApp.entitlements", "--entitlements ios/Config/IamrealAppDev.entitlements"),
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

// The Android app's whole flow (#911): the maintainer's computer takes what main's run says for half of the
// commit status the uploads ask for, so nothing may make that run pass without the flow, and nothing may
// give it a token that writes.
const F = "android-flow.yml";
const FLOW_STEP = "      - name: This part of the card proof flow\n";
const FLOW_RUN = '        run: ANDROID_HOME="$RUNNER_TEMP/emulator/sdk" bash ../.github/workflows/android-flow.sh "$RUNNER_TEMP/flow/flow.log" ${{ matrix.part }}\n';
const FLOW_RESULT = '        run: echo "the parts together ended with $RESULT" && [ "$RESULT" = success ]\n';
const FLOW_ALL = '      - name: The parts are the whole flow\n        run: node --experimental-strip-types android/test/flow.ts --all-of "$RUNNER_TEMP/parts"\n';
const FLOW_PUSH = "  push:\n    branches:\n      - main\n";
Object.assign(CHANGES, {
  "android-flow 1 not on main": [replace(F, FLOW_PUSH, "")],
  "android-flow 2 on a push to any branch": [replace(F, FLOW_PUSH, "  push:\n")],
  "android-flow 3 on main only when some paths change, so that a commit there has no result": [replace(F, FLOW_PUSH, `${FLOW_PUSH}    paths:\n      - android/**\n`)],
  "android-flow 4 on pull_request_target": [replace(F, "  pull_request:\n", "  pull_request_target:\n")],
  "android-flow 5 in the merge queue": [replace(F, "on:\n", `on:\n${MERGE_GROUP}`)],
  "android-flow 6 a path less": [replace(F, "      - device-core/**\n", "")],
  "android-flow 7 a token that can write the status itself": [replace(F, "permissions:\n  contents: read\n", "permissions:\n  contents: read\n  statuses: write\n")],
  "android-flow 8 the job with a token that can write the status itself": [replace(F, "    timeout-minutes: 45\n", "    timeout-minutes: 45\n    permissions:\n      statuses: write\n")],
  "android-flow 9 a secret given to the flow": [replace(F, '          IAMREAL_SKIP_BUILD: "1"\n', `          IAMREAL_SKIP_BUILD: "1"\n          T: ${SECRET}\n`)],
  "android-flow 10 allowed to save caches": [replace(F, "cache-mode: read\n", "cache-mode: write\n")],
  "android-flow 11 a run on main cancelled by the next merge": [replace(F, CANCEL_ON_PR, "  cancel-in-progress: true\n")],
  "android-flow 12 main's runs in one group with the pull requests'": [replace(F, "  group: android-flow-${{ github.event.pull_request.number || github.ref }}\n", "  group: android-flow\n")],
  "android-flow 13 passing when the flow fails": [replace(F, FLOW_STEP, `${FLOW_STEP}        continue-on-error: true\n`)],
  "android-flow 14 the flow's exit code ignored": [replace(F, FLOW_RUN, FLOW_RUN.replace(/\n$/, " || true\n"))],
  "android-flow 15 the flow run only on a pull request": [replace(F, FLOW_STEP, `${FLOW_STEP}        if: github.event_name == 'pull_request'\n`)],
  "android-flow 16 a flow that takes too long cancelled with the job, not failed": [replace(F, "        timeout-minutes: 25\n", "")],
  "android-flow 16b an emulator that hangs cancelled with the job, not failed": [replace(F, "        timeout-minutes: 15\n", "")],
  "android-flow 17 bb not checked": [replace(F, `      - name: bb is the one of bb.js 6.0.0\n        run: ${CHECK_BB}\n`, "")],
  "android-flow 18 another commit checked out": [replace(F, "          persist-credentials: false\n      - uses: actions/setup-go", "          persist-credentials: false\n          ref: main\n      - uses: actions/setup-go")],
  "android-flow 20 a part less": [replace(F, "          - 8\n", "")],
  "android-flow 21 a part twice, in place of another": [replace(F, "          - 8\n", "          - 7\n")],
  "android-flow 22 a part that fails stops the others": [replace(F, "      fail-fast: false\n", "")],
  "android-flow 23 the result skipped, not failed, when a part failed": [replace(F, "    needs: part\n    if: always()\n", "    needs: part\n")],
  "android-flow 24 the result not waiting for the parts": [replace(F, "    needs: part\n", "")],
  "android-flow 25 a part that failed or was skipped taken for a pass": [replace(F, FLOW_RESULT, '        run: echo "the parts together ended with $RESULT"\n')],
  "android-flow 26 the parts not compared with the whole flow": [replace(F, FLOW_ALL, "")],
  "android-flow 19 a third job": [(f: Record<string, string>) => void (f[F] += "  other:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: true\n")],
});

// The daily re-verification (#421): by its schedule and by hand only, no secret, no cache, a token
// that can only read, the command and the address written in test/workflows.ts.
const R = "reverify.yml";
const REVERIFY_RUN = "        run: bash .github/workflows/reverify.sh test https://test-data.iamreal.tw/\n";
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
  "reverify 12 bb not checked": [replace(R, `      - name: bb is the one of bb.js 6.0.0\n        run: ${CHECK_BB}\n`, "")],
  "reverify 13 the packages installed with their install scripts": [replace(R, "        run: pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile --registry=https://registry.npmjs.org/ --filter iamreal-web\n", "        run: pnpm install --frozen-lockfile\n")],
  "reverify 14 a run cancelling the one before": [replace(R, "  group: reverify\n  cancel-in-progress: false\n", "  group: reverify\n  cancel-in-progress: true\n")],
  "reverify 15 an action at a tag": [replace(R, `      - uses: actions/setup-go@${ACTIONS["actions/setup-go"]!.sha} # ${ACTIONS["actions/setup-go"]!.version}\n`, "      - uses: actions/setup-go@v7\n")],
  "reverify 16 the production proof log running before its site is there": [replace(R, "  production:\n    if: false\n", "  production:\n")],
});

for (const [name, changes] of Object.entries(CHANGES)) {
  test(`turned away: ${name}`, () => {
    const files = realFiles();
    for (const change of changes) change(files);
    assert.notDeepEqual(workflowProblems(files), [], "the rules let this change through");
  });
}

// The caches (#203): only cache.yml, on pushes to main, may save one; checks.yml and checks-ios.yml only restore;
// the other workflows use none. Each change here must be turned away for the reason given, not
// only because a job is no longer the one written in test/workflows.ts.
const K = "cache.yml";
const { registry: REGISTRY, target: TARGET } = DEVICE_CORE_CACHES;
const { gradleCaches: GRADLE } = ANDROID_CACHES;
const cacheStep = (action: string, cache: { readonly path: string; readonly key: string }): string => {
  const { sha, version } = ACTIONS["actions/cache"]!;
  return `      - uses: ${action}@${sha} # ${version}\n        with:\n          path: ${cache.path}\n          key: ${cache.key}\n`;
};
/** How the keys of the caches that hold target/ name device-core/'s own sources. */
const SOURCES_IN_KEY = DEVICE_CORE_SOURCES.map((d) => `, '${d}/**'`).join("");
const GO_BUILD = "      - run: go build ./...\n";
const AFTER_CHECKOUT = "          persist-credentials: false\n";
const CHECKOUT = `      - uses: actions/checkout@${ACTIONS["actions/checkout"]!.sha} # ${ACTIONS["actions/checkout"]!.version}\n        with:\n${AFTER_CHECKOUT}`;
const ANDROID_STEPS_START = `  android:\n    needs: changes\n${jobIf("android")}    runs-on: ubuntu-24.04\n    timeout-minutes: 30\n    steps:\n${CHANGES_SUCCEEDED}${CHECKOUT}`;
const GRADLE_CLEANUP = `      - name: Leave Gradle's lock files and gc.properties out of the cache\n        run: find "$HOME/.gradle/caches" -type f \\( -name "*.lock" -o -name gc.properties \\) -delete\n`;
const NOT_ONLY_MAIN = /^cache\.yml: saves a cache and is not triggered by a push to main only/;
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
  "153 checks-browser.yml restoring a cache": {
    changes: [replace(B, AFTER_CHECKOUT, `${AFTER_CHECKOUT}${cacheStep("actions/cache/restore", REGISTRY)}`)],
    problem: /^checks-browser\.yml: line \d+: uses actions\/cache\/restore: this workflow may use no cache/,
  },
  "154 checks-ios.yml with the action that also saves": {
    changes: [replace(I, AFTER_CHECKOUT, `${AFTER_CHECKOUT}${cacheStep("actions/cache", IOS_CACHES.target)}`)],
    problem: /^checks-ios\.yml: line \d+: uses actions\/cache, which saves a cache: this workflow may only restore one/,
  },
  "155 cache.yml also on pull_request, where a pull request's code would run before the save": {
    changes: [replace(K, "on:\n  push:\n", "on:\n  pull_request:\n  push:\n")],
    problem: NOT_ONLY_MAIN,
  },
  "156 cache.yml on a push to any branch": {
    changes: [replace(K, "  push:\n    branches:\n      - main\n", "  push:\n")],
    problem: NOT_ONLY_MAIN,
  },
  "157 cache.yml also on merge_group, whose branch holds a pull request's change": {
    changes: [replace(K, "on:\n", `on:\n${MERGE_GROUP}`)],
    problem: NOT_ONLY_MAIN,
  },
  "158 cache.yml also started by hand, on any branch": {
    changes: [replace(K, "on:\n", "on:\n  workflow_dispatch:\n")],
    problem: NOT_ONLY_MAIN,
  },
  "159 cache.yml in the concurrency group of the deploy, which would then wait for it": {
    changes: [replace(K, "  group: cache\n", "  group: deploy-test\n")],
    problem: /^cache\.yml: concurrency is not group cache, one run at a time and none cancelled/,
  },
  "160 a secret in cache.yml, which the step that saves would hold": {
    changes: [replace(K, "    timeout-minutes: 30\n", `    timeout-minutes: 30\n    env:\n      T: ${SECRET}\n`)],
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
    changes: [replace(K, "    timeout-minutes: 30\n", "    timeout-minutes: 30\n    permissions:\n      contents: write\n")],
    problem: /^cache\.yml: the jobs are not exactly the ones in test\/workflows\.ts/,
  },
  "164 one more step in cache.yml before the save": {
    changes: [replace(K, "      - name: cargo clippy\n", "      - run: curl -o target/x https://example.invalid/x\n        working-directory: device-core\n      - name: cargo clippy\n")],
    problem: /^cache\.yml: the jobs are not exactly the ones in test\/workflows\.ts/,
  },
  "165 a cache of checks.yml restored by the start of its key, so for another Cargo.lock or another Rust": {
    changes: [replace(C, "          path: device-core/target\n", "          path: device-core/target\n          restore-keys: device-core-target-\n")],
    problem: /^checks\.yml: job device-core: step 3: actions\/cache\/restore is not given exactly /,
  },
  "166 a cache of checks.yml with a key that leaves out the files": {
    changes: [replace(C, `          key: ${TARGET.key}\n`, "          key: device-core-target\n")],
    problem: /^checks\.yml: job device-core: step 3: actions\/cache\/restore is not given exactly /,
  },
  "167 a restored cache that fails the check when there is none": {
    changes: [replace(C, "          path: device-core/target\n", "          path: device-core/target\n          fail-on-cache-miss: true\n")],
    problem: /^checks\.yml: job device-core: step 3: actions\/cache\/restore is not given exactly /,
  },
  "169 a job of checks.yml other than device-core restoring device-core's cache": {
    changes: [replace(C, GO_BUILD, `${cacheStep("actions/cache/restore", TARGET)}${GO_BUILD}`)],
    problem: /^checks\.yml: job go: step \d+: restores a cache that is not this job's/,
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
    problem: /^checks-browser\.yml: cache-mode is not none/,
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
  "430 the iOS check without the builds": {
    changes: [(f) => void (f[I] = f[I]!.replace(/\n  ios-builds:\n[\s\S]*?\n(?=  # The check of the two)/, "\n"))],
    problem: /^checks-ios\.yml: the jobs are not exactly changes, ios-tests, ios-builds, ios and the one that comments/,
  },
  "436 the iOS tests skipped unless something failed before": {
    changes: [replace(I, "      - name: Build the app and run its tests in the simulator\n", "      - name: Build the app and run its tests in the simulator\n        if: failure()\n")],
    problem: /^checks-ios\.yml: job ios-tests: step \d+: keys not allowed: if/,
  },
  "437 the failure of the iOS tests kept under another name": {
    changes: [replace(I, "          name: ios-failure\n", "          name: screens-ios\n")],
    problem: /^checks-ios\.yml: job ios-tests: step \d+: keys not allowed: if/,
  },
  // The steps of ios-builds that test its checks are skipped by path, and nothing else of the job is (#1084).
  "1084 the builds not waiting for the changes job": {
    changes: [replace(I, "  ios-builds:\n    needs: changes\n", "  ios-builds:\n")],
    problem: /^checks-ios\.yml: job ios-builds: does not wait for the changes job, and only for it/,
  },
  "1084 the builds starting when the changes job failed": {
    changes: [replace(I, "  ios-builds:\n    needs: changes\n", "  ios-builds:\n    needs: changes\n    if: always()\n")],
    problem: /^checks-ios\.yml: job ios-builds: keys not allowed: if/,
  },
  "1084 an archive skipped with the test of its check": {
    changes: [replace(I, "      - name: Archive the production app as upload-ios.yml does\n", "      - name: Archive the production app as upload-ios.yml does\n        if: needs.changes.outputs.reverse-tests != 'false'\n")],
    problem: /^checks-ios\.yml: job ios-builds: step \d+: keys not allowed: if/,
  },
  "1084 the release build skipped": {
    changes: [replace(I, "      - name: Build the release configuration, with its checks\n", "      - name: Build the release configuration, with its checks\n        if: needs.changes.outputs.reverse-tests != 'false'\n")],
    problem: /^checks-ios\.yml: job ios-builds: step \d+: keys not allowed: if/,
  },
  "1084 a test of a check skipped unless the changes job says true: skipped too when it says nothing": {
    changes: [(f) => void (f[I] = f[I]!.replaceAll("        if: needs.changes.outputs.reverse-tests != 'false'\n", "        if: needs.changes.outputs.reverse-tests == 'true'\n"))],
    problem: /^checks-ios\.yml: job ios-builds: step \d+: keys not allowed: if/,
  },
  "1084 a test of a check skipped on main": {
    changes: [(f) => void (f[I] = f[I]!.replaceAll("        if: needs.changes.outputs.reverse-tests != 'false'\n", "        if: github.event_name == 'workflow_dispatch'\n"))],
    problem: /^checks-ios\.yml: job ios-builds: step \d+: keys not allowed: if/,
  },
  "1084 a test of a check left out": {
    changes: [(f) => void (f[I] = f[I]!.replace(/      - name: check-archive\.sh turns away what it should, on the test app's archive\n(?: {8}.*\n)+/, ""))],
    problem: /^checks-ios\.yml: job ios-builds: not exactly the job in test\/workflows\.ts/,
  },
  "1084 the changes job of checks-ios.yml with a file taken off its list": {
    changes: [replace(I, " ios/archive.sh ", " ")],
    problem: /^checks-ios\.yml: job changes: not exactly the job in test\/workflows\.ts/,
  },
  "1084 the changes job of checks-ios.yml always saying false": {
    changes: [replace(I, "      EVENT_NAME: ${{ github.event_name }}\n      BASE_SHA: ${{ github.event.pull_request.base.sha }}\n      HEAD_SHA: ${{ github.event.pull_request.head.sha }}\n      CHECKS: \"reverse-tests\"\n", "      EVENT_NAME: pull_request\n      BASE_SHA: ${{ github.sha }}\n      HEAD_SHA: ${{ github.sha }}\n      CHECKS: \"reverse-tests\"\n")],
    problem: /^checks-ios\.yml: job changes: not exactly the job in test\/workflows\.ts/,
  },
  "431 the iOS check not waiting for the builds": {
    changes: [replace(I, "      - ios-builds\n", "")],
    problem: /^checks-ios\.yml: job ios: not exactly the job in test\/workflows\.ts/,
  },
  "432 the iOS check skipped, so not failed, when a job it waits for failed": {
    changes: [replace(I, "    if: always()\n", "")],
    problem: /^checks-ios\.yml: job ios: not exactly the job in test\/workflows\.ts/,
  },
  "433 the iOS check taking builds that were skipped for builds that passed": {
    changes: [replace(I, '[ "$BUILDS" = success ]', '[ "$BUILDS" != failure ]')],
    problem: /^checks-ios\.yml: job ios: not exactly the job in test\/workflows\.ts/,
  },
  "434 the iOS tests allowed to be skipped": {
    changes: [replace(I, "  ios-tests:\n", "  ios-tests:\n    if: github.event_name == 'push'\n")],
    problem: /^checks-ios\.yml: job ios-tests: keys not allowed: if/,
  },
  "435 the iOS builds allowed to fail": {
    changes: [replace(I, "  ios-builds:\n", "  ios-builds:\n    continue-on-error: true\n")],
    problem: /^checks-ios\.yml: job ios-builds: keys not allowed: continue-on-error/,
  },
  // device-core/'s own sources (#838): in the key of every cache that holds target/, and given an old time.
  "182 the ios job restoring the device-core job's cache": {
    changes: [replace(I, `          key: ${IOS_CACHES.target.key}\n`, `          key: ${TARGET.key}\n`)],
    problem: /^checks-ios\.yml: job ios-tests: step \d+: actions\/cache\/restore is not given exactly /,
  },
  "183 the ios job restoring a target/ whose key leaves out device-core/'s sources, which then are not built": {
    changes: [replace(I, `          key: ${IOS_CACHES.target.key}\n`, `          key: ${IOS_CACHES.target.key.replace(SOURCES_IN_KEY, "")}\n`)],
    problem: /^checks-ios\.yml: job ios-tests: step \d+: actions\/cache\/restore is not given exactly /,
  },
  "184 the device-core job restoring a target/ whose key leaves out device-core/'s sources": {
    changes: [replace(C, `          key: ${TARGET.key}\n`, `          key: ${TARGET.key.replace(SOURCES_IN_KEY, "")}\n`)],
    problem: /^checks\.yml: job device-core: step \d+: actions\/cache\/restore is not given exactly /,
  },
  "185 the ios job restoring a target/ by the start of its key, so built from other sources": {
    changes: [replace(I, `          key: ${IOS_CACHES.target.key}\n`, `          key: ${IOS_CACHES.target.key}\n          restore-keys: ios-target-\n`)],
    problem: /^checks-ios\.yml: job ios-tests: step \d+: actions\/cache\/restore is not given exactly /,
  },
  "186 the ios job giving an old time to a file that is in no key": {
    changes: [replace(I, OLD_SOURCES, OLD_SOURCES.replace("device-core/prover", "device-core/prover spec"))],
    problem: /^checks-ios\.yml: job ios-tests: not exactly the job in test\/workflows\.ts/,
  },
  "187 cache.yml's ios job building with another Xcode than the check": {
    changes: [replace(K, `      DEVELOPER_DIR: ${IOS_DEVELOPER_DIR}\n`, "      DEVELOPER_DIR: /Applications/Xcode.app/Contents/Developer\n")],
    problem: /^cache\.yml: the jobs are not exactly the ones in test\/workflows\.ts/,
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
  "190 the android job restoring device-core's target/, built by other commands": {
    changes: [replace(C, ANDROID_STEPS_START, `${ANDROID_STEPS_START}${cacheStep("actions/cache/restore", TARGET)}`)],
    problem: /^checks\.yml: job android: step 2: actions\/cache\/restore is not given exactly /,
  },
  "191 the device-core job restoring android's Gradle cache": {
    changes: [replace(C, `          path: ${TARGET.path}\n          key: ${TARGET.key}\n`, `          path: ${GRADLE.path}\n          key: ${GRADLE.key}\n`)],
    problem: /^checks\.yml: job device-core: step 3: actions\/cache\/restore is not given exactly /,
  },
  "192 an android cache whose key leaves out verification-metadata.xml, so that other libraries get the old cache": {
    changes: [replace(C, ", 'android/gradle/verification-metadata.xml'", "")],
    problem: /^checks\.yml: job android: step 2: actions\/cache\/restore is not given exactly /,
  },
  "193 an android cache restored by the start of its key, so for other libraries or another Gradle": {
    changes: [replace(C, `          key: ${GRADLE.key}\n`, `          key: ${GRADLE.key}\n          restore-keys: android-gradle-caches-\n`)],
    problem: /^checks\.yml: job android: step \d+: actions\/cache\/restore is not given exactly /,
  },
  "194 the whole Gradle home restored, with its init scripts and properties": {
    changes: [replace(C, `          path: ${GRADLE.path}\n`, "          path: ~/.gradle\n")],
    problem: /^checks\.yml: job android: step \d+: actions\/cache\/restore is not given exactly /,
  },
  "195 cache.yml's android job leaving a Gradle daemon running while the caches are saved": {
    changes: [replace(K, "./gradlew --no-daemon build", "./gradlew build")],
    problem: /^cache\.yml: the jobs are not exactly the ones in test\/workflows\.ts/,
  },
  "196 cache.yml's android job building with another JDK than the check, which then reuses nothing": {
    changes: [replace(K, "$JAVA_HOME_17_X64", "$JAVA_HOME_21_X64")],
    problem: /^cache\.yml: the jobs are not exactly the ones in test\/workflows\.ts/,
  },
  "197 cache.yml's android job saving Gradle's lock files and gc.properties": {
    changes: [replace(K, GRADLE_CLEANUP, "")],
    problem: /^cache\.yml: the jobs are not exactly the ones in test\/workflows\.ts/,
  },
  "198 cache.yml's android job deleting more than Gradle's lock files before the save": {
    changes: [replace(K, 'find "$HOME/.gradle/caches"', 'find "$HOME/.gradle"')],
    problem: /^cache\.yml: the jobs are not exactly the ones in test\/workflows\.ts/,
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
    changes: [replace(A, "      - name: Get the parameter files\n", "      - uses: actions/cache/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0\n        with:\n          path: ~/.gradle/caches\n          key: x\n      - name: Get the parameter files\n")],
    problem: /^upload-android\.yml: line \d+: uses actions\/cache\/restore: this workflow may use no cache/,
  },
  "264 a step of the upload job continuing when signing fails": {
    changes: [replace(A, "      - name: Sign the bundle with the upload key\n", "      - name: Sign the bundle with the upload key\n        continue-on-error: true\n")],
    problem: UPLOAD_JOBS_PROBLEM,
  },
  // upload-android-test.yml (#483): the same two jobs, for the test app (ADR-0040).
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
    for (const cache of [TARGET, IOS_CACHES.target, ANDROID_CACHES.aarch64]) {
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

test("the files given an old time are exactly those in the key of every cache that holds target/, and nothing else", () => {
  const targets = [...Object.values(DEVICE_CORE_CACHES), ...Object.values(ANDROID_CACHES), ...Object.values(IOS_CACHES)].filter((c) => c.path.startsWith("device-core/target"));
  assert.equal(targets.length, 5);
  for (const c of targets) for (const d of DEVICE_CORE_SOURCES) assert.ok(c.key.includes(`'${d}/**'`), `${d} is not in the key ${c.key}`);
  // The line, run as a step runs it, in a directory with device-core/ and more in it.
  const dir = mkdtempSync(join(tmpdir(), "old-sources-"));
  try {
    const inside = ["device-core/checks/src/lib.rs", "device-core/checks/tests/common/mod.rs", "device-core/prover/Cargo.toml", "device-core/prover/a name with spaces.rs"];
    const outside = ["device-core/Cargo.lock", "device-core/target/release/libiamreal_device_core.a", "spec/vectors/scope.json"];
    for (const f of [...inside, ...outside]) {
      mkdirSync(join(dir, f, ".."), { recursive: true });
      writeFileSync(join(dir, f), "");
    }
    const year = (f: string): number => statSync(join(dir, f)).mtime.getFullYear();
    execFileSync("bash", ["-e", "-c", OLD_SOURCES], { cwd: dir });
    for (const f of inside) assert.equal(year(f), 2020, f);
    for (const f of outside) assert.notEqual(year(f), 2020, f);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the paths of checks-ios.yml hold every file a key of the ios job's caches hashes: a change to one changes what it restores", () => {
  const hashed = Object.values(IOS_CACHES).flatMap((c) => [...c.key.matchAll(/'([^']+)'/g)].map((m) => m[1]!));
  assert.ok(hashed.includes(".github/workflows/cache.yml") && hashed.includes("ios/Config/Shared.xcconfig"));
  assert.deepEqual(hashed.filter((f) => !matchesPaths(IOS_PATHS, f)), []);
});

test("every file the caches' keys hash is there: hashFiles would leave a misspelt one out of the key without a word", () => {
  for (const f of CACHE_KEY_FILES) {
    if (f.endsWith("/**")) assert.ok(readdirSync(join(REPO, f.slice(0, -3))).length > 0, `${f} matches nothing`);
    else assert.ok(existsSync(join(REPO, f)), `${f} is not in the repository`);
  }
  for (const cache of [...Object.values(DEVICE_CORE_CACHES), ...Object.values(ANDROID_CACHES), ...Object.values(IOS_CACHES)]) {
    const hashed = [...cache.key.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
    assert.ok(hashed.length > 1, cache.key);
    for (const f of hashed) assert.ok(CACHE_KEY_FILES.includes(f), `${f}, in the key of ${cache.path}, is not in CACHE_KEY_FILES`);
  }
});

test("the iOS check passes only when the tests and the builds both did: its command, run for every result a job can have (#1034)", () => {
  const { run } = (IOS_JOBS[IOS_JOB]!.steps as Record<string, string>[])[0]!;
  const results = ["success", "failure", "cancelled", "skipped", ""];
  const passed = results.flatMap((tests) => results.map((builds) => ({ tests, builds }))).filter(({ tests, builds }) => spawnSync("bash", ["-e", "-c", run!], { env: { PATH: process.env.PATH ?? "", TESTS: tests, BUILDS: builds } }).status === 0);
  assert.deepEqual(passed, [{ tests: "success", builds: "success" }]);
});

test("the steps of ios-builds that test its checks, and only they, are skipped by path; the list is the one of #1084 and names what is there (#1084)", () => {
  const builds = IOS_JOBS[IOS_BUILDS_JOB]!;
  assert.equal(builds.needs, CHANGES_JOB);
  assert.equal(builds.if, undefined);
  const steps = builds.steps as Record<string, string>[];
  const skipped = steps.filter((s) => s.if !== undefined);
  assert.deepEqual(skipped, IOS_REVERSE_TEST_STEPS);
  assert.deepEqual(skipped.map((s) => [s.if, /^\.\/check-(app|archive)-test\.sh /.test(s.run!)]), [1, 2, 3].map(() => [IOS_REVERSE_TESTS_IF, true]));
  // What is not skipped: both builds, both archives (archive.sh runs check-archive.sh on what it made), and no step of them runs a test of a check.
  const always = steps.filter((s) => s.if === undefined).map((s) => s.run ?? "");
  assert.deepEqual(always.filter((r) => /-test\.sh/.test(r)), []);
  assert.equal(always.filter((r) => /^xcodebuild .* build$/.test(r)).length, 2);
  assert.deepEqual(always.filter((r) => r.startsWith("./archive.sh ")).map((r) => r.includes("--test-app")), [false, true]);
  assert.match(readFileSync(join(REPO, "ios/archive.sh"), "utf8"), /^"\$here\/check-archive\.sh" /m);
  // The `if`, in the three states of the output: skipped only on the script's `false`.
  assert.equal(IOS_REVERSE_TESTS_IF, "needs.changes.outputs.reverse-tests != 'false'");
  assert.deepEqual(IOS_CHANGES_JOB.outputs, { [IOS_REVERSE_TESTS]: "${{ steps.paths.outputs.reverse-tests }}" });
  // The check ios fails when ios-builds was skipped, as it is when the changes job fails: the test of its command, above.

  // Written out, not read from the list: what the ticket names.
  assert.deepEqual(
    [...IOS_REVERSE_TESTS_PATHS],
    [
      "ios/check-app.sh",
      "ios/check-app-test.sh",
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
  assert.deepEqual(doc.on, CHECKS_ON);
  assert.deepEqual(Object.keys(doc.jobs as object), [CHANGES_JOB, ...REQUIRED_CHECKS.flatMap((check) => (check === TYPESCRIPT_JOB ? [TYPESCRIPT_PARTS_JOB, check] : [check]))]);
  const browserDoc = readYaml(realFiles()[B]!) as Record<string, Yaml>;
  // `paths`: a list of strings under pull_request, each as written (`**` is no special character in YAML here).
  const paths = (browserDoc.on as Record<string, Record<string, Yaml>>).pull_request!.paths as string[];
  assert.equal(paths[0], "web/**");
  assert.equal(paths.at(-1), ".github/workflows/checks-browser.yml");
  assert.deepEqual(Object.keys(browserDoc.jobs as object), ["browser-tests", "browser", "comment-web"]);
  const iosDoc = readYaml(realFiles()[I]!) as Record<string, Yaml>;
  assert.deepEqual((iosDoc.on as Record<string, Record<string, Yaml>>).pull_request!.paths, [...IOS_PATHS]);
  assert.deepEqual(Object.keys(iosDoc.jobs as object), ["changes", "ios-tests", "ios-builds", "ios", "comment-ios"]);
  const circuitsDoc = readYaml(realFiles()[CIRCUITS_WORKFLOW]!) as Record<string, Yaml>;
  assert.deepEqual((circuitsDoc.on as Record<string, Record<string, Yaml>>).pull_request!.paths, [...CIRCUITS_PATHS]);
  assert.deepEqual(Object.keys(circuitsDoc.jobs as object), ["circuits"]);
  const browser = (browserDoc.jobs as Record<string, Record<string, Yaml>>).browser!;
  assert.deepEqual(browser.env, { CHROME: "/usr/bin/google-chrome" });
  assert.ok((browser.steps as Record<string, Yaml>[]).some((s) => s.run === '"$CHROME" --version'));
  assert.deepEqual(readYaml("a: 'it''s # not a comment' # a comment\nb:\n  - x\n  - y: z\n    w: v\n"), { a: "it's # not a comment", b: ["x", { y: "z", w: "v" }] });
});

test("the parts of the browser tests are the scripts of web/ that test in a browser, each once, test:ui in its two halves (#1034)", () => {
  const { scripts } = JSON.parse(readFileSync(join(REPO, "web", "package.json"), "utf8")) as { scripts: Record<string, string> };
  const browserTests = Object.keys(scripts).filter((name) => name.startsWith("test:"));
  assert.deepEqual(BROWSER_PARTS.flatMap((part) => part.split(" ")).sort(), browserTests.filter((name) => name !== "test:ui").sort());
  for (const half of ["1", "2"]) assert.equal(scripts[`test:ui:${half}`], `${scripts["test:ui"]} ${half}`);
});

test("a part of the browser tests fails when one of its tests does, and the check passes only when every part did: their commands, run (#1034)", (t) => {
  const command = (job: string, name: string): string => (BROWSER_JOBS[job]!.steps as Record<string, string>[]).find((s) => s.name === name)!.run!;
  const dir = mkdtempSync(join(tmpdir(), "iamreal-browser-parts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // A pnpm that says what it was asked for, and fails for $FAILS.
  writeFileSync(join(dir, "pnpm"), '#!/bin/sh\necho "$*"\n[ "$2" != "$FAILS" ]\n', { mode: 0o755 });
  const sh = (run: string, env: Record<string, string>) => spawnSync("bash", ["-e", "-c", run], { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH ?? ""}`, ...env } });
  for (const part of BROWSER_PARTS) {
    const tests = part.split(" ");
    const all = sh(command(BROWSER_TESTS_JOB, "The tests of this part, one after the other"), { TESTS: part, FAILS: "" });
    assert.equal(all.status, 0, all.stderr);
    assert.deepEqual(all.stdout.trim().split("\n"), tests.map((name) => `run ${name}`));
    for (const name of tests) assert.notEqual(sh(command(BROWSER_TESTS_JOB, "The tests of this part, one after the other"), { TESTS: part, FAILS: name }).status, 0, name);
  }
  const passing = ["success", "failure", "cancelled", "skipped", ""].filter((RESULT) => sh(command("browser", "Every part passed"), { RESULT }).status === 0);
  assert.deepEqual(passing, ["success"]);
});

test("the parts of the typescript check are the typecheck and the tests of the four packages, each once, worker/'s tests in as many shares as there are parts (#1070)", () => {
  const scripts = (dir: string): Record<string, string> => (JSON.parse(readFileSync(join(REPO, dir, "package.json"), "utf8")) as { scripts: Record<string, string> }).scripts;
  const packages = ["protocol", "worker", "studio", "web"];
  for (const dir of packages) for (const script of ["typecheck", "test"]) assert.ok(scripts(dir)[script], `${dir} has no ${script}`);
  const others = packages.flatMap((dir) => [`${dir}:typecheck`, `${dir}:test`]).filter((check) => check !== "worker:test");
  assert.deepEqual(TYPESCRIPT_PARTS.flat().sort(), others.sort());
  // The share of worker/'s tests: the package's own `test`, on the same files, with the shard and nothing else.
  assert.equal(scripts("worker").test, WORKER_TEST);
  assert.equal(WORKER_TEST_SHARD, 'node --experimental-strip-types --test --test-shard="$SHARD" test/*.test.ts');
  // The workflow as written: one part for each share, 1/n to n/n, and the check waits for them.
  const jobs = (readYaml(realFiles()[C]!) as Record<string, Record<string, Record<string, Yaml>>>).jobs!;
  const n = TYPESCRIPT_PARTS.length;
  assert.deepEqual(
    ((jobs[TYPESCRIPT_PARTS_JOB]!.strategy as Record<string, Record<string, Record<string, string>[]>>).matrix!.include!).map((part) => part.shard),
    Array.from({ length: n }, (_, i) => `${i + 1}/${n}`),
  );
  assert.deepEqual(jobs[TYPESCRIPT_JOB]!.needs, [CHANGES_JOB, TYPESCRIPT_PARTS_JOB]);
});

test("the parts of the typescript check run every test file of worker/ exactly once between them: the command, run for each part on files made here (#1070)", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-typescript-shards-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "test"));
  // More files than parts, and not a multiple of them. Each writes its name where $RAN says when it is run.
  const files = ["admin", "api", "compare", "mirror", "publication", "rebuild", "views"].map((name) => `${name}.test.ts`);
  for (const f of files) writeFileSync(join(dir, "test", f), `import { appendFileSync } from "node:fs";\nimport { test } from "node:test";\ntest("runs", () => appendFileSync(process.env.RAN!, "${f}\\n"));\n`);
  const n = TYPESCRIPT_PARTS.length;
  const ran: string[][] = [];
  for (let i = 1; i <= n; i++) {
    const out = join(dir, `ran-${i}`);
    writeFileSync(out, "");
    // The node that runs this test, and none of its test runner's own variables: with NODE_TEST_CONTEXT the command would run as a file of this run.
    const r = spawnSync("bash", ["-e", "-c", WORKER_TEST_SHARD], { cwd: dir, encoding: "utf8", env: { PATH: `${dirname(process.execPath)}:${process.env.PATH ?? ""}`, SHARD: `${i}/${n}`, RAN: out } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    ran.push(readFileSync(out, "utf8").split("\n").filter(Boolean).sort());
  }
  // Part i runs the files whose place in the sorted list is i - 1 modulo n: none is left out, none run twice, no part is empty.
  for (const [i, share] of ran.entries()) assert.deepEqual(share, files.filter((_, place) => place % n === i), `part ${i + 1}`);
  assert.deepEqual(ran.flat().sort(), files);
});

test("a part of the typescript check fails when one of its other checks does, and the check passes only when every part did: their commands, run (#1070)", (t) => {
  const command = (job: string, name: string): string => (TYPESCRIPT_JOBS[job]!.steps as Record<string, string>[]).find((s) => s.name === name)!.run!;
  const dir = mkdtempSync(join(tmpdir(), "iamreal-typescript-parts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // A pnpm that says what it was asked for, and fails for $FAILS.
  writeFileSync(join(dir, "pnpm"), '#!/bin/sh\necho "$*"\n[ "$2:$4" != "$FAILS" ]\n', { mode: 0o755 });
  const sh = (run: string, env: Record<string, string>) => spawnSync("bash", ["-e", "-c", run], { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH ?? ""}`, ...env } });
  const others = command(TYPESCRIPT_PARTS_JOB, "The other checks of this part, one after the other");
  for (const part of TYPESCRIPT_PARTS) {
    const all = sh(others, { CHECKS: part.join(" "), FAILS: "" });
    assert.equal(all.status, 0, all.stderr);
    assert.deepEqual(all.stdout.trim().split("\n"), part.map((check) => `--dir ${check.split(":")[0]} run ${check.split(":")[1]}`));
    for (const check of part) assert.notEqual(sh(others, { CHECKS: part.join(" "), FAILS: check }).status, 0, check);
  }
  const passing = ["success", "failure", "cancelled", "skipped", ""].filter((RESULT) => sh(command(TYPESCRIPT_JOB, "Every part passed"), { RESULT }).status === 0);
  assert.deepEqual(passing, ["success"]);
});

test("every job of checks.yml uses the bb of bb.js 6.0.0: the SHA-256 it checks is that file's", () => {
  // The package is installed for worker/ too (its devDependency), with every platform's bb in it.
  const bb = join(WORKER_DIR, "node_modules", "@aztec-foundation", "bb.js", "build", "amd64-linux", "bb");
  const pkg = JSON.parse(readFileSync(join(WORKER_DIR, "node_modules", "@aztec-foundation", "bb.js", "package.json"), "utf8")) as { version: string };
  assert.equal(pkg.version, "6.0.0");
  assert.equal(createHash("sha256").update(readFileSync(bb)).digest("hex"), BB_AMD64_LINUX_SHA256);
  assert.ok(realFiles()[C]!.includes(`run: ${CHECK_BB}`));
  assert.ok(INSTALL_PNPM.includes("--registry=https://registry.npmjs.org/"));
});

test("deploying runs no command of the repository: the wrangler configuration has no build command", () => {
  // wrangler runs `build.command` before it uploads, with --no-bundle too: getEntry
  // (src/deployment-bundle/entry.ts in wrangler 4.160.1) calls runCustomBuild whatever the flag,
  // and Cloudflare's documentation says the command "will be run as part of `wrangler dev` and
  // `npx wrangler deploy`" (https://developers.cloudflare.com/workers/wrangler/custom-builds/).
  // A command there would run in the step that has the token.
  const config = unstable_readConfig({ config: join(WORKER_DIR, "wrangler.jsonc"), env: "test" });
  assert.equal(config.build.command, undefined);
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
 * (Chrome, Go, bb). So this is one more reminder, not the list: whoever
 * makes the tests use another directory adds it to the paths.
 */
/**
 * What one source's text names, as written there: the specifiers of its
 * imports (`from "..."`, `import("...")`, `import "..."`) and of the HTML's
 * `<script src>` (from the root of web/, written `./...`), the paths of
 * `new URL("../...", import.meta.url)` up to the first `${`, and the
 * packages of `"go", [... "./<package>"`. The one place these writings are
 * read, for the browser tests' paths and for the typescript check's.
 */
function namesIn(text: string): { specifiers: string[]; urls: string[]; goPackages: string[] } {
  return {
    specifiers: [
      ...[...text.matchAll(/\b(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]!),
      ...[...text.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]!.replace(/^\//, "./")),
    ],
    urls: [...text.matchAll(/new URL\(\s*["'`]((?:\.\.\/)+[^"'`$]*)/g)].map((m) => m[1]!),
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
  // Written out (ROOT_FILES, below), not read from ROOT_FILES_PATHS: e.g. a .pnpmfile.cjs can change what
  // @aztec-foundation/bb.js resolves to, and bb comes from it; a .gitattributes can change the bytes of
  // web/circuits/ and verifier/vk/ that rebuild.sh compares.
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
// Without Go the test of the Go packages is skipped, on a computer. Where the
// whole check is expected (CI, which GitHub Actions sets, or IAMREAL_BB, set
// where the tests that run bb and Go are meant to run) a missing Go fails it
// instead of skipping it.
const goRequired = Boolean(process.env.CI) || Boolean(process.env.IAMREAL_BB);

test(
  "the browser tests run when the Go programs they build change: the directories of those packages and of every package they import are in the paths",
  { skip: !hasGo && !goRequired ? "go is not installed: the Go packages the browser tests build are not looked at" : false },
  () => {
    assert.ok(hasGo, "go is not installed, and CI or IAMREAL_BB is set: this check must run here");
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
  const check = readFileSync(join(REPO, "ios", "check-app.sh"), "utf8");
  for (const m of check.matchAll(/^\S+ ((?:web|verifier|design)\/\S+)$/gm)) read.add(m[1]!);
  for (const m of check.matchAll(/\$repo\/([A-Za-z0-9_.\/-]+)/g)) read.add(m[1]!);
  assert.ok(read.has("spec/vectors/scope.json") && read.has("web/circuits/card_proof_rs2048.json") && read.has("design/copy/app.md") && read.has("design/fonts/GenRyuMin2TW-B.otf"), `the check read the sources: ${[...read].join(", ")}`);
  assert.deepEqual([...read].filter((p) => !matchesPaths(IOS_PATHS, p)), []);
});

/**
 * The files and directories of the repository that the sources of circuits/
 * name, found by reading every tracked file of it: in the JavaScript,
 * `join(ROOT, ...)` (ROOT is circuits/, tests/lib/run.mjs) and
 * `join(dirname(fileURLToPath(import.meta.url)), ...)` (the file's
 * directory), with the parts written as strings, and the imports with a
 * relative path; in the shell scripts, `$root/<path>` (rebuild.sh's root is
 * the repository's) and the committed files rebuild.sh compares with
 * (`compare "<path>`, from the root); in a Nargo.toml, `path = "..."`. A
 * path cut short by a value put together at run time (`${circuit}.vk`)
 * stands for its directory. Not seen: a path put together any other way,
 * what nargo, bb and circom read on their own (the Noir libraries nargo
 * fetches by tag, bb's common reference string), and what the zkID commit
 * holds.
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
    const file = join(REPO, f);
    const text = readFileSync(file, "utf8");
    if (/\.(mjs|js)$/.test(f)) {
      for (const m of text.matchAll(/\bjoin\(\s*ROOT\s*((?:,\s*"[^"]*"\s*)+)/g)) add(resolve(circuits, ...strings(m[1]!)));
      for (const m of text.matchAll(/\bjoin\(\s*dirname\(fileURLToPath\(import\.meta\.url\)\)\s*((?:,\s*"[^"]*"\s*)+)/g)) add(resolve(dirname(file), ...strings(m[1]!)));
      for (const s of namesIn(text).specifiers) if (s.startsWith(".")) add(resolve(dirname(file), s));
    } else if (f.endsWith(".sh")) {
      for (const m of text.matchAll(/\$root\/([A-Za-z0-9_./-]+)/g)) add(join(REPO, m[1]!));
      for (const m of text.matchAll(/\bcompare "([A-Za-z0-9_./-]+)/g)) add(join(REPO, m[1]!));
    } else if (f.endsWith("Nargo.toml")) {
      for (const m of text.matchAll(/\bpath\s*=\s*"([^"]+)"/g)) add(resolve(dirname(file), m[1]!));
    }
  }
  return paths;
}

test("the paths of checks-circuits.yml hold every file of the repository the rebuild and the tests of circuits/ use", () => {
  const named = namedByCircuits();
  for (const p of ["spec/vectors/poseidon2.json", "spec/vectors/declaration-code.json", "web/scripts/strip-circuit.mjs", "web/circuits", "verifier/vk", "circuits/lib", "circuits/tests/lib/run.mjs"]) assert.ok(named.has(p), `the check found ${p}: ${[...named].join(", ")}`);
  const missing = (list: readonly string[]): string[] => [...named].filter((p) => !holds(list, p));
  assert.deepEqual(missing(CIRCUITS_PATHS), []);
  // And a list without one of them is caught.
  assert.deepEqual(missing(CIRCUITS_PATHS.filter((p) => p !== "web/scripts/strip-circuit.mjs")), ["web/scripts/strip-circuit.mjs"]);
  // What is installed, and the workflow itself.
  for (const p of ["pnpm-lock.yaml", "pnpm-workspace.yaml", ".github/workflows/checks-circuits.yml"]) assert.ok(CIRCUITS_PATHS.includes(p), p);
});

test("the committed comparison table has a circom verdict for every case: checks-circuits.yml requires the run's table to be this one, so a run whose circom column says \"not run\" fails", () => {
  // circuits/tests/equivalence.test.mjs writes the table: a header row, a row of ---, then one row per
  // case, the circom column sixth.
  const table = readFileSync(join(REPO, "circuits", "results", "equivalence.md"), "utf8");
  const rows = table
    .split("\n")
    .filter((l) => l.startsWith("| "))
    .map((l) => l.slice(2, -2).split(" | "));
  assert.equal(rows[0]![5], "circom");
  const verdicts = rows.slice(2).map((r) => r[5]!);
  assert.equal(String(verdicts.length), /^(\d+) cases;/m.exec(table)?.[1], "one row per case");
  assert.deepEqual(
    verdicts.filter((v) => !["accept", "reject", "same"].includes(v)),
    [],
  );
});

// Skipping by path (#206): the lists of the four required checks, the script that reads them, and
// what each check uses.

test("the lists of the required checks: one for each, every one with the paths every check has, in the two forms the script reads", () => {
  const files = realFiles();
  const withList = (check: string, list: readonly string[]): CheckLists => ({ ...CHECK_PATHS, [check]: list });
  const without = (check: string, path: string): CheckLists => {
    assert.ok(CHECK_PATHS[check]!.includes(path), `${check} has ${path}`);
    return withList(check, CHECK_PATHS[check]!.filter((p) => p !== path));
  };
  // Each altered set of lists is turned away, for what is wrong with the lists.
  for (const [what, lists] of Object.entries({
    "a list without the lockfile": without("android", "pnpm-lock.yaml"),
    "a list without the workflow": without("go", ".github/workflows/checks.yml"),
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
    assert.ok(problems.some((x) => /is not in the list|not a path or <directory>|not one for each required check/.test(x)), `${what}: ${problems.join("; ")}`);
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
  // Written out, not read from EVERY_CHECK_PATHS: what the ticket says is in every list, the script, and
  // the files at the root that, once added, change how every check installs, builds or checks out.
  for (const p of [".github/workflows/checks.yml", ".github/workflows/changed-paths.sh", "worker/test/workflows.ts", "worker/test/workflows.test.ts", "pnpm-lock.yaml", "pnpm-workspace.yaml", "go.mod", "go.sum", ...ROOT_FILES]) {
    assert.ok(EVERY_CHECK_PATHS.includes(p), p);
    for (const check of REQUIRED_CHECKS) assert.ok(CHECK_PATHS[check]!.includes(p), `${check}: ${p}`);
  }
});

test(".github/workflows/ holds the workflows and the scripts they run", () => {
  assert.deepEqual(readdirSync(WORKFLOWS_DIR).sort(), [...WORKFLOW_FILES, ...SCRIPTS].sort());
  // Like the workflows: printable ASCII only. They are read line by line with them (CONTRIBUTING.md).
  for (const f of SCRIPTS) assert.equal(/[^\x20-\x7e\n]/.exec(readFileSync(join(WORKFLOWS_DIR, f), "utf8")), null, f);
});

test("reverify.sh: prints how many records and how long, each record that is not valid, and ends with iamreal-verify's exit code", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-reverify-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // In place of iamreal-verify: writes its arguments and the bytes of the file it is given as the
  // common reference string, then what the test tells it to.
  const fake = join(dir, "fake-verify");
  writeFileSync(fake, '#!/usr/bin/env bash\nprintf \'%s\\n\' "$@" > "$RUNNER_TEMP/args"\ncp "$4/bn254_g1.dat" "$RUNNER_TEMP/crs-seen"\ncat "$FAKE_STDOUT"\necho "iamreal-verify: $FAKE_STDERR" >&2\nexit "$FAKE_EXIT"\n', { mode: 0o755 });
  const run = (stdout: string, stderr: string, exit: number, args = ["test", "https://test-data.iamreal.tw/"]) => {
    writeFileSync(join(dir, "stdout"), stdout);
    return spawnSync("bash", [join(WORKFLOWS_DIR, REVERIFY_SCRIPT), ...args], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, RUNNER_TEMP: dir, IAMREAL_BB: "/the/bb", IAMREAL_VERIFY: fake, FAKE_STDOUT: join(dir, "stdout"), FAKE_STDERR: stderr, FAKE_EXIT: String(exit) },
    });
  };
  const state = "\nscope iamreal-test:public:0__________\n  cards:\n    E59ECJ4HET5FATK5W27W376YSBYA54YAQMTWD2AXHH8BQB9A74J0  last card proof 2026-11-25  ordinal 1\n      threads alice\n";

  // It passed: the count, the fingerprint and the time; not the list of every record and card.
  const passed = run(`log file: valid\nrecords: 2\nfingerprint: ${"ab".repeat(32)}\n\nrecords:\n  1 valid threads first\n  2 valid threads refresh\n${state}`, "every fingerprint is the proof log's", 0);
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, new RegExp(`^log file: valid\nrecords: 2\nfingerprint: ${"ab".repeat(32)}\nreverify: the test proof log at https://test-data\\.iamreal\\.tw/ passed: exit code 0, \\d+ seconds\n$`));
  assert.match(passed.stderr, /every fingerprint is the proof log's/);
  // What iamreal-verify was asked: the test proof log's table, the public address, bb, and the 64 bytes of the reference string.
  assert.deepEqual(readFileSync(join(dir, "args"), "utf8").split("\n").slice(0, 8), ["-bb", "/the/bb", "-crs", join(dir, "crs"), "-proof-log", "test", "-data", "https://test-data.iamreal.tw/"]);
  assert.equal(createHash("sha256").update(readFileSync(join(dir, "crs-seen"))).digest("hex"), "d6ba9329f8932c12192b37849f772104d20048f76434a3290512d9d814e4116f");

  // A record that is not valid: which, and why; the job fails.
  const invalid = run(`log file: valid\nrecords: 3\nfingerprint: ${"cd".repeat(32)}\n\nrecords:\n  1 valid threads first\n  2 invalid proof (bb verify failed)\n  3 invalid daily_limit\n${state}`, "card-state/2026-11-26.jsonl: card x is different", 1);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stdout, /^records: 3\n/m);
  assert.match(invalid.stdout, /^  2 invalid proof \(bb verify failed\)\n  3 invalid daily_limit\nreverify: the test proof log at \S+ DID NOT PASS .*: exit code 1, \d+ seconds\n$/m);
  assert.doesNotMatch(invalid.stdout, /1 valid|scope|alice/);
  assert.match(invalid.stderr, /card x is different/);

  // A proof log that is broken: the line and the code.
  const broken = run("log file: broken at line 1001: directory (a file is missing)\n", "", 1);
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /^log file: broken at line 1001: directory \(a file is missing\)\nreverify: .* DID NOT PASS/);

  // It could not be checked: said as that, and the job fails too, so that someone looks.
  const unread = run("", "proof-log/fingerprints.jsonl: 503", 2, ["production", "https://data.iamreal.tw/"]);
  assert.equal(unread.status, 2);
  assert.match(unread.stdout, /^reverify: the production proof log at https:\/\/data\.iamreal\.tw\/ could not be checked \(not a failure of the proof log; the next run starts over\): exit code 2, \d+ seconds\n$/);
  assert.match(unread.stderr, /fingerprints\.jsonl: 503/);

  // It did not run to its end (here: no such file): not said to be one of the two above.
  const missing = spawnSync("bash", [join(WORKFLOWS_DIR, REVERIFY_SCRIPT), "test", "https://test-data.iamreal.tw/"], { encoding: "utf8", env: { PATH: process.env.PATH, RUNNER_TEMP: dir, IAMREAL_BB: "/the/bb", IAMREAL_VERIFY: join(dir, "none") } });
  assert.equal(missing.status, 127);
  assert.match(missing.stdout, /did not run to its end .*: exit code 127, \d+ seconds\n$/);
  // Without what it reads from the environment it stops as "could not be checked", not as a proof log that did not pass.
  assert.equal(spawnSync("bash", [join(WORKFLOWS_DIR, REVERIFY_SCRIPT), "test", "https://test-data.iamreal.tw/"], { encoding: "utf8", env: { PATH: process.env.PATH, IAMREAL_BB: "/the/bb" } }).status, 2);

  // Without its two arguments it does not run iamreal-verify.
  rmSync(join(dir, "args"));
  assert.equal(spawnSync("bash", [join(WORKFLOWS_DIR, REVERIFY_SCRIPT), "test"], { encoding: "utf8", env: { PATH: process.env.PATH, RUNNER_TEMP: dir, IAMREAL_BB: "/the/bb", IAMREAL_VERIFY: fake } }).status, 2);
  assert.ok(!existsSync(join(dir, "args")));
});

/** Files at the root that are not there now, and that would change every check if a pull request added them. */
const ROOT_FILES = [".npmrc", ".pnpmfile.cjs", "package.json", "go.work", "go.work.sum", ".cargo/config.toml", ".gitattributes"];

/** What the changes job of checks.yml, or of checks-ios.yml, is given to decide: `CHECKS` and the `*_PATHS` of its env. */
function listsOfTheChangesJob(file: string = C, checks: readonly string[] = REQUIRED_CHECKS): Record<string, string> {
  const doc = readYaml(realFiles()[file]!) as { jobs: Record<string, { env: Record<string, string> }> };
  const lists = Object.fromEntries(Object.entries(doc.jobs[CHANGES_JOB]!.env).filter(([k]) => k === "CHECKS" || k.endsWith("_PATHS")));
  assert.deepEqual(lists.CHECKS, checks.join(" "));
  assert.deepEqual(Object.keys(lists), ["CHECKS", ...checks.map(pathsEnvName)]);
  return lists;
}

test("changed-paths.sh, with the lists the changes job is given: a check runs when the pull request changes a file of its list, and every check runs in the merge queue", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-changed-paths-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gitEnv = {
    PATH: process.env.PATH ?? "",
    HOME: dir,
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
  for (const f of ["README.md", "crl/old.go", "device-core/gone.rs", "web/page.ts", "docs/a.md"]) write(f, "1\n");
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
  // Each case: what the pull request does (a path is a file written), and the checks that run. The
  // expected checks are written out here, not worked out from the lists.
  const cases: [string, Op[], string[]][] = [
    ["documents only", ["docs/b.md", "README.md", "docs/adr/0001-x.md", "CONTRIBUTING.md", ".github/pull_request_template.md"], []],
    ["the workflows' README and the files of docs/ it lists, whose index worker/'s tests read", [".github/docs/README.md", ".github/docs/caches.md"], ["typescript"]],
    ["a document whose name has a space and characters outside ASCII", ["docs/文件 說明.md"], []],
    ["a vector whose name has a space and characters outside ASCII", ["spec/vectors/文 件.json"], ALL],
    ["go.mod", ["go.mod"], ALL],
    ["a go.mod that is not the root's", ["docs/go.mod"], []],
    ["the lockfile", ["pnpm-lock.yaml"], ALL],
    ["the workflow", [".github/workflows/checks.yml"], ALL],
    ["the script", [".github/workflows/changed-paths.sh"], ALL],
    ["the rules", ["worker/test/workflows.ts"], ALL],
    ["another workflow", [".github/workflows/checks-ios.yml"], ["typescript"]],
    ["the workflow that saves the caches the device-core and android jobs restore", [".github/workflows/cache.yml"], ["typescript", "device-core", "android"]],
    ["the Worker", ["worker/src/x.ts"], ["typescript"]],
    ["the page", ["web/src/x.ts"], ["typescript"]],
    ["the page's document whose headers worker/'s tests read", ["web/docs/page-headers.md"], ["typescript"]],
    ["the app for Android", ["android/app/x.kt"], ["typescript", "android"]],
    ["the app for iOS", ["ios/x.swift"], ["typescript"]],
    ["the Rust core", ["device-core/checks/src/x.rs"], ["typescript", "device-core", "android"]],
    ["a file of the Rust core deleted", [remove("device-core/gone.rs")], ["typescript", "device-core", "android"]],
    ["a Go file moved out to docs/: it counts under its old name", [move("crl/old.go", "docs/old.go")], ["go", "typescript"]],
    ["the copy", ["design/copy/app.md"], ["go", "typescript", "android"]],
    ["the index of the description of the API, which test/docs-index.test.ts reads", ["docs/api/card-proof.md"], ["typescript"]],
    ["the description of the API that says where the card is on its image", ["docs/api/card-proof/face-preview.md"], ["typescript", "android"]],
    ["a specification", ["spec/record-rules.md"], ["go", "typescript", "device-core"]],
    ["the circuits", ["web/circuits/x.json"], ["typescript", "device-core", "android"]],
    ["a directory whose name starts like one of a list", ["specs/x.md", "webx/y.ts", "cmd.md"], []],
    ["a document and the Worker", ["docs/b.md", "worker/src/x.ts"], ["typescript"]],
    ...ROOT_FILES.map((f): [string, Op[], string[]] => [`${f} at the root`, [f], ALL]),
    ["a package.json and a .cargo/config.toml that are not the root's", ["docs/package.json", "docs/.cargo/config.toml"], []],
    ["nothing", [], []],
  ];
  let head = fork;
  for (const [what, ops, runs] of cases) {
    git("checkout", "--quiet", "--force", "-B", "pr", fork);
    git("clean", "--quiet", "-fd");
    for (const op of ops) typeof op === "string" ? write(op, "changed\n") : op();
    head = ops.length === 0 ? fork : commit(what);
    const r = run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head });
    assert.equal(r.status, 0, `${what}: ${r.log}`);
    assert.deepEqual(r.outputs, Object.fromEntries(ALL.map((c) => [c, String(runs.includes(c))])), `${what}: ${r.log}`);
    // The rules' own reading of the lists says the same.
    const changed = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", `${base}...${head}`], { cwd: repo, env: gitEnv, encoding: "utf8" }).split("\0").filter(Boolean);
    assert.deepEqual(
      ALL.filter((c) => changed.some((f) => matchesPaths(CHECK_PATHS[c]!, f))),
      runs,
      what,
    );
  }

  // A file name is the pull request's to choose: one with a new line and `::` in it must not reach
  // the log as a line of its own, where the runner would take it for a workflow command.
  git("checkout", "--quiet", "--force", "-B", "pr", fork);
  git("clean", "--quiet", "-fd");
  write("spec/x\n::error::made up.md", "changed\n");
  write("docs/y\n::add-mask::z.md", "changed\n");
  const odd = run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: commit("file names with a new line") });
  assert.equal(odd.status, 0, odd.log);
  assert.deepEqual(odd.outputs, { go: "true", typescript: "true", "device-core": "true", android: "false" });
  assert.deepEqual(
    odd.log.split("\n").filter((l) => !/^(go|typescript|device-core|android): (runs|skipped) \(/.test(l) && l !== ""),
    [],
    odd.log,
  );
  assert.ok(!/[^\x20-\x7e\n]/.test(odd.log) && odd.log.includes("spec/x"), odd.log);
  git("checkout", "--quiet", "--force", "-B", "pr", fork);
  git("clean", "--quiet", "-fd");
  head = fork;

  // The merge queue: every check, and no commit is looked at.
  const queue = run({ EVENT_NAME: "merge_group", BASE_SHA: "", HEAD_SHA: "" });
  assert.equal(queue.status, 0, queue.log);
  assert.deepEqual(queue.outputs, every("true"));
  // Any other event too: only pull_request skips. `head` here changes nothing of any list.
  assert.deepEqual(run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head }).outputs, every("false"));
  assert.deepEqual(run({ EVENT_NAME: "push", BASE_SHA: base, HEAD_SHA: head }).outputs, every("true"));

  // The changes job of checks-ios.yml (#1084): the same script, with its one list. The steps of ios-builds that test
  // its checks run when the pull request changes a file of that list, and on every other event.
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
  // On main after a merge and when started by hand they always run; `head` here changes nothing of the list.
  assert.deepEqual(run({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head }, iosLists).outputs, { [IOS_REVERSE_TESTS]: "false" });
  for (const event of ["push", "workflow_dispatch"]) assert.deepEqual(run({ EVENT_NAME: event, BASE_SHA: "", HEAD_SHA: "" }, iosLists).outputs, { [IOS_REVERSE_TESTS]: "true" }, event);

  // What goes wrong stops the script, so that the changes job fails and the required checks with it.
  const pr = { EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head };
  const { ANDROID_PATHS: _android, ...withoutAndroid } = lists;
  const failures: [string, Record<string, string>, Record<string, string>?][] = [
    ["a base commit that is not there", { ...pr, BASE_SHA: "0123456789abcdef0123456789abcdef01234567" }],
    ["no base commit", { ...pr, BASE_SHA: "" }],
    ["no head commit", { ...pr, HEAD_SHA: "" }],
    ["no event name", { ...pr, EVENT_NAME: "" }],
    ["a pattern with one star", { ...pr, ANDROID_PATHS: "android/** web/*.ts" }],
    ["a pattern with ** in the middle", { ...pr, GO_PATHS: "cmd/**/x.go" }],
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
  assert.ok(hasGo, "go is not installed, and CI or IAMREAL_BB is set: this check must run here");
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
  assert.ok(goPackages.has("./verifier") && goPackages.has("./cmd/iamreal-crl") && goPackages.has("./prooflog"), `the check read the Go commands: ${[...goPackages].join(", ")}`);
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
    assert.ok(hasGo, "go is not installed, and CI or IAMREAL_BB is set: this check must run here");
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
 * Not seen: a path put together any other way, what a build script or a
 * macro of a dependency reads, and what the two fetch scripts download
 * (they check a SHA-256 kept in device-core/).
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
  for (const p of ["spec/vectors", "spec/record-rules.md", "crl/testdata", "web/circuits", "verifier/vk", "device-core/checks", "device-core/include"]) {
    assert.ok([...named].some((x) => x === p || x.startsWith(`${p}/`)), `the check found ${p}: ${[...named].join(", ")}`);
  }
  assert.deepEqual(
    [...named].filter((p) => !holds(list, p)),
    [],
  );
  assert.ok(list.includes("device-core/**"));
});

test("the android check runs when anything it uses changes: every file and directory its Gradle scripts and build-native.sh name is in its list, with all of android/ and device-core/", () => {
  // Found by reading android/'s Gradle scripts (`rootProject.file("<path>")`, from android/, and
  // `core.resolve("<path>")`, from device-core/) and shell scripts (`$here/<path>`, from the
  // script's directory, and `$core/<path>`, from device-core/). A path put together any other way,
  // and what the Android Gradle plugin reads by convention (all of it under android/), is not seen.
  const list = CHECK_PATHS.android!;
  const named = new Set<string>();
  const add = (path: string): void => {
    const found = inRepo(path);
    if (found !== undefined) named.add(found);
  };
  const android = join(REPO, "android");
  const core = join(REPO, "device-core");
  for (const f of trackedFiles("android")) {
    if (!/\.(kts|sh)$/.test(f)) continue;
    const file = join(REPO, f);
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/rootProject\.file\(\s*"([^"]+)"/g)) add(resolve(android, m[1]!));
    for (const m of text.matchAll(/\bcore\.resolve\(\s*"([^"]+)"/g)) add(resolve(core, m[1]!));
    for (const m of text.matchAll(/\$here\/([A-Za-z0-9_./-]+)/g)) add(resolve(dirname(file), m[1]!));
    for (const m of text.matchAll(/\$core\/([A-Za-z0-9_./-]+)/g)) add(resolve(core, m[1]!));
  }
  for (const p of ["device-core", "device-core/Cargo.lock", "device-core/fetch-barretenberg.sh", "web/circuits", "verifier/vk", "spec/vectors", "design/copy/app.md", "android/jni", "android/bundled.sha256"]) assert.ok(named.has(p), `the check found ${p}: ${[...named].join(", ")}`);
  assert.deepEqual(
    [...named].filter((p) => !holds(list, p)),
    [],
  );
  // The app links device-core/ and bundles the files its proofs need: the whole of each.
  for (const p of ["android/**", "device-core/**", "web/circuits/**", "verifier/vk/**"]) assert.ok(list.includes(p), p);
});

// The check from outside Cloudflare (watch-test.yml, #53): what would let it hold a secret, write, use a cache,
// run on something other than its schedule, or run code of a package it did not mean to, is turned away.
const W = "watch-test.yml";
const WATCH_JOBS_PROBLEM = /^watch-test\.yml: the jobs are not exactly the ones in test\/workflows\.ts/;
const WATCH_CHANGES: Readonly<Record<string, { changes: readonly Change[]; problem: RegExp }>> = {
  "watch-test 1 a secret given to the check": {
    changes: [replace(W, "        working-directory: worker\n", `        working-directory: worker\n        env:\n          CLOUDFLARE_API_TOKEN: ${SECRET}\n`)],
    problem: /^the lines with "secrets" in them are/,
  },
  "watch-test 2 also on a push, where a change of a pull request's author runs before anyone looks": {
    changes: [replace(W, "on:\n", "on:\n  push:\n    branches:\n      - main\n")],
    problem: /^watch-test\.yml: not triggered on its schedule and by hand only/,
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
  "watch-test 6 the packages' install scripts run": {
    changes: [replace(W, " --ignore-scripts --ignore-pnpmfile", "")],
    problem: WATCH_JOBS_PROBLEM,
  },
  "watch-test 7 a failing check that does not fail the job": {
    changes: [replace(W, "      - name: Check the test site from outside Cloudflare\n", "      - name: Check the test site from outside Cloudflare\n        continue-on-error: true\n")],
    problem: WATCH_JOBS_PROBLEM,
  },
  "watch-test 8 a run cancelled by the next": {
    changes: [replace(W, "  group: watch-test\n  cancel-in-progress: false\n", "  group: watch-test\n  cancel-in-progress: true\n")],
    problem: /^watch-test\.yml: concurrency is not group watch-test/,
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
const PD_JOBS_PROBLEM = /^pr-description\.yml: the jobs are not exactly the ones in test\/workflows\.ts/;
const PD_CHANGES: Readonly<Record<string, { changes: readonly Change[]; problem: RegExp }>> = {
  "pr-description 1 the description written into the command": {
    changes: [replace(PD, "run: printf '%s' \"$PR_BODY\"", "run: printf '%s' \"${{ github.event.pull_request.body }}\"")],
    problem: PD_JOBS_PROBLEM,
  },
  "pr-description 2 pull_request_target, which has secrets and a token that writes": {
    changes: [replace(PD, "on:\n  pull_request:\n", "on:\n  pull_request_target:\n")],
    problem: /^pr-description\.yml: not triggered by pull_request types/,
  },
  "pr-description 3 also on a push": {
    changes: [replace(PD, "on:\n", "on:\n  push:\n    branches:\n      - main\n")],
    problem: /^pr-description\.yml: not triggered by pull_request types/,
  },
  "pr-description 4 a token that can write": {
    changes: [replace(PD, "permissions:\n  contents: read\n", "permissions:\n  contents: write\n")],
    problem: /^pr-description\.yml: permissions is not exactly contents: read/,
  },
  "pr-description 5 a secret given to the check": {
    changes: [replace(PD, "          MESSAGE:", `          TOKEN: ${SECRET}\n          MESSAGE:`)],
    problem: /^the lines with "secrets" in them are/,
  },
  "pr-description 6 a failing check that does not fail the job": {
    changes: [replace(PD, "      - name: The description names a ticket\n", "      - name: The description names a ticket\n        continue-on-error: true\n")],
    problem: PD_JOBS_PROBLEM,
  },
  "pr-description 7 the pattern loosened to any word": {
    changes: [replace(PD, "(closes|fixes|resolves|refs)", "(closes|fixes|resolves|refs|see)")],
    problem: PD_JOBS_PROBLEM,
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
  const run = (body: string): number | null => spawnSync("bash", ["-c", PR_DESCRIPTION_RUN], { env: { PATH: process.env.PATH ?? "/usr/bin:/bin", PR_BODY: body, MESSAGE: "m" } }).status;
  for (const body of ["Closes #826", "x\n\nrefs #12\n", "FIXES: #3", "Resolves #9", "Fixes  #4"]) assert.equal(run(body), 0, body);
  for (const body of ["", "no ticket", "Closes 826", "Disrefs #1", "see #826", "Closes #"]) assert.equal(run(body), 1, body);
});
