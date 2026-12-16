// Read both names of renames (git diff --no-renames -z). Only narrow known
// paths. Empty input includes main and manual runs, which run everything.
import { readFileSync } from "node:fs";

function subject(path) {
  if (path === "design/screens/studio.md" || path === "web/test/studio-widths.ts") return "studio";
  if (path.startsWith("studio/src/") || path.startsWith("studio/test/") || path.startsWith("studio/test-build/")
    || path === "studio/wrangler.jsonc" || /^web\/test\/worker-studio(?:-[a-z-]+)?\.ts$/.test(path)) return "studio";

  // Studio imports admin/frame, style and time. The card flow uses admin
  // redactions, which reads cardProofsOf from admin/pages. Keep the router and other shared Worker code in all parts.
  if (path === "web/test/worker-admin.ts" || path.startsWith("worker/admin-ui/")
    || /^worker\/src\/admin\/(account-assets|arrange-page|face-assets|faces-page|patrol-page|views)\.ts$/.test(path)) return "admin";

  if (path.startsWith("web/src/") || path.startsWith("web/test/e2e/sections/")
    || /^web\/test\/(e2e\/(run|ui)|worker-card-proof|worker-proof-log)\.ts$/.test(path)
    || /^worker\/src\/pages\/(account|check|developers|feedback|hang|how|prepare|privacy|proof-log-page|terms|verify|why)\.tsx?$/.test(path)) return "pages";

  return "all";
}

const subjects = new Set(readFileSync(0, "utf8").split("\0").filter(Boolean).map(subject));
const selected = name => !subjects.size || subjects.has("all") || subjects.has(name);
const pages = selected("pages");
const studio = selected("studio");
const admin = selected("admin");

// Keep each long UI half on its own runner and all Worker tests on the third.
// With only one back office selected there is just one job, without WASM.
const tests = [
  [pages && "test:ui:1"],
  [pages && "test:ui:2"],
  [pages && "test:e2e test:worker:pages", admin && "test:worker:admin", studio && "test:worker:studio"],
].map(part => part.filter(Boolean).join(" ")).filter(Boolean);
const screens = [pages && "pages card-proof", studio && "studio", admin && "maintainer"];
console.log("tests=" + JSON.stringify(tests));
console.log("screens=" + screens.filter(Boolean).join(" "));
console.log("pages=" + pages);
