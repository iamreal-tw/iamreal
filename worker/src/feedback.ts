// Feedback (ADR-0041; docs/api/feedback.md): what someone writes to the
// maintainers from the feedback page, kept in the bucket that is not public
// (the connection log's) under `feedback/`, one object for each, where the
// bucket's lifecycle rule deletes it 90 days after it was written (README.md,
// "回饋"). The Worker never deletes one itself. Whether the rule does its work
// is seen from outside: every hour the date of the oldest one is published
// (index.ts), as for the connection log.
//
// What an object holds is all there is in `feedbackFile`, and no more: the
// text, the email if one was given, the device's fields that are in their
// form (spec/counts.md), and the time it was received, to the second. Not
// the IP address, which is used for the per-IP limit (rate-limit.ts) before
// anything here runs, and is not handed to this module; no header; not the
// request ID. A feedback carries no card proof device ID, attempt ID,
// request ID or visit ID: a request with one is refused whole, as is any
// member this module does not know (ADR-0041, "不和過卡連起來"). The text is
// kept with only the characters that can be seen (visible-text.ts).
//
// A feedback may come with up to three screenshots (`readFeedbackForm`):
// each is an object of its own, the bytes as they were sent, of the type
// their first bytes are, PNG or JPEG, and nothing else is taken. The page
// and the apps make them anew before they send them (ADR-0041): the place
// and the camera in their EXIF are gone by then. The back end does not
// decode them; it checks how many, how large and what they begin with.
//
// An object is never written again: the lifecycle rule counts its days from
// when it was written. What the maintainers mark of it (its state, the
// issues it became), and its screenshots, are objects of their own under
// its own key without `.json` (`feedback/<day>/<name>/…`), never directly
// under the day's prefix: what is directly there is the day's feedback, and
// nothing else, as `dayIsFull` and scripts/feedback.ts count and read them.
import { VERSION, BROWSERS, CLIENTS, MODEL, OSES } from "iamreal-protocol/counts.ts";
import { hexOf } from "iamreal-protocol/bytes.ts";
import { MESSAGE_MOST, SCREENSHOTS_MOST, SCREENSHOT_MOST_BYTES } from "./feedback-limits.ts";
import { parseJson } from "./json.ts";
import { visibleText } from "./visible-text.ts";

export { MESSAGE_MOST, SCREENSHOTS_MOST, SCREENSHOT_MOST_BYTES };

/**
 * Under this prefix, and under no other, the bucket's lifecycle rule
 * deletes after 90 days. None of the bucket's other prefixes
 * (`connection/`, `count-events/`, `count-totals/`, `notices/`) begins with
 * it, nor it with one of them.
 */
export const FEEDBACK_PREFIX = "feedback/";

/** Where the date of the oldest feedback is published, in the bucket of the public data. */
export const FEEDBACK_OLDEST_KEY = "feedback/oldest.json";

/** How long a feedback is kept, in days (ADR-0041): the bucket's lifecycle rule deletes it then (README.md, "回饋"). */
export const FEEDBACK_KEPT_DAYS = 90;

/**
 * How old the oldest feedback may be before something is wrong, in days: the
 * 90 days of the lifecycle rule, the day R2 may take to remove an object that
 * has expired, and a day for the dates being whole days in UTC.
 */
export const FEEDBACK_OVERDUE_DAYS = FEEDBACK_KEPT_DAYS + 2;


/**
 * The largest body read, in bytes. 4,000 characters of four bytes each, every
 * one written as an escape of six, is 24,000; an email of 254 and the device's
 * fields are a few hundred more.
 */
export const MAX_FEEDBACK_BYTES = 32 * 1024;

/** The longest email, in characters (Unicode code points), as the text is counted: what fits in a path of SMTP (RFC 5321, 4.5.3.1.3). */
const EMAIL_MOST = 254;

/**
 * An email as the form takes one: something before an @ and something after
 * it, with no space anywhere. One that holds a character that cannot be
 * seen (visible-text.ts) is refused too, by `isEmail`. The maintainers write
 * to it by hand; it is not checked further.
 */
const EMAIL = /^[^\s@]+@[^\s@]+$/u;
const isEmail = (email: string): boolean => EMAIL.test(email) && visibleText(email) === email;

/**
 * An app's build number (docs/api/feedback.md, "A build number"): 1 to 7
 * decimal digits. It tells apart two uploads of one day, which have the same
 * version (ADR-0036). Not a count's field: it does not fit spec/counts.md's
 * version number, whose parts are at most 5 digits, and the counts need no
 * build (#637).
 */
const BUILD = /^[0-9]{1,7}$/;

/** The device's fields of a feedback, in spec/counts.md's order, each with its form there; the build number, which is not in it, after the app's version. */
const DEVICE_FIELDS: readonly (readonly [string, (value: string) => boolean])[] = [
  ["client", (v) => (CLIENTS as readonly string[]).includes(v)],
  ["browser", (v) => (BROWSERS as readonly string[]).includes(v)],
  ["os", (v) => (OSES as readonly string[]).includes(v)],
  ["browser_version", (v) => VERSION.test(v)],
  ["os_version", (v) => VERSION.test(v)],
  ["app_version", (v) => VERSION.test(v)],
  ["app_build", (v) => BUILD.test(v)],
  ["model", (v) => MODEL.test(v)],
];

/** The members a feedback may have: the text, the email, and the device's fields. */
const MEMBERS: ReadonlySet<string> = new Set(["message", "email", ...DEVICE_FIELDS.map(([name]) => name)]);

/** A feedback as it is kept. */
export interface Feedback {
  readonly message: string;
  readonly email: string | null;
  /** The device's fields that were given in their form, in DEVICE_FIELDS's order. */
  readonly device: Readonly<Record<string, string>>;
}

/**
 * Reads a feedback's body (docs/api/feedback.md): the feedback, or why it is
 * refused whole. `too_large` for a text over MESSAGE_MOST characters;
 * `malformed` for anything that is not one JSON object with a text that is
 * not only white space, an email if any in its form, and no member but
 * MEMBERS. The text is measured, and kept, without the characters that
 * cannot be seen (visible-text.ts). A device's field that is not a string in its form is dropped, and
 * the rest is taken.
 */
export function readFeedback(text: string): Feedback | "malformed" | "too_large" {
  const v = parseJson(text);
  if (!(v instanceof Map)) return "malformed";
  for (const name of v.keys()) if (!MEMBERS.has(name)) return "malformed";
  const given = v.get("message");
  if (typeof given !== "string") return "malformed";
  const message = visibleText(given);
  if (message.trim() === "") return "malformed";
  if ([...message].length > MESSAGE_MOST) return "too_large";
  // Left out, or a string in its form: `null` is neither (docs/api/feedback.md).
  const email = v.has("email") ? v.get("email") : undefined;
  if (email !== undefined && (typeof email !== "string" || [...email].length > EMAIL_MOST || !isEmail(email))) return "malformed";
  const device: Record<string, string> = {};
  for (const [name, inForm] of DEVICE_FIELDS) {
    const value = v.get(name);
    if (typeof value === "string" && inForm(value)) device[name] = value;
  }
  return { message, email: email ?? null, device };
}

/** The time a feedback was received, to the second, in UTC: `2026-11-29T03:04:05Z`. */
export const receivedAt = (time: Date): string => `${time.toISOString().slice(0, 19)}Z`;

/**
 * The name of a new feedback: the time it was received, then 8 random bytes,
 * so that a day's feedback lists in order and the oldest is the first key
 * under the prefix. The random part names the feedback and nothing else; it
 * is not 32 hexadecimal digits, the form of the counts' IDs
 * (spec/counts.md), so nothing in a feedback looks like one.
 */
export function feedbackName(received: string): string {
  return `${received}-${hexOf(crypto.getRandomValues(new Uint8Array(8)))}`;
}

/** The key of the feedback of `name`: the prefix, the day it was received (UTC), the name. */
export const feedbackKeyOf = (name: string): string => `${FEEDBACK_PREFIX}${name.slice(0, 10)}/${name}.json`;

/** The prefix of what goes with the feedback of `name`: its state, its screenshots (admin/feedback-store.ts). */
export const ownPrefixOf = (name: string): string => `${FEEDBACK_PREFIX}${name.slice(0, 10)}/${name}/`;

/** The two types a screenshot may be, and what the name of its object ends with. */
export const SCREENSHOT_TYPES = { "image/png": "png", "image/jpeg": "jpg" } as const;
export type ScreenshotType = keyof typeof SCREENSHOT_TYPES;

/** The key of the `n`th screenshot (1 to 3) of the feedback of `name`, of `type`: `…/<name>/screenshot-<n>.png` or `.jpg`. */
export const screenshotKeyOf = (name: string, n: number, type: ScreenshotType): string => `${ownPrefixOf(name)}screenshot-${n}.${SCREENSHOT_TYPES[type]}`;

/** What the name of a screenshot's object is, under its feedback's own prefix: the number (1 to SCREENSHOTS_MOST) and the type it was taken as. */
export const SCREENSHOT_OBJECT = new RegExp(`^screenshot-([1-${SCREENSHOTS_MOST}])\\.(${Object.values(SCREENSHOT_TYPES).join("|")})$`);

/**
 * The type a file is by its first bytes, PNG's signature (PNG, 5.2) or the
 * start of a JPEG (SOI and the next marker's FF, ITU T.81, B.1.1.2); null
 * for anything else, whatever its name or what it says it is.
 */
export function screenshotTypeOf(bytes: Uint8Array): ScreenshotType | null {
  const begins = (head: readonly number[]): boolean => bytes.length > head.length && head.every((b, i) => bytes[i] === b);
  if (begins([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (begins([0xff, 0xd8, 0xff])) return "image/jpeg";
  return null;
}

/** A screenshot as it is kept: its bytes, and the type they are. */
export interface Screenshot {
  readonly type: ScreenshotType;
  readonly bytes: Uint8Array;
}

/**
 * The largest body read of a feedback with screenshots, in bytes: the
 * feedback's own, three screenshots of the largest, and what the form's
 * boundaries and the parts' headers take.
 */
export const MAX_FEEDBACK_FORM_BYTES = MAX_FEEDBACK_BYTES + SCREENSHOTS_MOST * SCREENSHOT_MOST_BYTES + 16 * 1024;

/**
 * Reads a feedback with screenshots (docs/api/feedback.md): a body of
 * `multipart/form-data` with one part `feedback`, the feedback's JSON as
 * `readFeedback` reads it, and up to three files `screenshot`, each a PNG or
 * a JPEG by its first bytes and of the type it says it is. Anything else
 * refuses the whole of it: `too_large` for a text over MESSAGE_MOST
 * characters, a `feedback` over MAX_FEEDBACK_BYTES or a screenshot over
 * SCREENSHOT_MOST_BYTES; `malformed` for the rest, a fourth screenshot too.
 * The files' names are not read.
 */
export async function readFeedbackForm(body: Uint8Array, contentType: string): Promise<{ feedback: Feedback; screenshots: Screenshot[] } | "malformed" | "too_large"> {
  let form: FormData;
  try {
    form = await new Response(body, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    return "malformed";
  }
  for (const name of form.keys()) if (name !== "feedback" && name !== "screenshot") return "malformed";
  const parts = form.getAll("feedback");
  const text = parts[0];
  if (parts.length !== 1 || typeof text !== "string") return "malformed";
  if (new TextEncoder().encode(text).length > MAX_FEEDBACK_BYTES) return "too_large";
  const feedback = readFeedback(text);
  if (typeof feedback === "string") return feedback;
  const files = form.getAll("screenshot");
  if (files.length > SCREENSHOTS_MOST) return "malformed";
  const screenshots: Screenshot[] = [];
  let tooLarge = false;
  for (const file of files) {
    if (typeof file === "string") return "malformed";
    if (file.size > SCREENSHOT_MOST_BYTES) {
      tooLarge = true;
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = screenshotTypeOf(bytes);
    if (type === null || file.type !== type) return "malformed";
    screenshots.push({ type, bytes });
  }
  return tooLarge ? "too_large" : { feedback, screenshots };
}

/** What a feedback's object holds, and all it holds. */
export const feedbackFile = (received: string, f: Feedback): string => `${JSON.stringify({ received, message: f.message, email: f.email, device: f.device })}\n`;

/** The most feedback a day may be set to hold. */
const MOST_PER_DAY = 10_000;

/**
 * How many feedback the site keeps in a day at most (`FEEDBACK_PER_DAY`,
 * wrangler.jsonc): plain digits, 0 to 10,000. Throws for anything else: a
 * setting that cannot be read keeps no feedback rather than any number.
 */
export function feedbackPerDayOf(env: Env): number {
  const set: unknown = (env as { FEEDBACK_PER_DAY?: unknown }).FEEDBACK_PER_DAY;
  if (typeof set !== "string" || !/^(0|[1-9][0-9]{0,4})$/.test(set) || Number(set) > MOST_PER_DAY) throw new Error("FEEDBACK_PER_DAY is not a number of feedback");
  return Number(set);
}

/**
 * Whether the bucket holds `most` feedback of the day `day` (UTC,
 * `YYYY-MM-DD`) already: the feedback of a day are the objects directly
 * under its prefix, so they are counted from the bucket, a page of keys at
 * a time, and no further than `most`. Two that come at the same moment can
 * both be taken when one place is left: the cap keeps how much is stored
 * from being up to whoever sends, it does not count exactly.
 */
export async function dayIsFull(bucket: R2Bucket, day: string, most: number): Promise<boolean> {
  if (most === 0) return true;
  let held = 0;
  for (let cursor: string | undefined; ; ) {
    const page = await bucket.list({ prefix: `${FEEDBACK_PREFIX}${day}/`, delimiter: "/", ...(cursor !== undefined && { cursor }) });
    held += page.objects.length;
    if (held >= most) return true;
    if (!page.truncated) return false;
    cursor = page.cursor;
  }
}
