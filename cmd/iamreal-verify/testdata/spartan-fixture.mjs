import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { WASI } from "node:wasi";

const require = createRequire(import.meta.url);
const checksums = new Map(readFileSync(new URL("../../../circuits/card-proof/artifacts.sha256", import.meta.url), "utf8")
  .trim().split("\n").map(line => line.split("  ").reverse()));

export async function proveFixtures(build, wasm) {
  const module = await WebAssembly.compile(readFileSync(wasm));
  const wasi = new WASI({ version: "preview1", args: [], env: {}, preopens: {} });
  let seed;
  let counter = 0;
  let pending = Buffer.alloc(0);
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: {
    ...wasi.wasiImport,
    random_get(ptr, length) {
      assert.ok(seed, "fixture randomness requires a record seed");
      const output = Buffer.from(instance.exports.memory.buffer, ptr >>> 0, length);
      let offset = 0;
      while (offset < length) {
        if (pending.length === 0) {
          const block = Buffer.alloc(4);
          block.writeUInt32BE(counter++);
          pending = createHash("sha256").update(seed).update(block).digest();
        }
        const used = pending.copy(output, offset);
        offset += used;
        pending = pending.subarray(used);
      }
      return 0;
    },
  } });
  wasi.initialize(instance);
  const reactor = instance.exports;
  const memory = reactor.memory;
  const copy = bytes => {
    const ptr = reactor.alloc(bytes.length) >>> 0;
    new Uint8Array(memory.buffer, ptr, bytes.length).set(bytes);
    return ptr;
  };

  let previousBits, calculator;
  return async (bits, signals, recordSeed) => {
    const name = `card_proof_rs${bits}`;
    const dir = join(build, String(bits));
    const js = join(dir, `${name}_js`);
    if (bits !== previousBits) {
      const witness = readFileSync(join(js, `${name}.wasm`));
      assert.equal(createHash("sha256").update(witness).digest("hex"), checksums.get(`${name}.wasm`));
      calculator = await require(join(js, "witness_calculator.js"))(witness);
      previousBits = bits;
    }
    const wires = await calculator.calculateBinWitness(signals, true);
    assert.equal(wires.length % 32, 0);
    const publicValues = [...signals.issuer_modulus, signals.smt_root, signals.current_time,
      signals.nullifier, signals.scope_packed, signals.declaration_code_packed];
    const expected = Buffer.concat(publicValues.map(value =>
      Buffer.from(BigInt(value).toString(16).padStart(64, "0"), "hex")));
    const key = join(dir, "proving.key");
    const keySize = statSync(key).size;
    const keyPtr = reactor.key_alloc(keySize) >>> 0;
    let bytesRead = 0;
    for await (const chunk of createReadStream(key)) {
      new Uint8Array(memory.buffer, keyPtr + bytesRead, chunk.length).set(chunk);
      assert.ok(reactor.key_update(chunk.length), "could not hash the proving key");
      bytesRead += chunk.length;
    }
    assert.equal(bytesRead, keySize);
    const digest = checksums.get(`${name}.proving.key`);
    assert.ok(digest, `missing ${name} proving-key digest`);
    assert.ok(reactor.key_check(copy(Buffer.from(digest, "hex"))), "proving key digest differs");

    seed = recordSeed;
    counter = 0;
    pending = Buffer.alloc(0);
    const ptr = reactor.prove_checked(bits, copy(wires), wires.length / 32, copy(expected), publicValues.length) >>> 0;
    seed = undefined;
    assert.ok(ptr, "Spartan2 rejected the fixture witness");
    const size = bits === 2048 ? 112459 : 113003;
    return Buffer.from(new Uint8Array(memory.buffer, ptr, size));
  };
}
