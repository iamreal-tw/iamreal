// worker/ refers to protocol/ and the shared face contract
// (CLAUDE.md, the table of directories and #1233), and its packages are pinned. The
// proof verifier adds one package, msgpackr (#59), and the files a build
// writes into generated/ (scripts/engine-files.ts).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { WASM_FILE, vkFile } from "../scripts/engine-files.ts";
import { CIRCUIT_NAMES } from "../src/circuits.ts";
import { WORKER_DIR } from "./build.ts";

const pkg = JSON.parse(readFileSync(join(WORKER_DIR, "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  imports?: Record<string, string>;
};

test("the only packages the Worker's code depends on are protocol/ and msgpackr", () => {
  assert.deepEqual(pkg.dependencies, { "iamreal-protocol": "workspace:*", msgpackr: "1.12.1" });
});

test("every development package is pinned to one exact version", () => {
  for (const [name, version] of Object.entries(pkg.devDependencies ?? {})) assert.match(version, /^\d+\.\d+\.\d+$/, name);
});

/** The proof verifier and the Poseidon2 hash: where they are wired to the module, and what that file wires together. */
const ENGINE = ["in-worker.ts", "barretenberg.ts", "circuits.ts", "engine.ts", "verify.ts", "poseidon2.ts"];
/** What a build writes into generated/: the module, and a key per circuit of src/circuits.ts. */
const GENERATED = [WASM_FILE, ...CIRCUIT_NAMES.map(vkFile)].map((file) => `../generated/${file}`);

test("the code that runs in the Worker imports its own files, protocol/, the face contract and the runtime; the proof verifier also msgpackr and its generated files", () => {
  const seen: string[] = [];
  // src/pages/ and src/admin/ are the directories under src/: the files of each import each other and the files of src/
  // above them; the admin's import the pages' escaping too. src/pages/privacy/ is the words of the privacy statement's
  // sections, which src/pages/privacy.ts joins: a section imports the type of one, and nothing else.
  for (const dir of ["src", "src/pages", "src/pages/privacy", "src/admin", "test-build"]) {
    for (const file of readdirSync(join(WORKER_DIR, dir)).filter((f) => f.endsWith(".ts"))) {
      const source = readFileSync(join(WORKER_DIR, dir, file), "utf8");
      for (const m of source.matchAll(/\bfrom\s+"([^"]+)"|\bimport\s*\(?\s*"([^"]+)"/g)) {
        const specifier = (m[1] ?? m[2])!;
        seen.push(specifier);
        const own =
          dir === "src"
            ? /^\.\/((pages|admin)\/)?[a-z0-9-]+\.ts$/
            : dir === "src/pages"
              ? file === "privacy.ts"
                ? /^\.\/(privacy\/)?[a-z0-9-]+\.ts$/
                : /^\.\.?\/[a-z0-9-]+\.ts$/
              : dir === "src/pages/privacy"
                ? /^\.\/section\.ts$/
                : dir === "src/admin"
                  ? /^(\.\.?|\.\.\/pages)\/[a-z0-9-]+\.ts$/
                  : /^\.\/[a-z0-9-]+\.ts$|^\.\.\/src\/[a-z0-9-]+\.ts$/;
        const engines = dir === "src" && ((file === "barretenberg.ts" && specifier === "msgpackr") || (file === "in-worker.ts" && GENERATED.includes(specifier)));
        const faceContract = specifier.startsWith("../") && join(dir, specifier) === "../design/face-contract.json";
        assert.ok(engines || faceContract || own.test(specifier) || specifier === "#target" || specifier === "cloudflare:workers" || /^iamreal-protocol\/[a-z0-9-]+\.ts$/.test(specifier), `${dir}/${file} imports ${specifier}`);
      }
    }
  }
  const directories = readdirSync(join(WORKER_DIR, "src"), { withFileTypes: true, recursive: true }).filter((e) => e.isDirectory()).map((e) => relative(join(WORKER_DIR, "src"), join(e.parentPath, e.name)));
  assert.deepEqual(directories.sort(), ["admin", "pages", join("pages", "privacy")], "the directories under src/ that the check reads");
  assert.ok(seen.includes("#target") && seen.some((s) => s.startsWith("iamreal-protocol/")) && seen.includes("msgpackr"), "the check read the imports");
  assert.deepEqual(pkg.imports, { "#target": "./src/target.ts" });
});

test("the proof verifier takes nothing from what the test build replaces", () => {
  // The test build replaces `#target` and the entry point, nothing else
  // (test/build.ts). The verifier's files import neither `#target` nor any
  // file of src/ but each other, so the test build runs the same verifier
  // as the deployed one.
  const reachable = new Set<string>();
  const visit = (file: string): void => {
    if (reachable.has(file)) return;
    reachable.add(file);
    const source = readFileSync(join(WORKER_DIR, "src", file), "utf8");
    for (const m of source.matchAll(/\bfrom\s+"([^"]+)"/g)) {
      const specifier = m[1]!;
      assert.notEqual(specifier, "#target", `src/${file} imports #target`);
      const own = /^\.\/([a-z0-9-]+\.ts)$/.exec(specifier);
      if (own) visit(own[1]!);
    }
  };
  visit("in-worker.ts");
  assert.deepEqual([...reachable].sort(), [...ENGINE].sort());
  // And it imports the module and the key of every circuit.
  const wiring = readFileSync(join(WORKER_DIR, "src", "in-worker.ts"), "utf8");
  for (const specifier of GENERATED) assert.ok(wiring.includes(`from "${specifier}"`), `src/in-worker.ts does not import ${specifier}`);
});

test("src/round-budget.ts imports nothing", () => {
  // The checks of the configuration read the mirror's numbers from it, in
  // Node (scripts/deploy-build-checks.ts, test/environments.test.ts). The
  // rest of src/ is written against the types of the Workers runtime, which
  // Node's side does not have: one import here would bring them in.
  const source = readFileSync(join(WORKER_DIR, "src", "round-budget.ts"), "utf8");
  assert.doesNotMatch(source, /^\s*(import|export)\b[^;]*\bfrom\b|\bimport\s*\(|\brequire\s*\(/m);
  assert.match(source, /^export const ROUND_CPU_MS\b/m, "the check read the file");
});
