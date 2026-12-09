// Runs one set of inputs through a frozen Noir circuit (noir/) and reports
// accept / reject. tests/lib/circom.mjs runs the circom card proof.
//
// Both runners tell three outcomes apart: accept; reject, by a constraint
// (an assertion or an unsatisfied constraint while solving) or by the ABI
// (a value the circuit's inputs cannot hold); and an executor error, which
// says nothing about the circuit. An executor error is thrown as an
// ExecutorError, so a test that meets one fails instead of reading it as
// a reject.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { abi, Noir } from "@noir-lang/noir_js";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// Where the compiled circuits are. tests/counterfactual/ points this at a
// build with one check removed. The test data generators
// (verifier/testdata/ and cmd/iamreal-verify/testdata/make-proofs.mjs) set
// it to web/circuits/ before they import this file.
const NOIR_TARGET = process.env.CIRCUITS_TARGET ?? join(ROOT, "noir", "target");

const noirCircuits = new Map();

/** An error of the executor (noir_js, the circom witness generator), not a verdict of the circuit. */
export class ExecutorError extends Error {}

export const firstLine = (error) => String(error?.message ?? error).split("\n")[0];

// What noirc_abi's encoder says when a value does not fit the circuit's
// parameters (its messages, at @noir-lang/noirc_abi 1.0.0). Anything else it
// throws is a fault of the encoder.
const NOIR_ABI = /^(Expected argument `[^`]*`, but none was found|The value passed for parameter `[^`]*` (is invalid|does not match the specified type)|Numeric input `[^`]*` is not a safe integer)/;

/**
 * Reject or executor error, for what executeNoir caught: `stage` "abi" for
 * the encoder, "execute" for the ACVM. The ACVM's execution errors carry the
 * call stack of the failing assertion or constraint, as noir_js passes them on.
 */
export function classifyNoirError(stage, error) {
  const isError = error instanceof Error && !(error instanceof WebAssembly.RuntimeError);
  if (stage === "abi" && isError && NOIR_ABI.test(error.message)) return { verdict: "reject", layer: "abi" };
  if (stage === "execute" && isError && "callStack" in error && "rawAssertionPayload" in error) return { verdict: "reject", layer: "constraint" };
  return { verdict: "error" };
}

/** A compiled Noir circuit, ready for executeNoir. */
export function loadNoir(path) {
  const compiled = JSON.parse(readFileSync(path, "utf8"));
  return { abi: compiled.abi, noir: new Noir(compiled) };
}

/**
 * Executes a circuit of loadNoir. Returns { ok: true, verdict: "accept",
 * returnValue, witness } or { ok: false, verdict: "reject", layer:
 * "abi" | "constraint", error }; throws an ExecutorError otherwise.
 */
export async function executeNoir(circuit, inputs, encode = abi.abiEncode) {
  const failed = (stage, error) => {
    const c = classifyNoirError(stage, error);
    if (c.verdict === "error") throw new ExecutorError(`noir_js (${stage}): ${firstLine(error)}`, { cause: error });
    return { ok: false, ...c, error: firstLine(error) };
  };
  try {
    encode(circuit.abi, inputs);
  } catch (error) {
    return failed("abi", error);
  }
  try {
    const { returnValue, witness } = await circuit.noir.execute(inputs);
    return { ok: true, verdict: "accept", returnValue, witness };
  } catch (error) {
    return failed("execute", error);
  }
}

/** Executes the Noir circuit `name` of the target directory (executeNoir). */
export async function runNoir(name, inputs) {
  if (!noirCircuits.has(name)) noirCircuits.set(name, loadNoir(join(NOIR_TARGET, `${name}.json`)));
  return executeNoir(noirCircuits.get(name), inputs);
}
