// The scoped ID (spec/scoped-id.md): computed from the card's signature over
// the scope string, written as text, and its short ID.
import { bigintOfBytes, bytesOfBigint, concatBytes, sha256, wipe } from "./bytes.ts";
import { ALPHABET, decodeBase32Strict, encodeBase32 } from "./base32.ts";

const TAG = new TextEncoder().encode("iamreal/scoped-id/v2\0");
const LIMIT = 1n << 248n;

/** The caller verifies the signature over the scope string before deriving the ID. */
export async function scopedId(signature: Uint8Array): Promise<bigint> {
  if (signature.length !== 256) throw new Error("signature is not 256 bytes");
  const preimage = concatBytes(TAG, signature);
  try {
    return bigintOfBytes((await sha256(preimage)).subarray(0, 31));
  } finally {
    wipe(preimage);
  }
}

/** 32 bytes little-endian, base32: 52 characters. */
export function scopedIdText(id: bigint): string {
  if (id < 0n || id >= LIMIT) throw new Error("scoped ID outside 248 bits");
  return encodeBase32(bytesOfBigint(id, 32).reverse());
}

/** The strict parse: 52 characters, one spelling, below 2^248. */
export function parseScopedId(text: string): bigint | null {
  const le = decodeBase32Strict(text, 32);
  if (le === null) return null;
  const id = bigintOfBytes(le.slice().reverse());
  return id < LIMIT ? id : null;
}

/** The length of the short ID (spec/scoped-id.md). */
export const SHORT_ID_LENGTH = 10;

/** The first 10 characters of the scoped ID's text form: the card's page names the card by them. */
export function shortId(text: string): string {
  return text.slice(0, SHORT_ID_LENGTH);
}

/**
 * A short ID as typed in a URL (spec/scoped-id.md): read without regard to
 * case, with `O` read as `0` and `I` and `L` as `1`. After that it must be
 * exactly 10 characters of the alphabet; null otherwise. This leniency is
 * for URLs only, never for records.
 */
export function readShortIdInUrl(typed: string): string | null {
  if (typed.length !== SHORT_ID_LENGTH) return null;
  let out = "";
  for (const c of typed) {
    const upper = c >= "a" && c <= "z" ? c.toUpperCase() : c;
    const read = upper === "O" ? "0" : upper === "I" || upper === "L" ? "1" : upper;
    if (!ALPHABET.includes(read)) return null;
    out += read;
  }
  return out;
}
