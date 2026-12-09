// Runs one set of inputs through a frozen Noir circuit (noir/) and reports
// accept / reject. tests/lib/circom.mjs runs the circom card proof.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Noir } from "@noir-lang/noir_js";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// Where the compiled circuits are. tests/counterfactual/ points this at a
// build with one check removed. The test data generators
// (verifier/testdata/ and cmd/iamreal-verify/testdata/make-proofs.mjs) set
// it to web/circuits/ before they import this file.
const NOIR_TARGET = process.env.CIRCUITS_TARGET ?? join(ROOT, "noir", "target");

const noirCircuits = new Map();

/** Executes the Noir circuit `name`. Returns { ok, returnValue } or { ok: false, error }. */
export async function runNoir(name, inputs) {
  if (!noirCircuits.has(name)) {
    const compiled = JSON.parse(readFileSync(join(NOIR_TARGET, `${name}.json`), "utf8"));
    noirCircuits.set(name, new Noir(compiled));
  }
  try {
    const { returnValue, witness } = await noirCircuits.get(name).execute(inputs);
    return { ok: true, returnValue, witness };
  } catch (error) {
    return { ok: false, error: String(error.message ?? error).split("\n")[0] };
  }
}
