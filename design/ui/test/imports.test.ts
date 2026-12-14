// What the shared components may use (README.md): React, the two packages
// of shadcn/ui's components we use, and each other; nothing of a site's. No sign-in, no request, no storage, no binding of a
// Worker, no card proof, no PIN: those stay in each site's own code.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const SRC = join(import.meta.dirname, "..", "src");
const sources = readdirSync(SRC).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(join(SRC, f), "utf8")] as const);

/** The packages a component may import. */
const PACKAGES = ["react", "class-variance-authority", "clsx"];

test("a component imports React, shadcn/ui's two packages and the other components, nothing else", () => {
  assert.ok(sources.length >= 3, "the check read the components");
  for (const [file, source] of sources) {
    for (const m of source.matchAll(/\b(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
      const specifier = m[1]!;
      assert.ok(PACKAGES.includes(specifier) || /^\.\/[a-z0-9-]+\.tsx?$/.test(specifier), `${file} imports ${specifier}`);
    }
  }
});

test("a component asks nothing of the network, the browser's storage or the device", () => {
  for (const [file, source] of sources) {
    const found = source.match(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|caches|cookie|navigator|crypto)\b/g) ?? [];
    assert.deepEqual(found, [], file);
  }
});

test("cn joins the classes and leaves out the empty and false ones", async () => {
  const { cn } = await import("../src/cn.ts");
  assert.equal(cn("font-ui font-bold", false, undefined, "", "ring-halo"), "font-ui font-bold ring-halo");
});
