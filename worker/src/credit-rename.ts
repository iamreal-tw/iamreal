// Once, before launch (#1778): the official faces of the test site were
// listed with the credit 島民證明提供, which the maintainer renamed 島民證明.
// The face list's object rewrites the public file's `list` lines and then its
// own rows (faces.ts, `#renameOldCredit`): a relisting writes its line from the
// row, and a line whose credit is not the first one's makes the file unreadable
// (face-list.ts, `facesOfLines`). Only the credit changes, nothing else of any
// line. The production file was never written with the old credit, so there
// it does nothing. To be removed once the test site is checked.

export const OLD_CREDIT = "島民證明提供";
export const NEW_CREDIT = "島民證明";

const OLD_KEY = `"credit":${JSON.stringify(OLD_CREDIT)}`;
const NEW_KEY = `"credit":${JSON.stringify(NEW_CREDIT)}`;

/**
 * The public file with the credit of every `list` line that has OLD_CREDIT
 * changed to NEW_CREDIT, and how many lines changed; null when none has it.
 * Throws when a changed line would differ in more than its credit.
 */
export function renamedCredits(text: string): { text: string; lines: number } | null {
  let lines = 0;
  const out = text.split("\n").map((line) => {
    if (!line.includes(OLD_KEY)) return line;
    const before = JSON.parse(line) as Record<string, unknown>;
    if (before.action !== "list" || before.credit !== OLD_CREDIT) return line;
    const after = line.replace(OLD_KEY, NEW_KEY);
    if (JSON.stringify(JSON.parse(after)) !== JSON.stringify({ ...before, credit: NEW_CREDIT })) throw new Error("credit-rename: a line would change in more than its credit");
    lines++;
    return after;
  });
  return lines === 0 ? null : { text: out.join("\n"), lines };
}
