// The runner distinguishes circuit rejections and executor failures.
// These stand-ins need no compiled circuit.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { circomCalculators, runCardCircom } from "./lib/circom.mjs";
import { ExecutorError } from "./lib/run.mjs";

const pick = ({ verdict, layer }) => ({ verdict, layer });

describe("runCardCircom", () => {
  // A stand-in witness generator for a size no circuit has, so a build in
  // CARD_PROOF_BUILD is never touched.
  const BITS = 1;
  const standIn = (error) => circomCalculators.set(BITS, { calculateWTNSBin: async () => Promise.reject(error) });

  it("a failed assertion is a reject by a constraint; an input that does not fit, at the ABI", async () => {
    standIn(new Error("Error: Assert Failed.\nError in template CardProof"));
    assert.deepEqual(pick(await runCardCircom(BITS, {})), { verdict: "reject", layer: "constraint" });
    standIn(new Error("Not enough values for input signal tbs\n"));
    assert.deepEqual(pick(await runCardCircom(BITS, {})), { verdict: "reject", layer: "abi" });
  });

  it("anything else, such as the wasm's out-of-bounds access, is an executor error, and the generator is loaded again next time", async () => {
    standIn(new Error("RuntimeError: memory access out of bounds"));
    await assert.rejects(runCardCircom(BITS, {}), ExecutorError);
    assert.equal(circomCalculators.has(BITS), false);
  });
});
