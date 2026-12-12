import assert from "node:assert/strict";

// Pinned R1CSSNARK bincode layout, the same fields as the verifier's
// diagnostics in cmd/iamreal-verify/docs/proof-randomness.md.
function commitments(proof: Buffer): Buffer[] {
  let offset = 0;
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
  const present = () => {
    const [tag] = take(1);
    assert.ok(tag === 0 || tag === 1);
    return tag === 1;
  };
  assert.equal(present(), false, "shared commitment");
  assert.equal(present(), false, "precommitted commitment");
  const rows = vector(33);
  assert.equal(rows.length, 2048 * 33);
  const parts = Array.from({ length: rows.length / 33 }, (_, i) => rows.subarray(i * 33, (i + 1) * 33));
  assert.equal(take(8).readBigUInt64LE(), 0n, "shared variables");
  assert.equal(take(8).readBigUInt64LE(), 0n, "precommitted variables");
  assert.equal(take(8).readBigUInt64LE(), 1n << 21n, "rest variables");
  assert.equal(present(), false, "blind_vars must be None");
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
