// Rebuild from the locked packages. The Worker serves these bytes after Access,
// never through the visitor site's Static Assets.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { compile } from "tailwindcss";

const dir = join(import.meta.dirname, "..", "admin-ui");
const entry = join(dir, "accounts.tsx");
const result = await build({
  entryPoints: [entry], bundle: true, write: false, minify: true, jsx: "automatic",
  target: "es2022", define: { "process.env.NODE_ENV": '"production"' },
});
const script = result.outputFiles[0]!.text;
// Literal utility classes only. No preflight or theme overrides on the shared frame.
const classes = [...readFileSync(entry, "utf8").matchAll(/className="([^"]+)"/g)].flatMap(m => m[1]!.split(/\s+/));
const utilities = await compile("@tailwind utilities;");
const css = utilities.build(classes) + readFileSync(join(dir, "accounts.css"), "utf8");
const file = join(dir, "..", "src", "admin", "accounts.json");
const bytes = JSON.stringify({ script, css }, null, 2) + "\n";
if (process.argv[2] === "--check") {
  if (readFileSync(file, "utf8") !== bytes) throw new Error("Run node --experimental-strip-types scripts/admin-assets.ts to rebuild accounts.json");
} else {
  writeFileSync(file, bytes);
}
