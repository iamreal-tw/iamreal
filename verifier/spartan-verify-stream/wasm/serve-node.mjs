// node serve-node.mjs WASM COMPACT_KEY SHA256 PROOF_BYTES PUBLIC_INPUT_COUNT
// The request loop of spartan-verify, answered by the wasm build, for
// ../compare.py. Besides `valid` and `invalid` it can reply `fault`, after
// which it opens a new instance.
import { readFileSync } from "node:fs";
import { openVerifier, VerifierFault } from "./verifier.mjs";

const [wasmPath, keyPath, sha256, proofLength, inputCount] = process.argv.slice(2);
const module = await WebAssembly.compile(readFileSync(wasmPath));
const key = readFileSync(keyPath);
let verifier = await openVerifier(module, sha256, key);
let pending = Buffer.alloc(0);
process.stdout.write("ready\n");
for await (const chunk of process.stdin) {
  pending = Buffer.concat([pending, chunk]);
  for (;;) {
    if (pending.length < 8) break;
    const actualProof = pending.readUInt32BE(0);
    const actualCount = pending.readUInt32BE(4);
    const length = actualProof + actualCount * 32;
    if (pending.length < 8 + length) break;
    let reply = "invalid";
    if (actualProof === Number(proofLength) && actualCount === Number(inputCount)) {
      try {
        reply = verifier.verify(pending.subarray(8, 8 + actualProof), pending.subarray(8 + actualProof, 8 + length));
      } catch (error) {
        if (!(error instanceof VerifierFault)) throw error;
        reply = "fault";
        verifier = await openVerifier(module, sha256, key);
      }
    }
    pending = pending.subarray(8 + length);
    process.stdout.write(`${reply}\n`);
  }
}
if (pending.length !== 0) process.exit(1);
