// Verifying a record (spec/record.md, "Verifying a record"): the circuit
// its `circuit` and `issuer` name, and every public input rebuilt from its
// own fields
// (spec/proof-verification.md, "Public inputs"). None is taken from anything
// that came with the proof. The proof itself is then the proof verifier's
// (src/verify.ts).
import { asciiBytes, limbs } from "iamreal-protocol/bytes.ts";
import { currentTime, parseChallenge } from "iamreal-protocol/challenge.ts";
import { declarationCode } from "iamreal-protocol/declaration-code.ts";
import { TOM_P, pack31, tomFieldBytes } from "iamreal-protocol/field.ts";
import { type RecordFields, registeredProof } from "iamreal-protocol/record.ts";
import { parseScopedId } from "iamreal-protocol/scoped-id.ts";
import { CIRCOM_CIRCUITS, CIRCOM_CIRCUIT_NAMES, type CircomCircuitName } from "iamreal-protocol/proof-format.ts";
import type { IssuerKey } from "./issuers.ts";
import type { ProofVerifier } from "./verify.ts";

/** The public inputs of a circuit after the limbs of the issuer key's modulus: `smt_root`, `current_time`, `nullifier`, `scope_packed`, `declaration_code_packed`. */
const INPUTS_AFTER_MODULUS = 5;

/**
 * The circuit of a record and its public inputs, in the circuit's order,
 * each 32 bytes big-endian; or null if the record names no accepted circuit,
 * a circuit that is not its issuer's, or an issuer the build has no key for.
 * `fields` are in their formats (protocol/, fieldsProblem); `issuers` are
 * the issuer keys of the build.
 */
export async function publicInputsOf(fields: RecordFields, issuers: readonly IssuerKey[]): Promise<{ circuit: CircomCircuitName; inputs: Uint8Array[] } | null> {
  const circuit = CIRCOM_CIRCUIT_NAMES.find((name) => CIRCOM_CIRCUITS[name].verificationKeySha256 === fields.circuit);
  if (circuit === undefined) return null;
  const selected = CIRCOM_CIRCUITS[circuit];
  if (selected.issuer !== fields.issuer) return null;
  const key = issuers.find((k) => k.name === fields.issuer);
  if (key === undefined) return null;
  const date = parseChallenge(fields.challenge);
  const nullifier = parseScopedId(fields.scopedId);
  if (date === null || nullifier === null || !/^[0-9a-f]{64}$/.test(fields.smtRoot)) return null;
  const root = BigInt(`0x${fields.smtRoot}`);
  if (root >= TOM_P) return null;
  // The last public input is the declaration code, the 31 bytes the card signed as its second message. It is from the
  // record's whole list and its challenge: neither is a public input of its own.
  const code = await declarationCode(fields.scopeString, fields.accounts, fields.challenge);
  const inputs = [...limbs(BigInt(`0x${key.modulus}`), 120, selected.publicInputCount - INPUTS_AFTER_MODULUS), root, currentTime(date), nullifier, pack31(asciiBytes(fields.scopeString)), pack31(code)];
  if (inputs.length !== selected.publicInputCount) return null;
  return { circuit, inputs: inputs.map(tomFieldBytes) };
}

/**
 * Whether the record verifies: check 1 of the record rules. False for a
 * record whose circuit is not accepted or not its issuer's, and for a proof
 * the verifier does not accept. Rejects when the verifier itself could not
 * run (src/verify.ts): that is no verdict, and the record must not be
 * written.
 */
export async function recordVerifies(fields: RecordFields, issuers: readonly IssuerKey[], verifier: ProofVerifier): Promise<boolean> {
  const statement = await publicInputsOf(fields, issuers);
  if (statement === null) return false;
  const proof = registeredProof(fields, [CIRCOM_CIRCUITS[statement.circuit]]);
  return proof !== null && verifier.verify(statement.circuit, proof, statement.inputs);
}
