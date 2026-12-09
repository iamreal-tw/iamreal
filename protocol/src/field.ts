// Field elements and the 32-byte form of a public input
// (spec/proof-verification.md).
import { bytesOfBigint } from "./bytes.ts";

export const P = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001n;
export const TOM256_SCALAR_MODULUS = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;

/** A Tom-256 public input: 32 bytes, big-endian. */
export function fieldBytes(x: bigint): Uint8Array {
  if (x < 0n || x >= TOM256_SCALAR_MODULUS) throw new Error("not a field element");
  return bytesOfBigint(x, 32);
}

/** The canonical hex form of a Tom-256 element in a record, or null. */
export function parseFieldHex(text: string): bigint | null {
  if (!/^[0-9a-f]{64}$/.test(text) || text.length !== 64) return null;
  const value = BigInt(`0x${text}`);
  return value < TOM256_SCALAR_MODULUS ? value : null;
}

/** Packs 31 bytes as b[0] + b[1]·256 + … + b[30]·256^30 (spec/scope.md). */
export function pack31(bytes: Uint8Array): bigint {
  if (bytes.length !== 31) throw new Error("not 31 bytes");
  let x = 0n;
  for (let i = 30; i >= 0; i--) x = (x << 8n) | BigInt(bytes[i]!);
  return x;
}
