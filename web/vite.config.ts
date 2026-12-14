// Build of web/. Besides bundling, it makes the page load everything from its
// own origin, except the CRL archive and proving keys, whose domains come
// from the build's target (docs/urls.md).
//
// The browser prover and the witness calculators are built by
// scripts/build-wasm.sh and served from this origin. The proving keys
// are fetched separately from the target's proving key domain.

// Modes (the pages' four are built for the path /proof/, `base`; engine for /):
//
// - production (`pnpm build`): the page (index.html), with MOICA's issuer
//   keys and component (src/target.ts). It is the one page: the help page
//   is gone, and its old address goes to /prepare (worker/site/_redirects).
// - test: the same page, with test/e2e/target.ts in place of src/target.ts:
//   the test's issuer keys and fake component, which the caller passes as
//   `define` (test/e2e/ui.ts). test/build.test.ts checks that a production
//   build holds nothing of it.
// - localcard (`pnpm local`): the same page, with src/target-local.ts in place
//   of src/target.ts: MOICA's issuer keys and component like production, but
//   the test log's scope string (a real card tried out on this computer
//   gets no scoped ID of the public proof log). Threads only, as production
//   (#309).
// - testsite (`pnpm build:test-site`): the same page, with
//   src/target-test-site.ts in place of src/target.ts: what test.iamreal.tw
//   serves. Like localcard, but the CRL archive comes from the test log's
//   data domain, the link of the last screen is the test site's, and the
//   page carries the mark of a test log (design/copy/test-site.md) with
//   the date the proof log was last cleared on: src/ui/test-proof-log.ts, an
//   entry this mode adds to the page and no other mode has.
//   The date is the environment variable IAMREAL_TEST_PROOF_LOG_CLEARED_ON,
//   YYYY-MM-DD: who builds for a deploy passes the one of the Worker's
//   settings (worker/wrangler.jsonc). Without it this mode is not built.
// - engine: the engine's own headless test page (test/e2e/run.ts, its root).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { type Plugin, defineConfig } from "vite";
// By its path, not by the package's name: Vite bundles this file's relative imports before Node loads it, and
// leaves a package's to Node, which before 22.18 does not load a .ts file by itself.
import { type ProofLog, scopeOf } from "../protocol/src/scope.ts";

const here = dirname(fileURLToPath(import.meta.url));
const spartan = join(here, "spartan");
const calculatorModule = "iamreal:witness-calculator";
const reactorFile = join(spartan, "browser_proof.wasm");

function witnessCalculator(): Plugin {
  const id = `\0${calculatorModule}`;
  return {
    name: "iamreal-witness-calculator",
    resolveId: (source) => source === calculatorModule ? id : undefined,
    load(source) {
      if (source !== id) return;
      const calculator = join(spartan, "witness-calculator.js");
      this.addWatchFile(calculator);
      // Asset-free build tests still exercise the page and its bundle.
      if (existsSync(calculator)) return readFileSync(calculator, "utf8");
      if (existsSync(reactorFile)) this.error("spartan/witness-calculator.js is missing: run scripts/build-wasm.sh");
      return 'export default () => { throw new Error("witness calculator unavailable"); }';
    },
  };
}

function ownOriginAssets(): Plugin {
  return {
    name: "iamreal-own-origin-assets",
    generateBundle() {
      for (const f of ["browser_proof.wasm", "card_proof_rs2048.wasm", "card_proof_rs4096.wasm"]) {
        const path = join(spartan, f);
        if (!existsSync(path)) {
          this.warn(`spartan/${f} is missing: run scripts/build-wasm.sh before serving the page`);
          continue;
        }
        this.emitFile({ type: "asset", fileName: `spartan/${f}`, source: readFileSync(path) });
      }
    },
  };
}

const UI_DIR = join(here, "..", "design", "ui", "src");
const UI_CSS = "iamreal:ui.css";

/**
 * The Tailwind utilities of the shared components (design/ui/), which
 * src/ui/main.ts imports as "iamreal:ui.css": the words of the components'
 * double-quoted strings, built with design/ui's theme, the way
 * worker/scripts/ui-css.ts builds them for the visitors' pages (web does not
 * import worker/). No preflight: the rest of the style sheet is style.css.
 */
function sharedComponentsCss(): Plugin {
  const id = `\0${UI_CSS}`;
  return {
    name: "iamreal-shared-components-css",
    resolveId: (source) => (source === UI_CSS ? id : undefined),
    async load(source) {
      if (source !== id) return;
      const files = readdirSync(UI_DIR).filter((f) => /\.(ts|tsx|css)$/.test(f)).map((f) => join(UI_DIR, f));
      for (const f of files) this.addWatchFile(f);
      const words = files.filter((f) => !f.endsWith(".css")).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/"([^"\n]*)"/g)].flatMap((m) => m[1]!.split(/\s+/))).filter(Boolean);
      const compiler = await compile(`${readFileSync(join(UI_DIR, "theme.css"), "utf8")}\n@tailwind utilities;`);
      // Tailwind's notice without its address: the page names no other origin.
      return compiler.build(words).replace(/^(\/\*! tailwindcss v[0-9.]+ \| MIT License) \| https:\/\/tailwindcss\.com( \*\/)$/m, "$1$2");
    },
  };
}

const TARGET = join(here, "src", "target.ts");
const TEST_TARGET = join(here, "test", "e2e", "target.ts");
const LOCAL_TARGET = join(here, "src", "target-local.ts");
const TEST_SITE_TARGET = join(here, "src", "target-test-site.ts");
const OTHER_TARGETS: Record<string, string> = { test: TEST_TARGET, localcard: LOCAL_TARGET, testsite: TEST_SITE_TARGET };

/** The scope strings of spec/scope.md, as protocol/src/scope.ts has them. */
const TEST_SCOPE = "iamreal-test:public:0__________";

/**
 * The mark of a test log for the test site's build, as the JSON text
 * src/ui/test-proof-log.ts reads: the sentence of design/copy/test-site.md up
 * to its example date; the date of IAMREAL_TEST_PROOF_LOG_CLEARED_ON, which
 * must be a date of the calendar; and the scope string the build's target
 * (src/target-test-site.ts, its `PROOF_LOG` read here) has the card sign, which must be
 * the test log's: this mode is not built with a target of the public
 * proof log.
 */
function testProofLogMark(): string {
  const clearedOn = process.env.IAMREAL_TEST_PROOF_LOG_CLEARED_ON ?? "";
  const [y, m, d] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clearedOn)?.slice(1).map(Number) ?? [];
  const date = y === undefined ? null : new Date(Date.UTC(y, m! - 1, d));
  if (date === null || date.getUTCFullYear() !== y || date.getUTCMonth() !== m! - 1 || date.getUTCDate() !== d) {
    throw new Error(`vite mode testsite: IAMREAL_TEST_PROOF_LOG_CLEARED_ON must be the date the test log was last cleared on, YYYY-MM-DD; it is ${JSON.stringify(clearedOn)}`);
  }
  const copy = readFileSync(join(here, "..", "design", "copy", "test-site.md"), "utf8");
  const sentence = /```\n(.*)\d{4}-\d{2}-\d{2}\n```/.exec(copy)?.[1];
  if (sentence === undefined) throw new Error("design/copy/test-site.md: no sentence that ends with a date in its first block");
  // The proof log of the target, read from its one line: the file is not loaded here (it imports the whole engine,
  // by package names Node before 22.18 cannot load from a .ts file). A line written another way is no proof log.
  const proofLog = /^export const PROOF_LOG: ProofLog = "(production|test)";$/m.exec(readFileSync(TEST_SITE_TARGET, "utf8"))?.[1] as ProofLog | undefined;
  if (proofLog === undefined) throw new Error('vite mode testsite: src/target-test-site.ts has no line `export const PROOF_LOG: ProofLog = "test";`');
  const scope = scopeOf(proofLog);
  if (scope !== TEST_SCOPE) throw new Error(`vite mode testsite: src/target-test-site.ts has the card sign ${scope}, not the test log's ${TEST_SCOPE}`);
  return JSON.stringify({ sentence, clearedOn, scope });
}

/** Adds the mark's script (src/ui/test-proof-log.ts) to the page, before Vite reads their scripts: an entry only this mode's build has. */
function testProofLogEntry(): Plugin {
  return {
    name: "iamreal-test-proof-log-mark",
    transformIndexHtml: { order: "pre", handler: () => [{ tag: "script", attrs: { type: "module", src: "/src/ui/test-proof-log.ts" }, injectTo: "head" }] },
  };
}

/** In mode "test", src/target.ts is replaced by test/e2e/target.ts; in mode "localcard", by src/target-local.ts; in mode "testsite", by src/target-test-site.ts. */
function otherTarget(replacement: string): Plugin {
  return {
    name: "iamreal-other-target",
    enforce: "pre",
    async resolveId(source, importer, options) {
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      return r && r.id === TARGET ? replacement : null;
    },
  };
}

export default defineConfig(({ mode }) => {
  const pages = mode !== "engine";
  if (pages && mode !== "production" && !Object.hasOwn(OTHER_TARGETS, mode)) throw new Error(`vite mode ${mode}: production, test, localcard, testsite or engine`);
  return {
    // The pages are served under /proof/ (the card proof page at /proof,
    // worker/README.md "Static Assets"); the engine's own test page at /. src/base.ts reads it for the page's own paths.
    base: pages ? "/proof/" : "/",
    plugins: [ownOriginAssets(), sharedComponentsCss(), ...(Object.hasOwn(OTHER_TARGETS, mode) ? [otherTarget(OTHER_TARGETS[mode]!)] : []), ...(mode === "testsite" ? [testProofLogEntry()] : [])],
    // The JSON text, as a string in the script: JSON.stringify twice.
    define: {
      __REACTOR_SHA256__: JSON.stringify(existsSync(reactorFile) ? createHash("sha256").update(readFileSync(reactorFile)).digest("hex") : ""),
      ...(mode === "testsite" && { __IAMREAL_TEST_PROOF_LOG_MARK__: JSON.stringify(testProofLogMark()) }),
    },
    build: {
      target: "es2022",
      assetsInlineLimit: 0,
      sourcemap: false,
      ...(pages && { rollupOptions: { input: { index: join(here, "index.html") } } }),
    },
    worker: { format: "es" as const, plugins: () => [witnessCalculator()] },
  };
});
