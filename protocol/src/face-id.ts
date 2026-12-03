// The format of a face ID (spec/scope.md, "Face ID"): the code a card face
// is listed by.

/** The longest face ID. */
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
