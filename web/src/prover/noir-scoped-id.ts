// The scoped ID returned by the current Noir circuit (spec/scoped-id.md, "Noir records").
import { bigintOfBytes, limbs } from "iamreal-protocol/bytes.ts";

/** Poseidon2 of two field elements, as Barretenberg computes it. */
export type Hash2 = (a: bigint, b: bigint) => Promise<bigint>;

/** The 18 limbs of 120 bits of a 256-byte signature, least significant first. */
export function signatureLimbs(signature: Uint8Array): bigint[] {
  if (signature.length !== 256) throw new Error("signature is not 256 bytes");
  return limbs(bigintOfBytes(signature), 120, 18);
}

/**
 * state = 0; for each limb: state = Poseidon2(state, limb). The signature
 * must already be checked to be below the card's modulus (the circuit
 * requires it; a larger one gives no proof).
 */
export async function scopedId(signature: Uint8Array, hash2: Hash2): Promise<bigint> {
  let state = 0n;
  for (const limb of signatureLimbs(signature)) state = await hash2(state, limb);
  return state;
}
