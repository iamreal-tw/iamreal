// The permit to choose a face (#900, 許可; README.md, "選卡面"): what a card
// proof's answer gives the device, which sends it back to
// `POST /api/v1/card-face`. It chooses a face and does nothing else: it
// writes no record, and changes no account and no date (ADR-0006 is about
// records).
//
// There are two kinds, and an environment gives and takes one of them: the
// signed one when it has the key (the secret `FACE_PERMIT_KEY`), the unsigned
// one when it has none. Neither is taken where the other is given.
//
// A signed permit is five parts with a `.` between them, of `0-9a-f.` alone:
//
//   2.<seq>.<issued>.<expires>.<mac>
//
// `2` is the version. `seq` is the `seq` of the record the card proof wrote,
// the card's last record at that moment: it says which card, as a record is
// one card's. `issued` and `expires` are moments in seconds since the epoch.
// Each number is in decimal with no leading zero, so a permit has one
// spelling. `mac` is the HMAC-SHA-256, in lowercase hex, under the key, of
// these lines, each ended by a line feed:
//
//   iamreal face permit 2
//   log <test or production>
//   scope <the record's scope string>
//   card <the record's scoped ID>
//   seq <seq>
//   record <the record hash of that record>
//   issued <issued>
//   expires <expires>
//
// The first line is what the key is used for and the version; no value has
// a line feed in it, so no two sets of values give the same lines. The back
// end reads the scope, the card and the record hash from what it keeps of
// the card's last record (proof-log.ts, `permit_records`), never from the
// request. It keeps nothing of a signed permit itself. One is
// taken while its HMAC verifies under the key the environment has now, its
// moment has not come, and its card's last record is still that one
// (proof-log.ts, `chooseFace`). So another key ends every permit, and so
// does the card's next record.
//
// An unsigned permit is the moment it expires, in seconds since the epoch, a
// `.`, and 32 random bytes in lowercase hex. The moment is in it so that an
// expired permit is told from one never issued after its row is deleted,
// without keeping anything of it longer; the random bytes are what makes it
// the holder's. The proof log's object keeps the SHA-256 of one, its card
// and the moment, and nothing else of it (proof-log.ts, `face_permits`).
import { bytesOfHex, hexOf } from "iamreal-protocol/bytes.ts";
import { type Day, startOfTaiwanDay } from "iamreal-protocol/date.ts";
import type { ProofLogKind } from "./settings.ts";
import { RECENT_DAYS } from "./views.ts";

/** How long an unsigned permit can be used: 30 minutes. */
export const FACE_PERMIT_LIFETIME_MS = 30 * 60 * 1000;

/**
 * How long after it was issued a signed permit chooses a political face
 * (#900, 定了的, 3): as long as an unsigned permit lasts, so that such a
 * face is chosen with the card there, as every face was before permits
 * were signed.
 */
export const POLITICAL_FACE_PERMIT_AGE_MS = FACE_PERMIT_LIFETIME_MS;

/** The name of the secret that holds the key. */
export const FACE_PERMIT_KEY_SETTING = "FACE_PERMIT_KEY";

/** The key as the secret holds it: 32 bytes in lowercase hex. */
const KEY = /^[0-9a-f]{64}$/;

/**
 * The key of the environment, or null when it has none: the secret is not
 * set, or is the empty string. Throws for any other value that is not 64
 * lowercase hex digits: the environment then serves nothing (settings.ts),
 * rather than give permits of the other kind unnoticed. The text names the
 * setting, never its value.
 */
export function facePermitKeyOf(env: object): string | null {
  const key: unknown = (env as Record<string, unknown>)[FACE_PERMIT_KEY_SETTING];
  if (key === undefined || key === "") return null;
  if (typeof key !== "string" || !KEY.test(key)) throw new Error(`${FACE_PERMIT_KEY_SETTING} is not 64 lowercase hex digits`);
  return key;
}

const UNSIGNED = /^([1-9][0-9]{0,11})\.[0-9a-f]{64}$/;
const SIGNED = /^2\.([1-9][0-9]{0,14})\.([1-9][0-9]{0,11})\.([1-9][0-9]{0,11})\.([0-9a-f]{64})$/;

/** A permit as it is made: the text the device gets and when it expires, in milliseconds since the epoch; for an unsigned one its SHA-256, which the object keeps, and for a signed one null. */
export interface FacePermit {
  readonly permit: string;
  readonly sha256: string | null;
  readonly expiresMs: number;
}

/** A new unsigned permit that expires `FACE_PERMIT_LIFETIME_MS` after `nowMs`, rounded up to the second. */
export async function newFacePermit(nowMs: number): Promise<FacePermit> {
  const seconds = Math.ceil((nowMs + FACE_PERMIT_LIFETIME_MS) / 1000);
  const permit = `${seconds}.${hexOf(crypto.getRandomValues(new Uint8Array(32)))}`;
  return { permit, sha256: await facePermitSha256(permit), expiresMs: seconds * 1000 };
}

/** The moment a text in the format of an unsigned permit says it expires, in milliseconds since the epoch; null for any other text. */
export function facePermitExpiresMs(text: string): number | null {
  const m = UNSIGNED.exec(text);
  return m === null ? null : Number(m[1]) * 1000;
}

/** The SHA-256 of an unsigned permit, as the object keeps it: 64 lowercase hex digits. */
export async function facePermitSha256(permit: string): Promise<string> {
  return hexOf(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(permit))));
}

/** What a signed permit is signed over: its own `seq`, `issued` and `expires`, and what the back end reads of the record of that `seq`. */
export interface SignedOver {
  readonly log: ProofLogKind;
  readonly scopeString: string;
  readonly scopedId: string;
  readonly seq: number;
  readonly recordHash: string;
  /** Seconds since the epoch. */
  readonly issued: number;
  /** Seconds since the epoch. */
  readonly expires: number;
}

/** What a text in the format of a signed permit says: nothing of it is checked yet. */
export interface SignedPermit {
  readonly seq: number;
  readonly issued: number;
  readonly expires: number;
  /** 64 lowercase hex digits. */
  readonly mac: string;
}

/** The parts of a text in the format of a signed permit; null for any other text. */
export function readSignedFacePermit(text: string): SignedPermit | null {
  const m = SIGNED.exec(text);
  return m === null ? null : { seq: Number(m[1]), issued: Number(m[2]), expires: Number(m[3]), mac: m[4]! };
}

/**
 * The moment a signed permit for a record of this date expires, in seconds
 * since the epoch: the first moment, in Taiwan, of the date on which the
 * card's page begins to say that its last card proof is more than three
 * months old (pages/proof.ts, `overThreeMonths`), should the card write no
 * record until then.
 */
export function signedPermitExpires(recordDate: Day): number {
  return startOfTaiwanDay(recordDate + RECENT_DAYS + 1) / 1000;
}

const signedLines = (o: SignedOver): Uint8Array =>
  new TextEncoder().encode(`iamreal face permit 2\nlog ${o.log}\nscope ${o.scopeString}\ncard ${o.scopedId}\nseq ${o.seq}\nrecord ${o.recordHash}\nissued ${o.issued}\nexpires ${o.expires}\n`);

const hmacKey = (key: string, use: "sign" | "verify"): Promise<CryptoKey> => crypto.subtle.importKey("raw", bytesOfHex(key), { name: "HMAC", hash: "SHA-256" }, false, [use]);

/** A signed permit over `over`, under `key` (`facePermitKeyOf`). */
export async function signFacePermit(key: string, over: SignedOver): Promise<FacePermit> {
  const mac = hexOf(new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(key, "sign"), signedLines(over))));
  return { permit: `2.${over.seq}.${over.issued}.${over.expires}.${mac}`, sha256: null, expiresMs: over.expires * 1000 };
}

/** Whether `mac`, 64 lowercase hex digits, is the HMAC of `over` under `key`. The comparison is the runtime's, in constant time. */
export async function signedFacePermitVerifies(key: string, over: SignedOver, mac: string): Promise<boolean> {
  return crypto.subtle.verify("HMAC", await hmacKey(key, "verify"), bytesOfHex(mac), signedLines(over));
}
