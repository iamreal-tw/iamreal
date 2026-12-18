// What the studio imports from worker/ (CLAUDE.md, the table of directories):
// the files below and no other. The tests may also import the test tools of
// worker/test/. A file imported that is not listed fails, and so does a file
// listed that nothing imports.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";

/** The files of worker/ the studio may import, as paths from the repository's root. */
const ALLOWED = [
  // Reads the picture of a face, draws the proof card, measures the contrast: each Worker bundles its own copy.
  "worker/src/face-check.ts",
  "worker/src/face-copies.ts",
  "worker/src/face-list.ts",
  "worker/src/face-shade.ts",
  "worker/src/pages/card-image.ts",
  "worker/src/pages/logo.ts",
  "worker/src/pages/logo.ts",
  "worker/src/pages/proof-card.ts",
  "worker/src/png-read.ts",
  "worker/src/raster.ts",
  // Touch no binding.
  "worker/src/access-jwt.ts",
  "worker/src/admin/frame.tsx",
  "worker/src/admin/style.ts",
  "worker/src/generated-id.ts",
  "worker/src/network.ts",
  "worker/src/pages/html.ts",
  "worker/src/pages/react.ts",
  "worker/src/studio-listing.ts",
  // The tools that generate static assets, bundle and check the deploy build.
  "worker/scripts/deploy-build-checks.ts",
  "worker/scripts/deploy.ts",
  "worker/scripts/face-css.ts",
];

const STUDIO_DIR = resolve(import.meta.dirname, "..");
const ROOT = resolve(STUDIO_DIR, "..");

/** The files of worker/ a source imports, as paths from the repository's root: `from "…"` and `import("…")`. */
function workerImports(file: string, source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(/\b(?:from|import)\s*\(?\s*["'](\.[^"']*)["']/g)) {
    const path = relative(ROOT, resolve(dirname(file), m[1]!)).split(sep).join("/");
    if (path.startsWith("worker/")) found.push(path);
  }
  return found;
}

/** The imports that are not allowed: outside the list, but for a test's import of worker/test/. */
function notAllowed(file: string, imports: string[]): string[] {
  const isTest = relative(STUDIO_DIR, file).split(sep)[0] === "test";
  return imports.filter((path) => !ALLOWED.includes(path) && !(isTest && path.startsWith("worker/test/")));
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules" || e.name.startsWith(".")) return [];
    const path = join(dir, e.name);
    return e.isDirectory() ? sources(path) : /\.(tsx?|mts|js|mjs)$/.test(e.name) ? [path] : [];
  });
}

test("the studio imports the listed files of worker/, and no other", () => {
  const imported = new Set<string>();
  for (const file of sources(STUDIO_DIR)) {
    if (file === import.meta.filename) continue; // The examples of the test below are not imports.
    const imports = workerImports(file, readFileSync(file, "utf8"));
    assert.deepEqual(notAllowed(file, imports), [], relative(ROOT, file));
    for (const path of imports) imported.add(path);
  }
  assert.deepEqual(
    ALLOWED.filter((path) => !imported.has(path)),
    [],
    "listed, imported by nothing",
  );
});

test("one more file of worker/ is turned away", () => {
  const src = join(STUDIO_DIR, "src", "index.ts");
  const turnedAway = (line: string) => notAllowed(src, workerImports(src, line));
  assert.deepEqual(turnedAway('import { ProofLog } from "../../worker/src/proof-log.ts";'), ["worker/src/proof-log.ts"]);
  assert.deepEqual(turnedAway('import type { Env } from "../../worker/src/env.ts";'), ["worker/src/env.ts"]);
  assert.deepEqual(turnedAway('export * from "../../worker/src/mirror.ts";'), ["worker/src/mirror.ts"]);
  assert.deepEqual(turnedAway('const m = await import("../../worker/src/index.ts");'), ["worker/src/index.ts"]);
  assert.deepEqual(turnedAway('import "../../worker/src/index.ts";'), ["worker/src/index.ts"]);
  // The test tools are the tests' alone.
  assert.deepEqual(turnedAway('import { startWorker } from "../../worker/test/harness.ts";'), ["worker/test/harness.ts"]);
  const t = join(STUDIO_DIR, "test", "x.test.ts");
  assert.deepEqual(notAllowed(t, workerImports(t, 'import { startWorker } from "../../worker/test/harness.ts";')), []);
  assert.deepEqual(turnedAway('import { html } from "../../worker/src/pages/html.ts";'), []);
});
