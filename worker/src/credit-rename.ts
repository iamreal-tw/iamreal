// Once, before launch (#1778): the official faces of the test site were
// listed with the credit 島民證明提供, which the maintainer renamed 島民證明.
// The face list's object rewrites the public file's `list` lines and then its
// own rows (faces.ts, `#renameOldCredit`): a relisting writes its line from the
// row, and a line whose credit is not the first one's makes the file unreadable
// (face-list.ts, `facesOfLines`). Only the credit changes, nothing else of any
// line. The production file was never written with the old credit, so there
// it does nothing. To be removed once the test site is checked.
import { FACES_CACHE, FACES_KEY, FACES_TYPE } from "./face-list.ts";

export const OLD_CREDIT = "島民證明提供";
export const NEW_CREDIT = "島民證明";

const OLD_KEY = `"credit":${JSON.stringify(OLD_CREDIT)}`;
const NEW_KEY = `"credit":${JSON.stringify(NEW_CREDIT)}`;

/**
 * The public file with the credit of every `list` line that has OLD_CREDIT
 * changed to NEW_CREDIT; null when none has it. Throws when a changed line
 * would differ in more than its credit.
 */
export function renamedCredits(text: string): string | null {
  let changed = false;
  const out = text.split("\n").map((line) => {
    if (!line.includes(OLD_KEY)) return line;
    const before = JSON.parse(line) as Record<string, unknown>;
    if (before.action !== "list" || before.credit !== OLD_CREDIT) return line;
    const after = line.replace(OLD_KEY, NEW_KEY);
    if (JSON.stringify(JSON.parse(after)) !== JSON.stringify({ ...before, credit: NEW_CREDIT })) throw new Error("credit-rename: a line would change in more than its credit");
    changed = true;
    return after;
  });
  return changed ? out.join("\n") : null;
}

/**
 * The part of the data bucket this needs. The object gives it with every
 * answer in time or an error (append-line.ts, `inTime`); a put whose `onlyIf`
 * does not hold answers null.
 */
export interface FaceFile {
  get(key: string): Promise<{ readonly etag: string; text(): Promise<string> } | null>;
  put(key: string, value: string, options: { httpMetadata: { cacheControl: string; contentType: string }; onlyIf: { etagMatches: string } }): Promise<unknown>;
}

/**
 * Whether the public file has the new credit, written now or before. `check`
 * is given the file as it is to be, and throws when the rows would not match
 * it; then nothing is written. The file is written only over the one that was
 * read. A write whose answer does not come may have been done all the same,
 * so the file is read again, as append-line.ts does.
 */
export async function renameInFile(bucket: FaceFile, check: (text: string) => void): Promise<boolean> {
  const file = await bucket.get(FACES_KEY);
  if (file === null) return false;
  const original = await file.text();
  const renamed = renamedCredits(original);
  check(renamed ?? original);
  if (renamed === null) return true;
  try {
    const written = await bucket.put(FACES_KEY, renamed, { httpMetadata: { cacheControl: FACES_CACHE, contentType: FACES_TYPE }, onlyIf: { etagMatches: file.etag } });
    return written !== null;
  } catch {
    try {
      const again = await bucket.get(FACES_KEY);
      return again !== null && (await again.text()) === renamed;
    } catch {
      return false;
    }
  }
}
