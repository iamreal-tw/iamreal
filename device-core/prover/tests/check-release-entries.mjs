// Check the release products themselves. Entropy replay lives in the Node
// test host and requires the raw WASM prove export from browser-bench.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

function checkNative(native) {
  // Apple nm can inspect the Mach-O symbols even when its LLVM reader is
  // older than the bitcode embedded by the pinned Rust compiler.
  const flags = process.platform === "darwin" ? ["--no-llvm-bc", "-g"] : ["-g"];
  const symbols = execFileSync("nm", [...flags, native], { encoding: "utf8", maxBuffer: 64 << 20 });
  assert.match(symbols, /\bT _?idc_session_records_request$/m);
  assert.doesNotMatch(symbols, /\bT _?(?:prove|idc_testing_session_open)$/m);
}

function checkWasm(wasm) {
  const module = new WebAssembly.Module(readFileSync(wasm));
  const names = WebAssembly.Module.exports(module).map(({ name }) => name);
  assert.ok(names.includes("prove_checked"));
  assert.ok(!names.includes("prove"));
  assert.ok(WebAssembly.Module.imports(module).some(({ module, name }) =>
    module === "wasi_snapshot_preview1" && name === "random_get"));
}

const args = process.argv.slice(2);
assert.equal(args.length, 2, "usage: check-release-entries.mjs NATIVE_LIBRARY REACTOR.wasm | --native LIBRARY | --wasm REACTOR");
const [first, second] = args;
if (first === "--native") checkNative(second);
else if (first === "--wasm") checkWasm(second);
else {
  checkNative(first);
  checkWasm(second);
}
