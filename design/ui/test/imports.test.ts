// What the shared components may use (README.md, CLAUDE.md's table of
// directories): React, the packages shadcn/ui's components use, named one by
// one, and each other; nothing of a site's. No sign-in, no request, no
// storage, no binding of a Worker, no card proof, no PIN: those stay in each
// site's own code.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const SRC = join(import.meta.dirname, "..", "src");
const sources = readdirSync(SRC).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, readFileSync(join(SRC, f), "utf8")] as const);

/** The packages a component may import: React, and what shadcn/ui's components use. A new one is named here, and in CLAUDE.md. */
const PACKAGES = [
  "react",
  "class-variance-authority",
  "clsx",
  "tailwind-merge",
  "lucide-react",
  "@radix-ui/react-checkbox",
  "@radix-ui/react-dialog",
  "@radix-ui/react-label",
  "@radix-ui/react-radio-group",
  "@radix-ui/react-separator",
  "@radix-ui/react-slot",
];

test("a component imports React, the packages of shadcn/ui's components and the other components, nothing else", () => {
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

test("the packages a component may import are the ones package.json names, at an exact version", () => {
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8")) as { dependencies: Record<string, string> };
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), PACKAGES.filter((p) => p !== "react").sort());
  for (const [name, version] of Object.entries(pkg.dependencies)) assert.match(version, /^[0-9]+\.[0-9]+\.[0-9]+$/, name);
});

test("cn joins the classes and leaves out the empty and false ones", async () => {
  const { cn } = await import("../src/cn.ts");
  assert.equal(cn("font-ui font-bold", false, undefined, "", "ring-halo"), "font-ui font-bold ring-halo");
});

test("cn lets a class passed in override the component's of the same kind", async () => {
  const { cn } = await import("../src/cn.ts");
  assert.equal(cn("min-h-12 px-[26px] text-base", "min-h-[34px] px-3.5"), "text-base min-h-[34px] px-3.5");
  assert.equal(cn("bg-primary text-primary-foreground", "bg-background"), "text-primary-foreground bg-background");
});
