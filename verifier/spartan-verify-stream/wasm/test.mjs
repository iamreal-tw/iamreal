// node --test wasm/test.mjs, with
//   SPARTAN_VERIFY_STREAM_WASM  the directory build-wasm.sh wrote both
//                               modules to
//   IAMREAL_SPARTAN_COMPACT_DIR the directory build-keys.sh wrote
//                               <sha256>.irvk to
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openForTests, openVerifier, VerifierFault } from "./verifier.mjs";

// The rows of the circuit table: the first row of each issuer, then its second.
const G2 = "0831e66d3a9f7dc9f553648a8659349a8caaf9a019bbb5a0fbb54fc650d4a9b1";
const G3 = "fa82b2729940f12b6a59c5029260243e41bf76dc381a89f1be6c84da0a07fd35";
const G2_V2 = "c2327a0a2c7f809a0a9bbb86b9b85a85562f402e9f2daa21d285ea7d5bbcdc46";
const G3_V2 = "dd276c343353ae942b78e34f468cf2cc2a037991d15f71476109e53e8a61306a";
const wasmDir = process.env.SPARTAN_VERIFY_STREAM_WASM;
const keyDir = process.env.IAMREAL_SPARTAN_COMPACT_DIR;
assert.ok(wasmDir && keyDir, "set SPARTAN_VERIFY_STREAM_WASM and IAMREAL_SPARTAN_COMPACT_DIR");

const shipped = await WebAssembly.compile(readFileSync(join(wasmDir, "spartan_verify_stream.wasm")));
const testBuild = await WebAssembly.compile(readFileSync(join(wasmDir, "spartan_verify_stream_test_entries.wasm")));
const keys = Object.fromEntries([G2, G3, G2_V2, G3_V2].map((circuit) => [circuit, readFileSync(join(keyDir, `${circuit}.irvk`))]));
const vector = (name) => readFileSync(new URL(`../../../spec/vectors/spartan-verify/${name}`, import.meta.url));

test("the shipped module has only the entries and imports the README lists", () => {
  const entries = WebAssembly.Module.exports(shipped).filter((e) => e.kind === "function").map((e) => e.name);
  assert.deepEqual(entries.sort(), ["sv_alloc", "sv_free", "sv_inputs_len", "sv_key_len", "sv_key_open", "sv_proof_len", "sv_verify"]);
  const imports = WebAssembly.Module.imports(shipped).map((i) => `${i.module}.${i.name}`);
  assert.deepEqual(imports.sort(), EXPECTED_IMPORTS);
});

const EXPECTED_IMPORTS = [
  "wasi_snapshot_preview1.clock_time_get",
  "wasi_snapshot_preview1.environ_get",
  "wasi_snapshot_preview1.environ_sizes_get",
  "wasi_snapshot_preview1.fd_write",
  "wasi_snapshot_preview1.proc_exit",
  "wasi_snapshot_preview1.sched_yield",
];

test("the shared vectors have their verdicts", async () => {
  const g2 = await openVerifier(shipped, G2, keys[G2]);
  for (const [proof, inputs, expected] of [
    ["valid.proof", "public-inputs.bin", "valid"],
    ["changed-bit.proof", "public-inputs.bin", "invalid"],
    ["valid.proof", "changed-input.bin", "invalid"],
    ["short.proof", "public-inputs.bin", "invalid"],
    ["g3-valid.proof", "g3-public-inputs.bin", "invalid"],
    // An invalid proof leaves nothing behind for the next one.
    ["valid.proof", "public-inputs.bin", "valid"],
    ["independent.proof", "public-inputs.bin", "valid"],
    // The same card and public inputs, proved for the issuer's second row.
    ["v2-valid.proof", "public-inputs.bin", "invalid"],
  ]) {
    assert.equal(g2.verify(vector(proof), vector(inputs)), expected, `${proof} ${inputs}`);
  }
  // The key arrives in pieces, as from a decompression stream.
  const pieces = (function* () {
    for (let at = 0; at < keys[G3].length; at += 1 << 20) yield keys[G3].subarray(at, at + (1 << 20));
  })();
  const g3 = await openVerifier(shipped, G3, pieces);
  assert.equal(g3.verify(vector("g3-valid.proof"), vector("g3-public-inputs.bin")), "valid");
  assert.equal(g3.verify(vector("valid.proof"), vector("public-inputs.bin")), "invalid");
  assert.equal(g3.verify(vector("g3-independent.proof"), vector("g3-public-inputs.bin")), "valid");
  assert.equal(g3.verify(vector("g3-v2-valid.proof"), vector("g3-public-inputs.bin")), "invalid");
  // The second row of each issuer: its own proof, and not the first row's.
  for (const [circuit, valid, earlier, inputs] of [
    [G2_V2, "v2-valid.proof", "valid.proof", "public-inputs.bin"],
    [G3_V2, "g3-v2-valid.proof", "g3-valid.proof", "g3-public-inputs.bin"],
  ]) {
    const verifier = await openVerifier(shipped, circuit, keys[circuit]);
    assert.equal(verifier.verify(vector(valid), vector(inputs)), "valid", valid);
    assert.equal(verifier.verify(vector(earlier), vector(inputs)), "invalid", earlier);
  }
});

test("there is no verifier unless the bytes are the pinned compact key", async () => {
  const key = keys[G2];
  const changed = (at) => {
    const copy = Buffer.from(key);
    copy[at] ^= 1;
    return copy;
  };
  for (const [label, circuit, bytes] of [
    ["first byte", G2, changed(0)],
    ["stated SHA-256", G2, changed(8)],
    ["stated transcript digest", G2, changed(40)],
    ["a matrix", G2, changed(key.length >> 1)],
    ["last byte", G2, changed(key.length - 1)],
    ["one byte fewer", G2, key.subarray(0, key.length - 1)],
    ["one byte more", G2, Buffer.concat([key, Buffer.alloc(1)])],
    ["empty", G2, Buffer.alloc(0)],
    ["the other circuit's key", G2, keys[G3]],
    ["the other circuit's name", G3, key],
    ["the key of the issuer's other row", G2, keys[G2_V2]],
    ["the name of the issuer's other row", G2_V2, key],
    ["an unknown circuit", "00".repeat(32), key],
  ]) {
    await assert.rejects(openVerifier(shipped, circuit, bytes), undefined, label);
  }
  // A source that fails part of the way, as a decompression stream can.
  const failing = (async function* () {
    yield key.subarray(0, 1 << 20);
    throw new Error("stream failed");
  })();
  await assert.rejects(openVerifier(shipped, G2, failing), /stream failed/);
  // The shipped module cannot open a key without a pin at all.
  await assert.rejects(openForTests(shipped, G2, key, "sv_test_key_open_unpinned"));
});

test("after a trap the verifier gives no verdict and is not entered again", async () => {
  const { verifier, entries } = await openForTests(testBuild, G2, keys[G2]);
  const [proof, inputs] = [vector("valid.proof"), vector("public-inputs.bin")];
  assert.equal(verifier.verify(proof, inputs), "valid");
  assert.ok(verifier.memoryBytes > keys[G2].length);
  entries.sv_test_trap_on_next_verify();
  assert.throws(() => verifier.verify(proof, inputs), (error) => error instanceof VerifierFault && error.cause instanceof WebAssembly.RuntimeError);
  // Were the instance entered again it would trap again; the wrapper
  // refuses before that.
  for (const args of [[proof, inputs], [Buffer.alloc(0), Buffer.alloc(0)]]) {
    assert.throws(() => verifier.verify(...args), (error) => error instanceof VerifierFault && error.message === "the verifier was discarded");
  }
  // A new instance answers.
  assert.equal((await openVerifier(testBuild, G2, keys[G2])).verify(proof, inputs), "valid");
});

test("a key that cannot be read gives no verdict, then and afterwards", async () => {
  // Under its own hashes, so that it opens: the last matrix now ends
  // inside an integer.
  const broken = Buffer.from(keys[G2]);
  broken[broken.length - 1] |= 0x80;
  const { verifier } = await openForTests(testBuild, G2, broken, "sv_test_key_open_unpinned");
  const [proof, inputs] = [vector("valid.proof"), vector("public-inputs.bin")];
  assert.throws(() => verifier.verify(proof, inputs), (error) => error instanceof VerifierFault && error.cause.message === "the key could not be read");
  assert.throws(() => verifier.verify(proof, inputs), (error) => error instanceof VerifierFault && error.message === "the verifier was discarded");
});

test("a well-formed key with one coefficient changed rejects the valid proof", async () => {
  // Under its own hashes, and with the published key's transcript digest
  // still stated: only the matrix evaluations differ. The value table
  // follows the magic, the two digests, the head and two lengths.
  const other = Buffer.from(keys[G2]);
  other[8 + 64 + 4 + 33954 + 4 + 2 * 32] ^= 2;
  const { verifier } = await openForTests(testBuild, G2, other, "sv_test_key_open_unpinned");
  assert.equal(verifier.verify(vector("valid.proof"), vector("public-inputs.bin")), "invalid");
});

test("a request of another size or type never enters the module", async () => {
  const verifier = await openVerifier(shipped, G2, keys[G2]);
  const [proof, inputs] = [vector("valid.proof"), vector("public-inputs.bin")];
  const before = verifier.memoryBytes;
  assert.equal(verifier.verify(new Uint8Array(64 << 20), inputs), "invalid");
  assert.equal(verifier.verify(proof.subarray(1), inputs), "invalid");
  assert.equal(verifier.verify(proof, inputs.subarray(32)), "invalid");
  assert.throws(() => verifier.verify(proof.buffer, inputs), TypeError);
  assert.throws(() => verifier.verify(proof, new DataView(inputs.buffer)), TypeError);
  assert.equal(verifier.memoryBytes, before);
  assert.equal(verifier.verify(proof, inputs), "valid");
});
