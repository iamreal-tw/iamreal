// What of a feedback's text can be seen (ADR-0041, "內文只留可見的字元";
// docs/api/feedback.md, "Characters that are taken out"). A text can carry
// characters that show as nothing and that a language model reads all the
// same: a maintainer who read the feedback in the admin would hand an AI
// tool words they never saw. So what a maintainer sees and what a model is
// given are the same string, by one function: as a feedback is received
// (feedback.ts), and as one that was kept before that is read again
// (admin/feedback-store.ts, scripts/feedback.ts).
//
// No Workers types here: the script reads this file with Node.

/**
 * One character that is taken out, by its Unicode properties:
 *
 *   \p{C}   not a character to be seen: control (Cc), format (Cf: zero width
 *           ones, the controls of bidirectional text, the tags), surrogates
 *           without their other half (Cs), private use (Co), not assigned
 *           (Cn), as the engine's Unicode has them; but for the line feed and
 *           the tab;
 *   \p{DI}  ignored when drawn (Default_Ignorable_Code_Point), whatever its
 *           category: the variation selectors above all, any bytes can be
 *           written in, and the fillers of Hangul;
 *   and three that are drawn blank though no property says so: the braille
 *           pattern of no dots, the null notehead, the Khitan filler.
 */
const UNSEEN = /[^\P{C}\n\t]|\p{DI}|[\u2800\u{1d159}\u{16fe4}]/gu;

/** Whatever ends a line, as one line feed. */
const LINE_END = /\r\n?|[\v\f\u0085\u2028\u2029]/gu;

/** A space of another width, or that does not break: a plain one, but for the full width one of Chinese. */
const OTHER_SPACE = /(?![ \u3000])\p{Zs}/gu;

/**
 * `text` with only the characters that can be seen, and its white space. A
 * line's end is a line feed, however it was written. An emoji joined of
 * others by zero width joiners falls apart into those (a family is its people),
 * and one that asked to be drawn in colour may be drawn as a sign.
 */
export const visibleText = (text: string): string => text.replace(LINE_END, "\n").replace(OTHER_SPACE, " ").replace(UNSEEN, "");

/** `JSON.parse`'s reviver: every string of it, as `visibleText` gives it. */
export const visibleStrings = (_key: string, value: unknown): unknown => (typeof value === "string" ? visibleText(value) : value);
