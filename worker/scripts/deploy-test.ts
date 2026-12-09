// `pnpm run deploy:test`: uploads the test environment (the Worker
// `iamreal-test`) from this computer, with the token in the repository's
// `.env.local` that can deploy that Worker and no other (ADR-0029). It does
// not use `wrangler login`.
//
// The same three steps as the workflow (deploy.ts):
//
// 1. `buildSite`: the card proof page, the test site's build of web/, into
//    site/proof/, checked; before it, the common reference string checked
//    against its SHA-256, and downloaded if web/crs/ has none. The
//    directory is removed again when this ends, uploaded or not: it is not
//    in the repository.
// 2. `buildDeploy`: the deploy build into a temporary directory, checked.
//    Before it, the mirror's Poseidon2 module is checked against its
//    SHA-256 (engine-files.ts); a mismatch stops the deploy
//    there. All of this is done before `.env.local` is read, so the token
//    is not in this process yet. wrangler runs twice in it:
//    - as a command, to bundle: a child process whose environment has no
//      token and none of the shell's `CLOUDFLARE_*`, `CF_*`, `WRANGLER_*`
//      (deploy.ts, `wranglerEnv`);
//    - as a library in this process, to read wrangler.jsonc for one of the
//      checks (deploy-build-checks.ts, `configuredCpuMs`). This process has
//      the shell's environment as it is; that code reads the file and
//      sends nothing.
// 3. Build the Container image before reading its token. Push the prebuilt
//    image and upload the Worker directory as it is (`uploadArgs`):
//    the two lines CLOUDFLARE_API_TOKEN_TEST and CLOUDFLARE_ACCOUNT_ID of
//    `.env.local`, read only now, and given to the wrangler command as
//    CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in its environment.
//    They are never put into this process's own environment; wrangler's
//    library stays loaded in it but is not called again.
//
// `pnpm run deploy:test --dry-run` checks the Worker upload locally.
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WORKER_DIR, WRANGLER, buildDeploy, buildSite, deployTokenOf, pushedContainerReference, uploadArgs, wranglerEnv } from "./deploy.ts";
import { buildContainerImage } from "./build-container.ts";
import { PROOF_DIR } from "./proof-page.ts";

const ENV_FILE = join(WORKER_DIR, "..", ".env.local");

// The environment is always the test one: the only argument passed on is --dry-run.
const extra = process.argv.slice(2);
if (extra.some((a) => a !== "--dry-run")) throw new Error(`deploy-test takes no argument but --dry-run: ${extra.join(" ")}`);

// Said before the build, which takes a while; the file is read after it.
if (!extra.includes("--dry-run") && !existsSync(ENV_FILE)) throw new Error(`${ENV_FILE} is missing: it holds CLOUDFLARE_API_TOKEN_TEST and CLOUDFLARE_ACCOUNT_ID`);

const dir = mkdtempSync(join(tmpdir(), "iamreal-deploy-"));
const draft = extra.includes("--dry-run");
const config = join(WORKER_DIR, `wrangler-upload-${randomUUID()}.jsonc`);
let status = 1;
try {
  buildSite();
  buildDeploy(dir);
  let r;
  if (draft) {
    r = spawnSync(WRANGLER, [...uploadArgs(join(dir, "index.js")), "--dry-run", "--containers-rollout=none"],
      { cwd: WORKER_DIR, stdio: "inherit", env: wranglerEnv(process.env) });
  } else {
    const keys = process.env.IAMREAL_SPARTAN_KEY_DIR;
    if (!keys) throw new Error("Set IAMREAL_SPARTAN_KEY_DIR to the vk/ directory from verifier/spartan-verify/rebuild-keys.sh");
    const image = `iamreal-proof-verifier:local-${randomUUID()}`;
    await buildContainerImage(keys, image);
    const token = deployTokenOf(readFileSync(ENV_FILE, "utf8"));
    if (!/^[a-f0-9]{32}$/.test(token.accountId)) throw new Error("Invalid Cloudflare account ID");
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
    r = spawnSync(WRANGLER, uploadArgs(join(dir, "index.js"), config), { cwd: WORKER_DIR, stdio: "inherit", env });
  }
  status = r.status ?? 1;
} finally {
  rmSync(config, { force: true });
  rmSync(dir, { recursive: true, force: true });
  rmSync(PROOF_DIR, { recursive: true, force: true });
}
process.exit(status);
