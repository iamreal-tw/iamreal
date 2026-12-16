// Lets Node load .tsx, for the tests and scripts that import pages or
// components written in JSX (README.md): esbuild turns each .tsx file into
// JavaScript as Node loads it, with React's automatic runtime, as the
// Workers' builds do. Nothing else is changed; .ts is still Node's own.
//
//   node --experimental-strip-types --import iamreal-ui/jsx.ts …
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith("file:") || !new URL(url).pathname.endsWith(".tsx")) return nextLoad(url, context);
    const path = fileURLToPath(url);
    const { code } = transformSync(readFileSync(path, "utf8"), {
      loader: "tsx", jsx: "automatic", format: "esm", target: "es2022", sourcefile: path, sourcemap: "inline",
    });
    return { format: "module", source: code, shortCircuit: true };
  },
});
