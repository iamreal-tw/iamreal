// The checks before verifying a record's proof (spec/proof-verification.md).
import { asciiBytes, limbs } from "iamreal-protocol/bytes.ts";
import { currentTime, parseChallenge } from "iamreal-protocol/challenge.ts";
import { CIRCUITS, CIRCUIT_NAMES } from "iamreal-protocol/circuits.ts";
import { declarationCode } from "iamreal-protocol/declaration-code.ts";
import { fieldBytes, pack31, parseFieldHex } from "iamreal-protocol/field.ts";
import { type RecordFields, decodeProof } from "iamreal-protocol/record.ts";
import { parseScopedId } from "iamreal-protocol/scoped-id.ts";
import type { IssuerKey } from "./issuers.ts";
import type { VerificationTiming } from "./submit-timing.ts";
import type { ProofVerifier } from "./verify.ts";

/** Whether the proof verifies for the public inputs reconstructed from the record. */
export async function recordVerifies(fields: RecordFields, issuers: readonly IssuerKey[], verifier: ProofVerifier, timing?: VerificationTiming): Promise<boolean> {
  const circuit = CIRCUIT_NAMES.find((name) => CIRCUITS[name].verificationKeySha256 === fields.circuit);
  if (circuit === undefined) return false;
  const row = CIRCUITS[circuit];
  if (fields.issuer !== row.issuer) return false;
  const proof = decodeProof(fields.proof);
  if (proof === null || proof.length !== row.proofLength) return false;

  const key = issuers.find((k) => k.name === row.issuer);
  const root = parseFieldHex(fields.smtRoot);
  const date = parseChallenge(fields.challenge);
  const nullifier = parseScopedId(fields.scopedId);
  if (key === undefined || root === null || date === null || nullifier === null) return false;

  // The declaration code binds the proof to the challenge and the whole ordered account list.
  const code = await declarationCode(fields.scopeString, fields.accounts, fields.challenge);
  const inputs = [
    ...limbs(BigInt(`0x${key.modulus}`), 120, Math.ceil(key.bits / 120)),
    root,
    currentTime(date),
    nullifier,
    pack31(asciiBytes(fields.scopeString)),
    pack31(code),
  ];
  if (inputs.length !== row.publicInputCount) return false;
  return verifier.verify(circuit, proof, inputs.map(fieldBytes), timing, fields.challenge);
}
