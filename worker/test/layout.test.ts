// Worker imports follow the directory boundaries in CLAUDE.md.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { WORKER_DIR } from "./build.ts";

const pkg = JSON.parse(readFileSync(join(WORKER_DIR, "package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  imports?: Record<string, string>;
};

test("the only packages the Worker's code depends on are protocol/, the shared components (design/ui) and React", () => {
  assert.deepEqual(pkg.dependencies, { "iamreal-protocol": "workspace:*", "iamreal-ui": "workspace:*", react: "19.3.1", "react-dom": "19.3.1" });
});

test("every development package is pinned to one exact version", () => {
  for (const [name, version] of Object.entries(pkg.devDependencies ?? {})) assert.match(version, /^\d+\.\d+\.\d+$/, name);
});

test("the code that runs in the Worker imports its own files, protocol/, the face contract, the proof verifier and the runtime; the visitors' pages and the admin's frame the shared components and React too", () => {
  const seen: string[] = [];
  // src/pages/ and src/admin/ are the directories under src/: the files of each import each other and the files of src/
  // above them; the admin's import the pages' escaping too. src/pages/privacy/ is the words of the privacy statement's
  // sections, which src/pages/privacy.tsx joins: a section imports the type of one and the mailbox (contact.ts), and nothing else. The admin's
  // frame (src/admin/frame.tsx), the pages that ask before a face's offering or ban changes (src/admin/face-actions.tsx)
  // and 遮蔽帳號名稱 (src/admin/redactions-page.tsx) are the shared components' too, written on the server as the pages are. The feedback
  // workspace's elements (src/admin/feedback-workspace.tsx) are too, but drawn in the browser (admin-ui/feedback.tsx)
  // and by the tests: no other file here imports them, so the Worker does not run them.
  const ui = (dir: string, file: string): boolean => dir === "src/pages" || ["src/admin/frame.tsx", "src/admin/face-actions.tsx", "src/admin/redactions-page.tsx", "src/admin/feedback-workspace.tsx"].includes(`${dir}/${file}`);
  for (const dir of ["src", "src/pages", "src/pages/privacy", "src/admin", "test-build"]) {
    for (const file of readdirSync(join(WORKER_DIR, dir)).filter((f) => /\.tsx?$/.test(f))) {
      // JSX imports React without a line that says so: only the visitors' pages, the admin's frame, its pages that ask before a face changes, the redaction page and the feedback workspace's elements are written in it.
      if (file.endsWith(".tsx")) assert.ok(ui(dir, file), `${dir}/${file} is JSX`);
      const source = readFileSync(join(WORKER_DIR, dir, file), "utf8");
      for (const m of source.matchAll(/\bfrom\s+"([^"]+)"|\bimport\s*\(?\s*"([^"]+)"/g)) {
        const specifier = (m[1] ?? m[2])!;
        seen.push(specifier);
        const own =
          dir === "src"
            ? /^\.\/((pages|admin)\/)?[a-z0-9-]+\.tsx?$/
            : dir === "src/pages"
              ? file === "privacy.tsx"
                ? /^\.\/(privacy\/)?[a-z0-9-]+\.ts$/
                : /^\.\.?\/[a-z0-9-]+\.tsx?$/
              : dir === "src/pages/privacy"
                ? /^\.\/(section|contact)\.ts$/
                : dir === "src/admin"
                  ? /^(\.\.?|\.\.\/pages)\/[a-z0-9-]+\.ts$|^\.\/(frame|face-actions|redactions-page)\.tsx$/
                  : /^\.\/[a-z0-9-]+\.ts$|^\.\.\/src\/[a-z0-9-]+\.ts$/;
        const faceContract = specifier.startsWith("../") && join(dir, specifier) === "../design/face-contract.json";
        // The visitors' pages write React on the server (src/pages/react.ts), with design/ui's components; nothing else runs React.
        const shared = ui(dir, file) && (/^iamreal-ui\/[a-z0-9-]+\.tsx$/.test(specifier) || specifier === "react" || specifier === "react-dom/static");
        // The card-proof switch uses the shared button variants in its HTML forms.
        const switchButton = dir === "src/admin" && file === "pages.ts" && specifier === "iamreal-ui/button.tsx";
        // The proof verifier's loader (verifier/spartan-verify-stream) and the files made for it, each in the files that need it.
        const verifier =
          (specifier === "#verifier-modules" && ["src/worker-verifier.ts", "src/worker-crl-tree.ts", "src/verifier-check.ts", "test-build/index.ts"].includes(`${dir}/${file}`)) ||
          (specifier === "../../verifier/spartan-verify-stream/wasm/verifier.mjs" && ["src/verifier-wasm.ts", "test-build/index.ts"].includes(`${dir}/${file}`)) ||
          (/^\.\.\/generated\/verifier\/[a-z0-9_.-]+\.(wasm|bin)$/.test(specifier) && file === "verifier-modules.ts");
        assert.ok(verifier || shared || switchButton || faceContract || own.test(specifier) || specifier === "#target" || specifier === "cloudflare:workers" || /^iamreal-protocol\/[a-z0-9-]+\.ts$/.test(specifier), `${dir}/${file} imports ${specifier}`);
      }
    }
  }
  const directories = readdirSync(join(WORKER_DIR, "src"), { withFileTypes: true, recursive: true }).filter((e) => e.isDirectory()).map((e) => relative(join(WORKER_DIR, "src"), join(e.parentPath, e.name)));
  assert.deepEqual(directories.sort(), ["admin", "pages", join("pages", "privacy")], "the directories under src/ that the check reads");
  assert.ok(seen.includes("#target") && seen.some((s) => s.startsWith("iamreal-protocol/")) && seen.some((s) => s.startsWith("iamreal-ui/")), "the check read the imports");
  assert.deepEqual(pkg.imports, { "#target": "./src/target.ts", "#verifier-modules": "./src/verifier-modules.ts" });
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

test("the scripts run in plain Node load without the loader of JSX", () => {
  // A deploy runs scripts/deploy.ts and its checks without --import
  // iamreal-ui/jsx.ts, and the maintainer runs the scripts that draw the
  // favicon and the card's glyphs the same way. They read pages that are .ts
  // (no-app.ts, face.ts, layout.ts through proof-card.ts): a .tsx anywhere
  // under them would stop a deploy, which no other test would see first.
  for (const script of ["scripts/deploy.ts", "scripts/deploy-build-checks.ts", "scripts/favicon.ts", "scripts/card-glyphs.ts"]) {
    const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", `await import(${JSON.stringify(`./${script}`)})`], { cwd: WORKER_DIR, encoding: "utf8" });
    assert.equal(r.status, 0, `${script}: ${r.stderr}`);
  }
});
