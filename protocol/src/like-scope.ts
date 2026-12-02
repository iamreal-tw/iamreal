// Like scope strings (spec/scope.md, "Like scopes"; ADR-0042): one scope for
// each card face. A card's scoped ID there is unrelated to its scoped ID in
// the public proof log and in the like scope of any other face. No proof
// log accepts a like scope string (scope.ts).

/** Whose likes a like log holds: the production site's or a test site's. */
export type LikeLog = "production" | "test";

/** The name a like scope string starts with, for each kind of like log. */
const NAMES: Readonly<Record<LikeLog, string>> = Object.freeze({ production: "iamreal", test: "iamreal-test" });

/** The longest face ID: with it, a test like scope string is exactly 31 bytes. */
export const MAX_FACE_ID_LENGTH = 11;

const isLetterOrDigit = (c: number): boolean => (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39);

/** True if `face` is a face ID: 1 to 11 characters of a-z, 0-9, "-", the first and the last a letter or a digit. */
export function isFaceId(face: string): boolean {
  if (face.length < 1 || face.length > MAX_FACE_ID_LENGTH) return false;
  for (let i = 0; i < face.length; i++) {
    const c = face.charCodeAt(i);
    if (!isLetterOrDigit(c) && c !== 0x2d) return false;
  }
  return isLetterOrDigit(face.charCodeAt(0)) && isLetterOrDigit(face.charCodeAt(face.length - 1));
}

/** The like scope string a card signs for the face `face` in `likeLog`: 31 bytes. Throws if `face` is not a face ID. */
export function likeScopeOf(likeLog: LikeLog, face: string): string {
  if (!isFaceId(face)) throw new Error("not a face ID");
  return `${NAMES[likeLog]}:like-${face}:0`.padEnd(31, "_");
}

/** The face ID of `scopeString` if it is a like scope string of `likeLog`, in its exact spelling; null otherwise. */
export function likeScopeFace(likeLog: LikeLog, scopeString: string): string | null {
  const prefix = `${NAMES[likeLog]}:like-`;
  if (!scopeString.startsWith(prefix)) return null;
  const end = scopeString.indexOf(":", prefix.length);
  if (end < 0) return null;
  const face = scopeString.slice(prefix.length, end);
  return isFaceId(face) && likeScopeOf(likeLog, face) === scopeString ? face : null;
}
