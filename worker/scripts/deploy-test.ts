// `pnpm run deploy:test`: uploads the test environment (the Worker
// `iamreal-test`) from this computer, with the token in the repository's
// `.env.local` that can deploy that Worker and no other (ADR-0029). It does
// not use `wrangler login`.
//
// The same three steps as the workflow (deploy.ts):
//
// 1. `buildSite`: the card proof page, the test site's build of web/, into
//    site/proof/, checked after building the browser's pinned WASM.
//    The directory is removed when this ends.
// 2. `buildDeploy`: the deploy build into a temporary directory, checked.
//    All of this runs before the deploy token is read. wrangler runs twice:
//    - as a command, to bundle: a child process with deployment variables
//      filtered out (deploy.ts, `wranglerEnv`);
//    - as a library in this process, to read wrangler.jsonc for one of the
//      checks (deploy-build-checks.ts, `configuredCpuMs`). This process has
//      the shell's environment as it is; that code reads the file and
//      sends nothing.
// 3. Rebuild the proving and verifying keys and build the Container image
//    before reading .env.local. Build children have deployment variables
//    filtered out but run as the same user who can read that file. The key
//    uploader also reads wrangler.jsonc to reject a DATA bucket collision.
//    Publish the keys, check the unauthenticated downloads, then push the
//    image and upload the Worker. Check the public downloads again afterward.
//
// `pnpm run deploy:test --dry-run` checks the Worker upload locally.
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WORKER_DIR, WRANGLER, buildDeploy, buildSite, deployTokenOf, envFileValue, pushedContainerReference, uploadArgs, wranglerEnv } from "./deploy.ts";
import { buildContainerImage } from "./build-container.ts";
import { checkVerifierModules } from "./deploy-build-checks.ts";
import { buildVerifierModules } from "./verifier-modules.ts";
import { PROOF_DIR } from "./proof-page.ts";
import { packProvingKeys, uploadProvingKeys } from "./proving-keys.ts";

const ENV_FILE = join(WORKER_DIR, "..", ".env.local");
const PROVING_KEYS_SCRIPT = fileURLToPath(new URL("./proving-keys.ts", import.meta.url));

function checkPublicProvingKeys(packed: string): void {
  const check = spawnSync(process.execPath, ["--experimental-strip-types", PROVING_KEYS_SCRIPT, "check", "test", packed],
    { cwd: WORKER_DIR, stdio: "inherit", env: wranglerEnv(process.env) });
  if (check.status !== 0) throw new Error("The public proving key check failed", { cause: check.error });
}

// The environment is always the test one: the only argument passed on is --dry-run.
const extra = process.argv.slice(2);
if (extra.some((a) => a !== "--dry-run")) throw new Error(`deploy-test takes no argument but --dry-run: ${extra.join(" ")}`);

// Said before the build, which takes a while; the file is read after it.
if (!extra.includes("--dry-run") && !existsSync(ENV_FILE)) throw new Error(`${ENV_FILE} is missing: it holds CLOUDFLARE_API_TOKEN_TEST and CLOUDFLARE_ACCOUNT_ID`);

const dir = mkdtempSync(join(tmpdir(), "iamreal-deploy-"));
const draft = extra.includes("--dry-run");
const build = join(dir, "worker-build");
const entry = join(build, "index.js");
const packed = join(dir, "proving-keys");
const config = join(WORKER_DIR, `wrangler-upload-${randomUUID()}.jsonc`);
let status = 1;
try {
  const keys = join(dir, "card-proof");
  const rebuilt = spawnSync(join(WORKER_DIR, "../verifier/spartan-verify/rebuild-keys.sh"), [keys],
    { cwd: WORKER_DIR, stdio: "inherit", env: wranglerEnv(process.env) });
  if (rebuilt.status !== 0) throw new Error("Failed to rebuild the card proof keys", { cause: rebuilt.error });
  buildVerifierModules(join(keys, "vk"));
  buildSite();
  buildDeploy(build);
  await checkVerifierModules(build);
  let r;
  if (draft) {
    r = spawnSync(WRANGLER, [...uploadArgs(entry), "--dry-run", "--containers-rollout=none"],
      { cwd: WORKER_DIR, stdio: "inherit", env: wranglerEnv(process.env) });
  } else {
    await packProvingKeys(keys, packed);
    const image = `iamreal-proof-verifier:local-${randomUUID()}`;
    await buildContainerImage(join(keys, "vk"), image);
    const envFile = readFileSync(ENV_FILE, "utf8");
    const token = deployTokenOf(envFile);
    if (!/^[a-f0-9]{32}$/.test(token.accountId)) throw new Error("Invalid Cloudflare account ID");
    await uploadProvingKeys(packed, "test", {
      accountId: token.accountId,
      accessKeyId: envFileValue(envFile, "R2_PROVING_KEYS_ACCESS_KEY_ID", ".env.local"),
      secretAccessKey: envFileValue(envFile, "R2_PROVING_KEYS_SECRET_ACCESS_KEY", ".env.local"),
    });
    checkPublicProvingKeys(packed);
    const env = wranglerEnv(process.env, token);
    const push = spawnSync(WRANGLER, ["containers", "push", image, "--env-file=/dev/null"],
      { cwd: WORKER_DIR, stdio: "inherit", env });
    if (push.status !== 0) throw new Error("Failed to upload the proof verifier image");
    const repository = `registry.cloudflare.com/${token.accountId}/iamreal-proof-verifier`;
    const inspect = spawnSync("docker", ["image", "inspect", "--format", '{{join .RepoDigests "\\n"}}',
      `registry.cloudflare.com/${token.accountId}/${image}`],
      { cwd: WORKER_DIR, encoding: "utf8", env: wranglerEnv(process.env) });
    if (inspect.status !== 0) throw new Error("Failed to inspect the pushed proof verifier image");
    const reference = pushedContainerReference(repository, inspect.stdout);
    const original = readFileSync(join(WORKER_DIR, "wrangler.jsonc"), "utf8");
    const configured = original.replace('"./container.Dockerfile"', JSON.stringify(reference));
    if (configured === original) throw new Error("Proof Container Dockerfile missing from wrangler.jsonc");
    writeFileSync(config, configured, { flag: "wx" });
    r = spawnSync(WRANGLER, uploadArgs(entry, config), { cwd: WORKER_DIR, stdio: "inherit", env });
  }
  status = r.status ?? 1;
  if (!draft && status === 0) checkPublicProvingKeys(packed);
} finally {
  rmSync(config, { force: true });
  rmSync(dir, { recursive: true, force: true });
  rmSync(PROOF_DIR, { recursive: true, force: true });
}
process.exit(status);
