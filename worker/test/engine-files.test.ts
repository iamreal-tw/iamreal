import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import { WASM_FILE, WASM_SHA256, defaultSource, prepareEngineFiles } from "../scripts/engine-files.ts";
import { sha256Hex } from "./proofs.ts";

test("the bundle only gets the checked Poseidon2 module", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "iamreal-engine-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  prepareEngineFiles(defaultSource(), dir);
  assert.deepEqual(readdirSync(dir), [WASM_FILE]);
  const wasm = readFileSync(join(dir, WASM_FILE));
  assert.equal(sha256Hex(wasm), WASM_SHA256);
  const invalid = join(dir, "invalid.js");
  writeFileSync(invalid, "");
  assert.throws(() => prepareEngineFiles(invalid, dir));
  const tampered = Buffer.concat([wasm, Buffer.of(0)]);
  writeFileSync(invalid, `const barretenberg = "data:application/gzip;base64,${gzipSync(tampered).toString("base64")}"; export default barretenberg;`);
  assert.throws(() => prepareEngineFiles(invalid, dir), /SHA-256/);
  assert.equal(sha256Hex(readFileSync(join(dir, WASM_FILE))), WASM_SHA256);
});
