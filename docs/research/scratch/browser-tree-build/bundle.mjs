import { build } from "./web/node_modules/vite/dist/node/index.js";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const [wasm, dist, input, shard] = process.argv.slice(2).map((path) => resolve(path));
const hash = createHash("sha256").update(await readFile(wasm)).digest("hex");
await writeFile("web/bench.html", '<!doctype html><meta charset="utf-8"><script type="module" src="/bench.ts"></script>');
await build({
  configFile: false,
  root: resolve("web"),
  logLevel: "warn",
  define: { __REACTOR_SHA256__: JSON.stringify(hash) },
  build: { target: "esnext", outDir: dist, emptyOutDir: true, rollupOptions: { input: resolve("web/bench.html") } },
  worker: { format: "es", plugins: () => [{
    name: "unused-witness-calculator",
    resolveId(id) { if (id === "iamreal:witness-calculator") return "\0unused-witness"; },
    load(id) { if (id === "\0unused-witness") return "export default undefined"; },
  }] },
});
await mkdir(dist + "/spartan", { recursive: true });
await copyFile(wasm, dist + "/spartan/browser_proof.wasm");
if (shard) await copyFile(shard, dist + "/shard.wasm");
await copyFile("spec/vectors/poseidon7.json", dist + "/poseidon7.json");
await copyFile(input, dist + "/input.bin");
