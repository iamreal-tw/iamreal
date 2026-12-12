import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readCardProofInstance } from "./fixtures/spartan-instance.mjs";

for (const [bits, file] of [[2048, "valid.proof"], [4096, "g3-valid.proof"]] as const) {
  test(`rs${bits} proof reports which U field differs`, () => {
    const proof = readFileSync(new URL(`../../spec/vectors/spartan-verify/${file}`, import.meta.url));
    assert.doesNotThrow(() => readCardProofInstance(proof));
    const sizes = 10 + 2048 * 33;
    for (const [offset, field] of [
      [sizes, "num_shared"],
      [sizes + 8, "num_precommitted"],
      [sizes + 16, "num_rest"],
      [sizes + 24, "blind_vars"],
    ] as const) {
      const changed = Buffer.from(proof);
      changed[offset] = changed[offset]! ^ 1;
      assert.throws(() => readCardProofInstance(changed), new RegExp(`U\\.${field}`));
    }
  });
}
