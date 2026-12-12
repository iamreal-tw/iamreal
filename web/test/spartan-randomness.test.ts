import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { assertFreshProofRandomness } from "./e2e/spartan-randomness.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`../../spec/vectors/spartan-verify/${name}.proof`, import.meta.url));

for (const [issuer, prefix] of [["G2", ""], ["G3", "g3-"]] as const) {
  test(`${issuer} proof comparison rejects reuse of an individual late field`, () => {
    const first = fixture(`${prefix}valid`);
    const independent = fixture(`${prefix}independent`);
    assertFreshProofRandomness(first, independent);

    // Pinned bincode offsets. The final evaluation IPA's z_beta ends the proof.
    for (const [start, width, index] of [
      [10 + 2047 * 33, 33, 2047],
      [first.length - 32, 32, 2058],
    ] as const) {
      const reused = Buffer.from(independent);
      first.copy(reused, start, start, start + width);
      assert.throws(() => assertFreshProofRandomness(first, reused), {
        message: `randomized proof field ${index} repeated`,
      });
    }
  });
}
