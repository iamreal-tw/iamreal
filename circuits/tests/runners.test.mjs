// The runners tell accept, reject (a constraint, or an input the circuit
// cannot hold) and executor errors apart (tests/lib/run.mjs). These use
// stand-ins for the executors, so they need no compiled circuit.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { circomCalculators, runCardCircom } from "./lib/circom.mjs";
import { executeNoir, ExecutorError } from "./lib/run.mjs";

const pick = ({ verdict, layer }) => ({ verdict, layer });
const accepting = { execute: async () => ({ returnValue: 1, witness: 2 }) };
const encodes = () => {};
const throws = (error) => () => {
  throw error;
};
/** What the ACVM throws when an assertion or a constraint fails. */
function executionError(message) {
  return Object.assign(new Error(message), { callStack: [], rawAssertionPayload: undefined });
}

describe("executeNoir", () => {
  it("accepts", async () => {
    assert.deepEqual(pick(await executeNoir({ noir: accepting }, {}, encodes)), { verdict: "accept", layer: undefined });
  });

  it("a value the encoder says does not fit is a reject at the ABI", async () => {
    for (const message of [
      "Expected argument `scope`, but none was found",
      "The value passed for parameter `scope[0]` is invalid:",
      "The value passed for parameter `tbs` does not match the specified type:",
      "Numeric input `x` is not a safe integer (its magnitude exceeds 2^53 - 1)",
    ]) {
      assert.deepEqual(pick(await executeNoir({ noir: accepting }, {}, throws(new Error(message)))), { verdict: "reject", layer: "abi" }, message);
    }
  });

  it("a fault of the encoder is an executor error", async () => {
    for (const error of [new WebAssembly.RuntimeError("unreachable"), new Error("recursion limit exceeded"), "not an Error"]) {
      await assert.rejects(executeNoir({ noir: accepting }, {}, throws(error)), ExecutorError);
    }
  });

  it("an execution error of the ACVM is a reject by a constraint; any other error is the executor's", async () => {
    const failing = (error) => ({ execute: async () => Promise.reject(error) });
    assert.deepEqual(pick(await executeNoir({ noir: failing(executionError("Cannot satisfy constraint")) }, {}, encodes)),
      { verdict: "reject", layer: "constraint" });
    await assert.rejects(executeNoir({ noir: failing(new Error("Circuit execution failed: out of memory")) }, {}, encodes), ExecutorError);
    await assert.rejects(executeNoir({ noir: failing(new WebAssembly.RuntimeError("unreachable")) }, {}, encodes), ExecutorError);
  });
});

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
