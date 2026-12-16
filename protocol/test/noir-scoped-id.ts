// The frozen Noir circuit's record format (spec/scoped-id.md, "Noir records").
import { decodeBase32Strict, encodeBase32 } from "../src/base32.ts";
import { bigintOfBytes, bytesOfBigint } from "../src/bytes.ts";

const BN254_SCALAR_MODULUS = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001n;

/** 32 bytes little-endian, base32: 52 characters. */
export function scopedIdText(id: bigint): string {
  if (id < 0n || id >= BN254_SCALAR_MODULUS) throw new Error("not a field element");
  return encodeBase32(bytesOfBigint(id, 32).reverse());
}

/** The strict parse: 52 characters, one spelling, below the field modulus. */
export function parseScopedId(text: string): bigint | null {
  const le = decodeBase32Strict(text, 32);
  if (le === null) return null;
  const id = bigintOfBytes(le.slice().reverse());
  return id < BN254_SCALAR_MODULUS ? id : null;
}
