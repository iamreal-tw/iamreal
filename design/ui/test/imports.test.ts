// What the shared components may use (README.md): React, the three packages
// of shadcn/ui's components, and each other; nothing of a site's. No sign-in, no request, no storage, no binding of a
// Worker, no card proof, no PIN: those stay in each site's own code.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const SRC = join(import.meta.dirname, "..", "src");
const sources = readdirSync(SRC).filter((f) => f.endsWith(".ts")).map((f) => [f, readFileSync(join(SRC, f), "utf8")] as const);

/** The packages a component may import. */
const PACKAGES = ["react", "class-variance-authority", "clsx", "tailwind-merge"];

test("a component imports React, shadcn/ui's three packages and the other components, nothing else", () => {
  assert.ok(sources.length >= 3, "the check read the components");
  for (const [file, source] of sources) {
    for (const m of source.matchAll(/\b(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
      const specifier = m[1]!;
      assert.ok(PACKAGES.includes(specifier) || /^\.\/[a-z0-9-]+\.ts$/.test(specifier), `${file} imports ${specifier}`);
    }
  }
});

test("a component asks nothing of the network, the browser's storage or the device", () => {
  for (const [file, source] of sources) {
    const found = source.match(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|caches|cookie|navigator|crypto)\b/g) ?? [];
    assert.deepEqual(found, [], file);
  }
});

test("a site's class overrides the component's for the same thing, and the rest stays", async () => {
  const { cn } = await import("../src/cn.ts");
  assert.equal(cn("px-3 text-base text-foreground", false, "px-1 text-muted-foreground"), "text-base px-1 text-muted-foreground");
  assert.equal(cn("font-ui font-bold", "ring-[3px] ring-halo"), "font-ui font-bold ring-[3px] ring-halo");
});
