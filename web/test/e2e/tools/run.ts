// Which half this run is, where things are, the constants of the test, `check`, and what the run reports at the end.

import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { scopeOf } from "iamreal-protocol/scope.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const web = join(here, "..", "..", "..");
export const repo = join(web, "..");
/** The half of the test this run goes through. */
export const HALF = process.argv[2];
if (HALF === undefined) {
  // What an earlier run left is not what this one takes.
  rmSync(join(web, "test-output", "ui"), { recursive: true, force: true });
  // Both, also when the first fails: one run says what is wrong in each.
  const passed = ["1", "2"].map((h) => {
    console.log(`\n=== half ${h} of 2`);
    return spawnSync(process.execPath, ["--experimental-strip-types", join(here, "..", "ui.ts"), h], { stdio: "inherit" }).status === 0;
  });
  console.log(`\n${passed.map((ok, i) => `half ${i + 1}: ${ok ? "passed" : "FAILED"}`).join("\n")}`);
  process.exit(passed.every(Boolean) ? 0 : 1);
}
if ((HALF !== "1" && HALF !== "2") || process.argv.length > 3) throw new Error("test/e2e/ui.ts [1|2]: which half of the test, both without one");
/** The half that what follows is in, in the order ../ui.ts loads the files. It is set between the steps; the other half's steps and days are not gone through. */
export const run: { half: "1" | "2" | "both" } = { half: "1" };
/** Only phase names cross the test runner's IPC channel, never page contents. */
export function checkpoint(phase: string): void {
  if (HALF === "2") process.send?.(phase);
}

export const inThisHalf = (): boolean => run.half === "both" || run.half === HALF;
export const out = join(web, "test-output", "ui", HALF);
/**
 * The fake card's PIN. Letters no hexadecimal has: digits alone can turn up by chance in what a page may keep, as the
 * time in a visit's ID did (1799208342719 has 834271), and the PIN then looked kept (#2126).
 */
export const PIN = "7QZ4XK";
/** The test log's scope string: the first signature signs it (protocol/src/scope.ts). */
export const SCOPE = scopeOf("test");
/** The test log's platform table, as the server's config sends it (spec/scope.md). */
export const EXAMPLE = "test-example";
export const EXAMPLE_NAME = "Example (no real service)";
export const THREADS = "threads";
export const THREADS_NAME = "Threads";
/**
 * The test build's wait for the second signature (the page's is 5 minutes,
 * test/flow.test.ts): long enough for every case here, short enough to wait out.
 */
export const IDLE_MS = 35_000;

export let failures = 0;
export const check = (ok: boolean, what: string): boolean => {
  console.log(`${ok ? "ok    " : "FAIL  "} ${what}`);
  if (!ok) failures++;
  return ok;
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
export const results: Record<string, unknown> = {};
