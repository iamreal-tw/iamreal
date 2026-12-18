// The two builds of the studio's Worker, both made by `bundleStudio`
// (scripts/deploy.ts) as a wrangler dry run, which uploads nothing and
// needs no account:
//
// - "deploy": the build every deploy uploads, made the same way.
// - "test": the test build. The entry point is test-build/index.ts and
//   `#target` (package.json, "imports") is test-build/target.ts in place of
//   src/target.ts.
//
// test/config.test.ts checks that the deploy build holds nothing of the
// test build.
import { STUDIO_DIR, bundleStudio } from "../scripts/deploy.ts";

export { STUDIO_DIR };

/** Makes a build in `outDir` and returns what wrangler printed (the bindings, among other things). */
export function buildStudio(kind: "deploy" | "test", outDir: string): string {
  if (kind === "deploy") return bundleStudio(outDir, "test", "wrangler.jsonc");
  return bundleStudio(outDir, "test", "wrangler.jsonc", { entry: "test-build/index.ts", extraArgs: ["--alias", "#target:./test-build/target.ts"] });
}
