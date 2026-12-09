// The values the comparison expects of the circom card proof are computed by
// tests/lib/circom.mjs. These tests hold that file to the specification's
// answers (spec/vectors/), which Go and Rust read too: the Poseidon x^7
// permutation and hashes, the revocation tree, and the v2 scoped ID.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { P256, poseidon7, poseidon7Permute, scopedIdV2 } from "./lib/circom.mjs";
import { ROOT } from "./lib/run.mjs";
import { Smt } from "./lib/smt.mjs";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const big = (x) => BigInt(x);

describe("Poseidon x^7 (spec/vectors/poseidon7.json)", () => {
  const vectors = read(join(ROOT, "..", "spec", "vectors", "poseidon7.json"));

  it("works in the field the vectors name", () => {
    assert.equal(big(vectors.field_modulus), P256);
  });

  it("gives every permutation's outputs", () => {
    for (const p of vectors.permutations) assert.deepEqual(poseidon7Permute(p.inputs.map(big)), p.outputs.map(big));
  });

  it("gives every hash", () => {
    for (const h of vectors.hashes) {
      const inputs = h.inputs.map(big);
      const out = inputs.length === 2 ? poseidon7.hash2(...inputs) : poseidon7.hash3(...inputs);
      assert.equal(out, big(h.hash), JSON.stringify(h.inputs));
    }
  });

  it("builds every revocation tree and its non-membership proofs", () => {
    for (const c of vectors.revocation_tree.cases) {
      const tree = new Smt(poseidon7.hash2, poseidon7.hash3);
      for (const s of c.serials) tree.insert(big(s));
      assert.equal(tree.root(), big(c.root), JSON.stringify(c.serials));
      for (const a of c.absent) {
        const proof = tree.proveAbsent(big(a.serial));
        const siblings = a.siblings.map(big);
        assert.deepEqual(proof.siblings, [...siblings, ...Array(128 - siblings.length).fill(0n)]);
        assert.deepEqual([proof.oldKey, proof.oldValue, proof.isOld0], [big(a.old_key), big(a.old_value), a.is_old0]);
      }
    }
  });
});

describe("the v2 scoped ID (spec/vectors/scoped-id.json)", () => {
  it("is the first 31 bytes of the tagged SHA-256 of every vector's signature", () => {
    const { computation } = read(join(ROOT, "..", "spec", "vectors", "scoped-id.json"));
    assert.ok(computation.length > 0);
    for (const c of computation) assert.equal(scopedIdV2(big("0x" + c.signature)), big(c.field_element), c.label);
  });

  it("has no value for a signature that does not fit 256 bytes", () => {
    assert.equal(scopedIdV2(1n << 2048n), null);
  });
});
