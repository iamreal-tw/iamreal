// Circom's inputs and the public inputs the device expects the proof to
// carry (spec/circuit-inputs.md).
import { bigintOfBytes, limbs } from "iamreal-protocol/bytes.ts";
import type { CardCertificate } from "../certificate.ts";
import { MAX_TBS_LEN } from "../certificate.ts";
import type { AbsenceProof } from "../crl/tree.ts";
import { CIRCUIT_OF_BITS, type CircuitName } from "../issuers.ts";
import { pack31 } from "iamreal-protocol/field.ts";


export interface ProofInputs {
  cert: CardCertificate;
  tree: AbsenceProof;
  currentTime: bigint;
  scope: Uint8Array;
  scopeSignature: Uint8Array;
  scopedId: bigint;
  declarationCode: Uint8Array;
  declarationCodeSignature: Uint8Array;
}

export function circuitOf(cert: CardCertificate): CircuitName {
  return CIRCUIT_OF_BITS[cert.issuer.bits].circuit;
}

/** The input map for the pinned circom witness calculator. */
export function circuitInputs(p: ProofInputs): Record<string, unknown> {
  const { cert, tree } = p;
  const k = CIRCUIT_OF_BITS[cert.issuer.bits].limbs;
  if (cert.tbs.length > MAX_TBS_LEN) throw new Error("TBS too long");
  const tbs = new Uint8Array(MAX_TBS_LEN);
  tbs.set(cert.tbs);
  const tbsArray = Array.from(tbs);
  tbs.fill(0);
  return {
    issuer_modulus: limbs(cert.issuer.modulus, 120, k).map(String),
    smt_root: String(tree.root),
    current_time: String(p.currentTime),
    nullifier: String(p.scopedId),
    scope_packed: String(pack31(p.scope)),
    declaration_code_packed: String(pack31(p.declarationCode)),
    serial: String(cert.serial),
    smt_is_old0: Number(tree.isOld0),
    smt_old_key: String(tree.oldKey),
    smt_old_value: String(tree.oldValue),
    smt_siblings: tree.siblings.map(String),
    tbs: tbsArray,
    issuer_signature: limbs(bigintOfBytes(cert.issuerSignature), 120, k).map(String),
    scope_signature: limbs(bigintOfBytes(p.scopeSignature), 120, 18).map(String),
    declaration_code_signature: limbs(bigintOfBytes(p.declarationCodeSignature), 120, 18).map(String),
  };
}

/**
 * Once the proof is made (or not): the arrays of the input map are
 * overwritten, numbers with 0 and strings with "0", so that the map no
 * longer holds the certificate's bytes or the signatures' limbs. The strings
 * themselves cannot be zeroed in JavaScript; they are only no longer
 * referenced from here. What the proof engine copied is not reached
 * (README, "已知的限制").
 */
export function wipeInputs(inputs: Record<string, unknown>): void {
  for (const [name, v] of Object.entries(inputs)) {
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) v[i] = typeof v[i] === "number" ? 0 : "0";
    } else {
      inputs[name] = 0;
    }
  }
}

/**
 * The public inputs, in the circuit's order, rebuilt by the device from what
 * it holds: issuer_modulus limbs, smt_root, current_time, nullifier (the
 * scoped ID), scope_packed, declaration_code_packed.
 */
export function expectedPublicInputs(cert: CardCertificate, smtRoot: bigint, currentTime: bigint, scopedId: bigint, scope: Uint8Array, declarationCode: Uint8Array): bigint[] {
  const k = CIRCUIT_OF_BITS[cert.issuer.bits].limbs;
  return [...limbs(cert.issuer.modulus, 120, k), smtRoot, currentTime, scopedId, pack31(scope), pack31(declarationCode)];
}
