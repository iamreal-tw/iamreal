// Deploying the studio, in the two steps the workflow
// takes (deploy-studio-test.yml and deploy-production.yml; ADR-0029: only from
// GitHub Actions, there is no command that uploads from a computer):
//
// 1. `buildDeploy(outDir, environment)`: the deploy build of the Worker, bundled into a
//    directory by a wrangler dry run, with no token, then checked
//    (deploy-build-checks.ts). `bundleStudio` under it is the only place a
//    build of the Worker is made, the test build included (test/build.ts).
// 2. `uploadArgs(entry, environment)`: wrangler uploads that directory as it is
//    (`--no-bundle`), with the token.
//
// The flags and the environment wrangler runs in are the back end's own
// (worker/scripts/deploy.ts, `wranglerSafeFlags`, `wranglerEnv`), where each
// is explained. worker/test/workflows.test.ts checks that the workflow's
// lines are these arguments.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { wranglerEnv, wranglerSafeFlags } from "../../worker/scripts/deploy.ts";
import { type Environment, checkDeployBuild, configuredStudio } from "./deploy-build-checks.ts";

export const STUDIO_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

const wranglerArgs = (environment: Environment, config: string): string[] =>
  ["--config", config, "--env", environment, ...wranglerSafeFlags()];

/** The upload uses the checked bundle and the same tagged configuration as the dry run. */
export const uploadArgs = (entry: string, environment: Environment): string[] =>
  ["deploy", entry, "--no-bundle", ...wranglerArgs(environment, "wrangler.jsonc")];

/** wrangler under node_modules. */
export const WRANGLER = join(STUDIO_DIR, "node_modules", ".bin", "wrangler");

/**
 * Makes a build of the Worker in `outDir` with `wrangler deploy --dry-run`.
 * `entry` and `extraArgs` are the test build's (test/build.ts); the deploy
 * build has neither. Runs wrangler with no token. Returns what wrangler
 * printed (the bindings, among other things).
 */
export function bundleStudio(outDir: string, environment: Environment, config: string, test?: { entry: string; extraArgs: readonly string[] }): string {
  const args = ["deploy", ...wranglerArgs(environment, config), "--dry-run", "--outdir", outDir];
  if (test) {
    args.splice(1, 0, test.entry);
    args.push(...test.extraArgs);
  }
  const r = spawnSync(WRANGLER, args, { cwd: STUDIO_DIR, encoding: "utf8", env: wranglerEnv(process.env) });
  if (r.status !== 0) throw new Error(`wrangler ${args.join(" ")}:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

/** The deploy build of the Worker in `outDir`, checked; throws if a check fails. Returns what wrangler printed. */
export function buildDeploy(outDir: string, environment: Environment, config = join(STUDIO_DIR, "wrangler.jsonc")): string {
  const output = bundleStudio(outDir, environment, config);
  checkDeployBuild(outDir, output, environment, configuredStudio(config));
  return output;
}
