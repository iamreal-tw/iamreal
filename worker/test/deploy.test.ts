// The parts of deploying that can be checked without deploying
// (scripts/deploy.ts): how `pnpm run deploy:test` reads the token out of
// `.env.local`, which environment it runs wrangler in, and the arguments of
// the build and of the upload, which the workflow uses too. The text here is
// made up; the real `.env.local` is never read by a test.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { REMOTE_DIFF_ENDS, REMOTE_DIFF_STARTS, WORKER_DIR, buildArgs, deployTokenOf, pushedContainerReference, hidingRemoteValues, uploadArgs, wranglerEnv } from "../scripts/deploy.ts";
import { checkedSpartan2 } from "../scripts/verifier-modules.ts";
import { STUDIO_NOT_DEPLOYED, STUDIO_UPLOAD, UPLOAD } from "./workflows.ts";

const TOKEN = "made-up-token_0123456789";
const ACCOUNT = "0123456789abcdef0123456789abcdef";
const REPOSITORY = `registry.cloudflare.com/${ACCOUNT}/iamreal-proof-verifier`;
const MANIFEST = `${REPOSITORY}@sha256:${"a".repeat(64)}`;

test("Studio without a token still succeeds but reports no upload to the receipt step", (t) => {
  const dir = mkdtempSync(join(WORKER_DIR, "studio-no-upload-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "output");
  const run = spawnSync("bash", ["-c", STUDIO_UPLOAD], { encoding: "utf8", cwd: dir, env: { GITHUB_OUTPUT: out } });
  assert.equal(run.status, 0);
  assert.equal(run.stdout.trim(), STUDIO_NOT_DEPLOYED);
  assert.equal(readFileSync(out, "utf8"), "not_configured=true\n");
});

test("the verifier in the Worker is built only from the pinned Spartan2 with the patch, also when its directory was left from before", (t) => {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "spartan2-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // As verifier/spartan-verify-stream/patched-spartan2.sh does, without the download.
  writeFileSync(join(dir, "patched-spartan2.sh"), `#!/bin/sh
cd "$(dirname "$0")"
echo "\${1-make}" >> calls
if [ "\${1-}" = --check ]; then test "$(cat spartan2-patched/lib.rs)" = pinned; else mkdir spartan2-patched && echo pinned > spartan2-patched/lib.rs; fi
`, { mode: 0o755 });
  const calls = () => readFileSync(join(dir, "calls"), "utf8").split("\n").filter(Boolean);
  checkedSpartan2(dir);
  assert.deepEqual(calls(), ["make", "--check"]);
  checkedSpartan2(dir);
  assert.deepEqual(calls(), ["make", "--check", "--check"]);
  writeFileSync(join(dir, "spartan2-patched", "lib.rs"), "changed\n");
  assert.throws(() => checkedSpartan2(dir), /patched-spartan2\.sh failed/);
  assert.equal(readFileSync(join(dir, "spartan2-patched", "lib.rs"), "utf8"), "changed\n", "it is not replaced: whoever changed it is told");
  // It is the first thing the build does.
  const source = readFileSync(join(WORKER_DIR, "scripts", "verifier-modules.ts"), "utf8");
  assert.match(source, /export function buildVerifierModules\([^)]*\): void \{\n  checkedSpartan2\(\);\n/);
});

test("selects a single manifest digest for the repository that received the push", () => {
  const other = `docker.io/example/image@sha256:${"b".repeat(64)}`;
  assert.equal(pushedContainerReference(REPOSITORY, `${other}\r\n${MANIFEST}\r\n`), MANIFEST);
  for (const digests of [other, `${MANIFEST}\n${MANIFEST}`, `${REPOSITORY}@sha256:1234`, `${REPOSITORY}:latest`]) {
    assert.throws(() => pushedContainerReference(REPOSITORY, digests), /manifest digest/);
  }
});

test("the CI upload uses the exact pushed digest and stops if Docker cannot give one", () => {
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "image-digest-"));
  try {
    mkdirSync(join(dir, "node_modules", ".bin"), { recursive: true });
    writeFileSync(join(dir, "node_modules", ".bin", "wrangler"), `#!/bin/sh
set -eu
case "$1" in
  containers) [ "$2" = push ]; [ "$3" = "iamreal-proof-verifier:$DEPLOY_SHA" ]; touch pushed ;;
  deploy) [ -f pushed ]; touch deployed ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
    writeFileSync(join(dir, "docker"), `#!/bin/sh
set -eu
[ -f pushed ]
[ "$1 $2 $3" = "image inspect --format" ]
[ "$5" = "registry.cloudflare.com/$CLOUDFLARE_ACCOUNT_ID/iamreal-proof-verifier:$DEPLOY_SHA" ]
printf '%s\n' "$REPO_DIGESTS"
`, { mode: 0o755 });
    writeFileSync(join(dir, "wrangler.jsonc"), '{"image":"./container.Dockerfile"}\n');
    for (const [repoDigests, valid] of [[MANIFEST, true], ["", false], [`${MANIFEST}\n${MANIFEST}`, false]] as const) {
      rmSync(join(dir, "deployed"), { force: true });
      rmSync(join(dir, "pushed"), { force: true });
      const run = spawnSync("bash", ["-c", UPLOAD], { cwd: dir, encoding: "utf8", env: {
        PATH: `${dir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
        CLOUDFLARE_ACCOUNT_ID: ACCOUNT, GITHUB_SHA: "c".repeat(40), DEPLOY_SHA: "a".repeat(40), RUNNER_TEMP: dir, REPO_DIGESTS: repoDigests,
      } });
      assert.equal(run.status === 0, valid, JSON.stringify({ repoDigests, status: run.status, out: run.stdout, error: run.stderr }));
      assert.equal(existsSync(join(dir, "deployed")), valid);
      if (valid) assert.deepEqual(JSON.parse(readFileSync(join(dir, "wrangler-upload.jsonc"), "utf8")), { image: MANIFEST });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the token and the account are read from their two lines, whatever else the file holds", () => {
  const expected = { token: TOKEN, accountId: ACCOUNT };
  const texts = [
    `CLOUDFLARE_API_TOKEN_TEST=${TOKEN}\nCLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\n`,
    `# a note\nOTHER=1\nCLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\n\nCLOUDFLARE_API_TOKEN_TEST=${TOKEN}`,
    `export CLOUDFLARE_API_TOKEN_TEST="${TOKEN}"\r\nexport CLOUDFLARE_ACCOUNT_ID='${ACCOUNT}'\r\n`,
    `  CLOUDFLARE_API_TOKEN_TEST = ${TOKEN}  \n\tCLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\t\n`,
    // The last line of a name counts; a name that only starts or ends the same is another variable.
    `CLOUDFLARE_API_TOKEN_TEST=an-earlier-one\nCLOUDFLARE_API_TOKEN_TEST=${TOKEN}\nCLOUDFLARE_API_TOKEN=another\nCLOUDFLARE_API_TOKEN_TEST_OLD=another\nXCLOUDFLARE_ACCOUNT_ID=another\nCLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\n`,
    // A commented-out line is not a line of that name.
    `#CLOUDFLARE_API_TOKEN_TEST=another\nCLOUDFLARE_API_TOKEN_TEST=${TOKEN}\nCLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\n# CLOUDFLARE_ACCOUNT_ID=another\n`,
  ];
  for (const text of texts) assert.deepEqual(deployTokenOf(text), expected, JSON.stringify(text));
});

test("a missing or empty line is an error that names the variable and shows no value", () => {
  const cases: [string, RegExp][] = [
    ["", /CLOUDFLARE_API_TOKEN_TEST/],
    [`CLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\n`, /CLOUDFLARE_API_TOKEN_TEST/],
    [`CLOUDFLARE_API_TOKEN_TEST=\nCLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\n`, /CLOUDFLARE_API_TOKEN_TEST/],
    [`CLOUDFLARE_API_TOKEN_TEST=""\nCLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\n`, /CLOUDFLARE_API_TOKEN_TEST/],
    [`CLOUDFLARE_API_TOKEN_TEST=${TOKEN}\n`, /CLOUDFLARE_ACCOUNT_ID/],
    [`CLOUDFLARE_API_TOKEN=${TOKEN}\nCLOUDFLARE_ACCOUNT_ID=${ACCOUNT}\n`, /CLOUDFLARE_API_TOKEN_TEST/],
  ];
  for (const [text, names] of cases) {
    assert.throws(
      () => deployTokenOf(text),
      (e: Error) => names.test(e.message) && !e.message.includes(TOKEN) && !e.message.includes(ACCOUNT),
      JSON.stringify(text),
    );
  }
});

test("wrangler gets nothing of the shell that says where to send requests or as whom, only this token", () => {
  const shell = {
    PATH: "/usr/bin",
    HOME: "/home/someone",
    CLOUDFLARE_API_BASE_URL: "https://elsewhere.example/client/v4",
    CLOUDFLARE_API_TOKEN: "the-shell's-token",
    CLOUDFLARE_API_KEY: "a-global-key",
    CLOUDFLARE_EMAIL: "someone@example.com",
    CLOUDFLARE_ACCOUNT_ID: "the-shell's-account",
    CLOUDFLARE_API_TOKEN_TEST: "the-shell's-test-token",
    CF_API_TOKEN: "an-old-name",
    cloudflare_api_base_url: "https://elsewhere.example/",
    WRANGLER_API_ENVIRONMENT: "staging",
    WRANGLER_SEND_METRICS: "true",
    WRANGLER_LOG_PATH: "/somewhere",
    R2_PROVING_KEYS_ACCESS_KEY_ID: "an-r2-access-key",
    r2_proving_keys_secret_access_key: "an-r2-secret",
    UNSET: undefined,
  };
  assert.deepEqual(wranglerEnv(shell, { token: TOKEN, accountId: ACCOUNT }), {
    PATH: "/usr/bin",
    HOME: "/home/someone",
    WRANGLER_SEND_METRICS: "false",
    WRANGLER_HIDE_BANNER: "true",
    CLOUDFLARE_API_TOKEN: TOKEN,
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
  });
});

test("the builds the tests make run wrangler in the same environment, without a token", () => {
  assert.deepEqual(wranglerEnv({ PATH: "/usr/bin", CLOUDFLARE_API_TOKEN: "the-shell's-token", CLOUDFLARE_ACCOUNT_ID: "x" }), {
    PATH: "/usr/bin",
    WRANGLER_SEND_METRICS: "false",
    WRANGLER_HIDE_BANNER: "true",
  });
});

test("deploying is two commands: a build of the test environment, then an upload of that build as it is", () => {
  // Why these arguments: scripts/deploy.ts, at wranglerSafeFlags. The test build (test/build.ts) adds an
  // entry point, `--alias` and `--define` to the first; nothing here may.
  assert.deepEqual(buildArgs("/tmp/out"), [
    "deploy",
    "--config",
    "wrangler.jsonc",
    "--env",
    "test",
    "--experimental-provision=false",
    "--env-file=/dev/null",
    "--dry-run",
    "--containers-rollout=none",
    "--outdir",
    "/tmp/out",
  ]);
  assert.deepEqual(uploadArgs("/tmp/out/index.js"), [
    "deploy",
    "/tmp/out/index.js",
    "--no-bundle",
    "--config",
    "wrangler.jsonc",
    "--env",
    "test",
    "--experimental-provision=false",
    "--env-file=/dev/null",
  ]);
});

test("wrangler reads none of the .env files it would read by default", () => {
  // wrangler 4.171.0 loads `.env`, `.env.local`, `.env.<env>` and `.env.<env>.local` from its working
  // directory into its environment unless `--env-file` names others; one of them could set
  // CLOUDFLARE_API_BASE_URL and send the token elsewhere. Each file here sets
  // WRANGLER_OUTPUT_FILE_PATH, which wrangler writes to right after loading them, so the file
  // appears if and only if wrangler read that .env file. A dry run sends no request.
  mkdirSync(join(WORKER_DIR, "test-output"), { recursive: true });
  const dir = mkdtempSync(join(WORKER_DIR, "test-output", "dotenv-"));
  try {
    copyFileSync(join(WORKER_DIR, "wrangler.jsonc"), join(dir, "wrangler.jsonc"));
    copyFileSync(join(WORKER_DIR, "container.Dockerfile"), join(dir, "container.Dockerfile"));
    symlinkSync(join(WORKER_DIR, "node_modules"), join(dir, "node_modules"));
    mkdirSync(join(dir, "out"));
    // The directory wrangler.jsonc names for Static Assets has to be there for wrangler to start.
    mkdirSync(join(dir, "site"));
    writeFileSync(join(dir, "out", "index.js"), "export class ProofLog {}\nexport default { fetch() { return new Response(null, { status: 404 }); } };\n");
    const read: string[] = [];
    const files = [".env", ".env.local", ".env.test", ".env.test.local"];
    for (const [i, file] of files.entries()) {
      const marker = join(dir, `marker-${i}`);
      writeFileSync(join(dir, file), `WRANGLER_OUTPUT_FILE_PATH=${marker}\n`);
      for (const [what, args] of [
        ["without the flag", uploadArgs("out/index.js").filter((a) => a !== "--env-file=/dev/null")],
        ["upload", uploadArgs("out/index.js")],
      ] as const) {
        rmSync(marker, { force: true });
        const r = spawnSync(join(dir, "node_modules", ".bin", "wrangler"), [...args, "--dry-run", "--containers-rollout=none"], { cwd: dir, encoding: "utf8", env: wranglerEnv(process.env) });
        assert.equal(r.status, 0, `${what}, ${file}:\n${r.stdout}\n${r.stderr}`);
        if (existsSync(marker)) read.push(`${what} ${file}`);
      }
      rmSync(join(dir, file));
    }
    // Without the flag every file is read: the check can see it.
    assert.deepEqual(read, files.map((f) => `without the flag ${f}`));
    assert.ok(buildArgs("out").includes("--env-file=/dev/null"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("both ways of deploying build and check the card proof page before the Worker's build, and before a token is read or anything uploaded", () => {
  // `buildSite` is not part of `buildDeploy` (a test of the Worker's build has no use for the page), so each way in
  // calls it itself. Without the call, an upload from this computer would send whatever site/proof/ held, or no
  // page. Read from the source: the statements, with the comments taken off.
  const statements = (script: string): string => readFileSync(join(WORKER_DIR, "scripts", script), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const order = (text: string, calls: readonly string[]): number[] => calls.map((c) => text.indexOf(c));
  const increasing = (at: readonly number[]): boolean => at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1]!));

  const local = statements("deploy-test.ts");
  assert.ok(increasing(order(local, ["rebuild-keys.sh", "buildVerifierModules(", "buildSite();", "buildDeploy(build);", "await checkVerifierModules(build);", "await packProvingKeys(", "await buildContainerImage(", "deployTokenOf(", "await uploadProvingKeys(", "checkPublicProvingKeys(packed);", '["containers", "push"', "uploadArgs(entry, config)", "if (!draft && status === 0) checkPublicProvingKeys(packed);"])), "deploy-test.ts: build, publish keys, check public downloads, upload Worker, check again");
  assert.equal(local.split("buildSite();").length, 2, "deploy-test.ts builds the page once");
  // What it built is not left for a later upload to find.
  assert.match(local, /finally \{[\s\S]*?rmSync\(PROOF_DIR, \{ recursive: true, force: true \}\);/);

  const workflow = statements("build-deploy.ts");
  assert.ok(increasing(order(workflow, ["buildSite(kind);", "buildDeploy(outDir, kind)"])), "build-deploy.ts: the page, then the Worker's build");
  assert.ok(!/deployTokenOf|uploadArgs|WRANGLER\b/.test(workflow), "build-deploy.ts reads no token and uploads nothing");
});

// What wrangler 4.160.1 printed in a run of deploy-test.yml (2026-12-03) after a
// variable had been added in the dashboard, colours included; the value is made up.
const MADE_UP_VALUE = "0f".repeat(32);
const ESC = "\u001b";
const WARNING = `${ESC}[33m▲ ${ESC}[43;33m[${ESC}[43;30mWARNING${ESC}[43;33m]${ESC}[0m ${ESC}[1mThe local configuration being used (generated from your local configuration file) ${REMOTE_DIFF_STARTS} of your Worker set via the Cloudflare Dashboard:${ESC}[0m`;
const BEFORE = ["Total Upload: 17857.30 KiB / gzip: 4040.12 KiB", "│ env.TEST_PROOF_LOG_CLEARED_ON (\"2026-11-30\")   │ Environment Variable │"];
const AFTER = ["🌀 Building list of assets...", 'Deployed iamreal-test triggers (1.23 sec)', "Current Version ID: 00000000-0000-4000-8000-000000000000"];
const ENDS = `  ${REMOTE_DIFF_ENDS} with your local one.`;

/** Runs the workflow's line around a command that prints `lines` on stderr and leaves with `status`, the way a step runs it (`bash -e`). */
function throughTheFilter(lines: readonly string[], status = 0): { status: number | null; printed: string[] } {
  const dir = mkdtempSync(join(WORKER_DIR, ".tmp-hide-"));
  try {
    const file = join(dir, "printed");
    writeFileSync(file, lines.map((line) => `${line}\n`).join(""));
    const r = spawnSync("bash", ["-e", "-c", hidingRemoteValues(`sh -c 'cat "$PRINTED" >&2; exit ${status}'`)], { encoding: "utf8", env: { PATH: process.env.PATH ?? "", PRINTED: file } });
    assert.equal(r.stderr, "");
    return { status: r.status, printed: r.stdout.split("\n").slice(0, -1) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the upload's output keeps the names of the Worker's settings at Cloudflare and shows none of their values", () => {
  const { status, printed } = throughTheFilter([
    ...BEFORE,
    WARNING,
    "",
    "   {",
    `  ${ESC}[32m+  assets: {${ESC}[39m`,
    "  +  }",
    "     vars: {",
    `  ${ESC}[31m-    FACE_PERMIT_KEY: "${MADE_UP_VALUE}"${ESC}[39m`,
    `  -    A_LIST: [`,
    `  -      "${MADE_UP_VALUE}"`,
    "  -    ]",
    `  -    AN_OBJECT: {`,
    `  -      inner: "${MADE_UP_VALUE}: with a colon"`,
    "  -    }",
    `  ~    A_NUMBER: 12345678`,
    `  -    A_SENTENCE: "${REMOTE_DIFF_ENDS}"`,
    `  -    THE_FIRST_ONE: "${MADE_UP_VALUE} ${REMOTE_DIFF_STARTS}"`,
    `  -    AFTER_IT: "${MADE_UP_VALUE}"`,
    `       "a name wrangler would not print": "${MADE_UP_VALUE}"`,
    "     }",
    "   }",
    "  ",
    ENDS,
    "",
    ...AFTER,
  ]);
  assert.equal(status, 0);
  assert.deepEqual(printed, [
    ...BEFORE,
    WARNING,
    "",
    "   {",
    "  +  assets: {",
    "  +  }",
    "     vars: {",
    "  -    FACE_PERMIT_KEY: (value not shown)",
    "  -    A_LIST: [",
    "  (line not shown)",
    "  -    ]",
    "  -    AN_OBJECT: {",
    "  -      inner: (value not shown)",
    "  -    }",
    "  ~    A_NUMBER: (value not shown)",
    "  -    A_SENTENCE: (value not shown)",
    "  -    THE_FIRST_ONE: (value not shown)",
    "  -    AFTER_IT: (value not shown)",
    "  (line not shown)",
    "     }",
    "   }",
    "  ",
    ENDS,
    "",
    ...AFTER,
  ]);
});

test("output with no such list goes through as it is, and a failed upload fails the line with wrangler's status", () => {
  const lines = [...BEFORE, `${ESC}[31m✘ [ERROR]${ESC}[0m A request to the Cloudflare API failed.`, "  Authentication error [code: 10000]", ...AFTER];
  assert.deepEqual(throughTheFilter(lines), { status: 0, printed: lines });
  assert.deepEqual(throughTheFilter(lines, 1), { status: 1, printed: lines });
  assert.equal(throughTheFilter([WARNING, `  -    FACE_PERMIT_KEY: "${MADE_UP_VALUE}"`, ENDS], 3).status, 3);
});

test("when the sentence after the list never comes, nothing after the first one is shown as it is", () => {
  const { printed } = throughTheFilter([WARNING, `  -    FACE_PERMIT_KEY: "${MADE_UP_VALUE}"`, `Something else about ${MADE_UP_VALUE}`, `KEY=${MADE_UP_VALUE}`]);
  assert.deepEqual(printed, [WARNING, "  -    FACE_PERMIT_KEY: (value not shown)", "  (line not shown)", "  (line not shown)"]);
});

test("the wrangler of the lockfile prints the two sentences the filter looks for", () => {
  const cli = readFileSync(join(WORKER_DIR, "node_modules", "wrangler", "wrangler-dist", "cli.js"), "utf8");
  const warning = cli.indexOf(`${REMOTE_DIFF_STARTS} of your Worker set via the Cloudflare Dashboard:\\n\${configDiff.diff}\\n\\n${REMOTE_DIFF_ENDS} with your local one.`);
  assert.notEqual(warning, -1, "wrangler words the warning differently: scripts/deploy.ts, HIDE_REMOTE_VALUES");
  // The differences are printed nowhere else.
  assert.equal(cli.split("configDiff.diff}").length - 1, 1);
});
