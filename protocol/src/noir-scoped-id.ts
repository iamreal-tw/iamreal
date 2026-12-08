// The active Noir circuit and its records (spec/scoped-id.md, "Noir records").
import { bigintOfBytes, bytesOfBigint } from "./bytes.ts";
import { decodeBase32Strict, encodeBase32 } from "./base32.ts";
import { P } from "./field.ts";

/** 32 bytes little-endian, base32: 52 characters. */
export function scopedIdText(id: bigint): string {
  if (id < 0n || id >= P) throw new Error("not a field element");
  return encodeBase32(bytesOfBigint(id, 32).reverse());
}

/** The strict parse: 52 characters, one spelling, below the field modulus. */
export function parseScopedId(text: string): bigint | null {
  const le = decodeBase32Strict(text, 32);
  if (le === null) return null;
  const id = bigintOfBytes(le.slice().reverse());
  return id < P ? id : null;
}
