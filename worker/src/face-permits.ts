// The permit to choose a face (#687, 定了的 3; README.md, "選卡面"): what a
// card proof's answer gives the device, which it holds in memory and sends
// back to `POST /api/v1/card-face`. The card had to be there for it, so a
// face is chosen only with the card there, as every record is (ADR-0006).
//
// A permit is the moment it expires, in seconds since the epoch, a `.`, and
// 32 random bytes in lowercase hex. The moment is in it so that an expired
// permit is told from one never issued after its row is deleted, without
// keeping anything of it longer; the random bytes are what makes it the
// holder's. The proof log's object keeps the SHA-256 of a permit, its card
// and the moment, and nothing else of it (proof-log.ts, `face_permits`).
import { hexOf } from "iamreal-protocol/bytes.ts";

/** How long a permit can be used: 30 minutes. */
export const FACE_PERMIT_LIFETIME_MS = 30 * 60 * 1000;

const PERMIT = /^([1-9][0-9]{0,11})\.[0-9a-f]{64}$/;

/** A permit as it is made: the text the device gets, its SHA-256 and when it expires, in milliseconds since the epoch. */
export interface FacePermit {
  readonly permit: string;
  readonly sha256: string;
  readonly expiresMs: number;
}

/** A new permit that expires `FACE_PERMIT_LIFETIME_MS` after `nowMs`, rounded up to the second. */
export async function newFacePermit(nowMs: number): Promise<FacePermit> {
  const seconds = Math.ceil((nowMs + FACE_PERMIT_LIFETIME_MS) / 1000);
  const permit = `${seconds}.${hexOf(crypto.getRandomValues(new Uint8Array(32)))}`;
  return { permit, sha256: await facePermitSha256(permit), expiresMs: seconds * 1000 };
}

/** The moment a text in the format of a permit says it expires, in milliseconds since the epoch; null for any other text. */
export function facePermitExpiresMs(text: string): number | null {
  const m = PERMIT.exec(text);
  return m === null ? null : Number(m[1]) * 1000;
}

/** The SHA-256 of a permit, as the object keeps it: 64 lowercase hex digits. */
export async function facePermitSha256(permit: string): Promise<string> {
  return hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(permit))));
}
