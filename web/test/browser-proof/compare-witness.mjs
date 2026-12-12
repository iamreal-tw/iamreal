// Run only against the two browser-bench reactors and public G2/G3 fixtures.
// Replaying a fresh WASI entropy stream makes the entire proof comparable,
// including every round polynomial and all the Fiat-Shamir-dependent answers.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { WASI } from "node:wasi";
import { assertFreshProofRandomness } from "../e2e/spartan-randomness.ts";

const [original, candidate, circuitBuild] = process.argv.slice(2);
assert.ok(circuitBuild, "usage: compare-witness.mjs ORIGINAL_BENCH.wasm CANDIDATE_BENCH.wasm CIRCUIT_BUILD");
const modules = await Promise.all([original, candidate].map((file) => WebAssembly.compile(readFileSync(file))));
const require = createRequire(import.meta.url);

for (const [bits, proofLength] of [[2048, 112459], [4096, 113003]]) {
  const dir = resolve(circuitBuild, String(bits));
  const witnessDir = join(dir, `card_proof_rs${bits}_js`);
  const calculator = await require(join(witnessDir, "witness_calculator.js"))(
    readFileSync(join(witnessDir, `card_proof_rs${bits}.wasm`)));
  const witness = await calculator.calculateBinWitness(JSON.parse(readFileSync(join(dir, "leaf/input.json"), "utf8")), 1);
  const expected = readFileSync(join(dir, "leaf/expected.bin"));
  const key = readFileSync(join(dir, "proving.key"));
  const entropy = [];

  async function prove(module, mode) {
    const wasi = new WASI({ version: "preview1" });
    const imports = wasi.getImportObject();
    let index = 0;
    let memory;
    imports.wasi_snapshot_preview1.random_get = (ptr, len) => {
      const bytes = mode === "replay" ? entropy[index++] : randomBytes(len);
      if (mode === "record") entropy.push(bytes);
      assert.equal(bytes.length, len);
      new Uint8Array(memory.buffer, ptr >>> 0, len).set(bytes);
      return 0;
    };
    const instance = await WebAssembly.instantiate(module, imports);
    const reactor = instance.exports;
    assert.equal(typeof reactor.prove, "function", "the raw test entry requires browser-bench");
    memory = reactor.memory;
    wasi.initialize(instance);
    const put = (bytes) => {
      const ptr = reactor.alloc(bytes.length) >>> 0;
      new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
      return ptr;
    };
    const ptr = reactor.prove(bits, put(key), key.length, put(witness), witness.length / 32,
      put(expected), expected.length / 32) >>> 0;
    assert.ok(ptr);
    if (mode === "replay") assert.equal(index, entropy.length);
    return Buffer.from(new Uint8Array(memory.buffer, ptr, proofLength));
  }

  const reference = await prove(modules[0], "record");
  assert.ok(entropy.length > 0);
  const replay = await prove(modules[1], "replay");
  assert.ok(reference.equals(replay), `rs${bits}: proof bytes differ under identical entropy`);
  const fresh = await prove(modules[1], "fresh");
  assertFreshProofRandomness(replay, fresh);
  console.log(`rs${bits}: all ${proofLength} bytes match the original, fresh instance passed randomness checks`);
}
