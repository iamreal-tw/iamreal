import assert from "node:assert/strict";
import { POINT_BYTES, readCardProofInstance } from "../fixtures/spartan-instance.mjs";

// Pinned R1CSSNARK bincode layout, the same fields as the verifier's
// diagnostics in cmd/iamreal-verify/docs/proof-randomness.md.
function commitments(proof: Buffer): Buffer[] {
  const { rows, offset: start } = readCardProofInstance(proof);
  let offset = start;
  const take = (bytes: number) => {
    assert.ok(offset + bytes <= proof.length);
    const out = proof.subarray(offset, offset + bytes);
    offset += bytes;
    return out;
  };
  const count = (bytes: number) => {
    const n = take(8).readBigUInt64LE();
    assert.ok(n <= BigInt(Math.floor((proof.length - offset) / bytes)));
    return Number(n);
  };
  const vector = (bytes: number) => take(count(bytes) * bytes);
  const parts = Array.from({ length: rows.length / POINT_BYTES }, (_, i) =>
    rows.subarray(i * POINT_BYTES, (i + 1) * POINT_BYTES));
  vector(32); // public values
  vector(32); // challenges
  const ipa = () => {
    parts.push(take(33), take(33)); // delta and beta commitments
    vector(32); // z_vec
    take(32); // z_delta
    parts.push(take(32)); // z_beta
  };
  const sumcheck = () => {
    const rounds = count(8);
    for (let i = 0; i < rounds; i++) vector(32);
    ipa();
    parts.push(take(33)); // the mask-vector commitment
    vector(32);
    take(32);
  };
  sumcheck(); // outer
  take(3 * 32); // claims_outer
  sumcheck(); // inner
  take(32); // eval_W
  ipa(); // evaluation argument
  assert.equal(offset, proof.length);
  return parts;
}

export function assertFreshProofRandomness(first: Buffer, second: Buffer): void {
  const a = commitments(first);
  const b = commitments(second);
  assert.equal(a.length, b.length);
  for (const [i, value] of a.entries()) assert.ok(!value.equals(b[i]!), `randomized proof field ${i} repeated`);
}
