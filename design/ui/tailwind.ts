// The Tailwind utilities a site's style sheet needs for the shared components
// (README.md): the classes written in the components a site's code imports,
// and in that code when asked, built with this directory's theme
// (src/theme.css). No preflight: the rest of each sheet stays the site's own.
// The main site's visitor pages (worker/scripts/ui-css.ts), the admin
// (worker/scripts/admin-assets.ts) and the card proof page (web/vite.config.ts)
// each build theirs with this file.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { compile } from "tailwindcss";

const SRC = join(import.meta.dirname, "src");

/** The specifiers a source imports: `from "…"` and `import "…"`. */
const imports = (source: string): string[] => [...source.matchAll(/\b(?:from|import)\s*\(?\s*"([^"]+)"/g)].map((m) => m[1]!);

/**
 * The files of src/ that `entries` import, through `iamreal-ui/…` and, from
 * one component to another, `./…`; in the order first met.
 */
export function componentsOf(entries: readonly string[]): string[] {
  const found: string[] = [];
  const visit = (file: string) => {
    if (found.includes(file)) return;
    found.push(file);
    for (const specifier of imports(readFileSync(file, "utf8"))) {
      if (specifier.startsWith("./")) visit(resolve(dirname(file), specifier));
    }
  };
  for (const entry of entries) {
    for (const specifier of imports(readFileSync(entry, "utf8"))) {
      const m = /^iamreal-ui\/([a-z0-9-]+\.tsx?)$/.exec(specifier);
      if (m && m[1] !== "jsx.ts" && m[1] !== "tailwind.ts") visit(join(SRC, m[1]!));
    }
  }
  return found;
}

/**
 * Every word of every double-quoted string literal in `files`: Tailwind
 * builds the ones that are utilities and leaves the rest. The components
 * write their classes in double quotes (README.md).
 */
export function candidates(files: readonly string[]): string[] {
  return files.flatMap((f) => [...readFileSync(f, "utf8").matchAll(/"([^"\n]*)"/g)].flatMap((m) => m[1]!.split(/\s+/))).filter(Boolean);
}

/** The utilities of the classes in `files`, as CSS. */
export async function utilities(files: readonly string[]): Promise<string> {
  const theme = readFileSync(join(SRC, "theme.css"), "utf8");
  const compiler = await compile(`${theme}\n@tailwind utilities;`);
  // Tailwind's notice without its address: a site's style sheet names no other origin (worker/test/pages.test.ts).
  return compiler.build(candidates(files)).replace(/^(\/\*! tailwindcss v[0-9.]+ \| MIT License) \| https:\/\/tailwindcss\.com( \*\/)$/m, "$1$2");
}
