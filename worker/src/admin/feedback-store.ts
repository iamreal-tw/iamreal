// What the admin reads and writes of the feedback in the bucket that is not
// public (worker/docs/admin.md, "處理狀態"; src/feedback.ts):
//
//   feedback/<day>/<name>.json               a feedback, as it was received; never written again
//   feedback/<day>/<name>/state.json         what the maintainers marked of it
//   feedback/<day>/<name>/screenshot-<n>.png its screenshots, as they were received, n 1 to 3;
//   feedback/<day>/<name>/screenshot-<n>.jpg   .png or .jpg for the type they were taken as
//
// `<name>` is the time it was received and its 16 hexadecimal digits
// (feedback.ts, `feedbackName`). The state is an object of its own because a
// feedback's object is never written again: the lifecycle rule counts its 90
// days from when it was written. It holds the state, the issues and whether
// the maintainers replied, and nothing of the feedback: no note, no text.
// They are in its custom metadata too, so that one listing of the bucket
// tells every feedback's state without reading a state object.
//
// A feedback that has no state object is new, with no issue, not replied.
// What is under `<name>/` goes with the feedback: deleting one early deletes
// them too, and the hourly schedule deletes what is left there of a feedback
// the lifecycle rule deleted (`clearLeftOver`), before the oldest feedback's
// date is published (index.ts), which would otherwise be held back by it.
import { FEEDBACK_PREFIX, SCREENSHOT_OBJECT, SCREENSHOT_TYPES, type ScreenshotType, feedbackKeyOf, ownPrefixOf, screenshotKeyOf } from "../feedback.ts";
import { isFaceCode } from "../face-list.ts";
import { facePagePath } from "../pages/face-links.ts";
import { visibleStrings, visibleText } from "../visible-text.ts";

/** The four states (ADR-0041): 新的, 待處理, 不處理, 處理完. */
export const STATES = ["new", "pending", "wontfix", "done"] as const;
export type State = (typeof STATES)[number];

/** What the maintainers marked of a feedback. */
export interface Marks {
  readonly state: State;
  /** The issues it became, in ascending order, each once. */
  readonly issues: readonly number[];
  readonly replied: boolean;
}

/** What a feedback without a state object is. */
export const UNMARKED: Marks = { state: "new", issues: [], replied: false };

/** The most issues one feedback may be marked with. */
export const MOST_ISSUES = 20;
/** An issue's number: 1 to 9,999,999. */
export const ISSUE = /^[1-9][0-9]{0,6}$/;

/** A feedback's name: the time it was received, to the second in UTC, and 16 hexadecimal digits. */
export const NAME = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}Z-[0-9a-f]{16}$/;

/** The day a feedback of `name` (NAME) was received, `YYYY-MM-DD`: the day of its key. */
const dayOf = (name: string): string => name.slice(0, 10);
/** The time a feedback of `name` was received, as its object writes it (feedback.ts, `receivedAt`). */
export const receivedOf = (name: string): string => name.slice(0, 20);

/** The key of its state object. */
export const stateKeyOf = (name: string): string => `${ownPrefixOf(name)}state.json`;

/** A key under the prefix: a feedback's (`own` null) or one of what goes with it. */
function parseKey(key: string): { name: string; own: string | null } | null {
  const m = /^feedback\/(\d{4}-\d{2}-\d{2})\/([^/]+?)(?:\.json|\/(.+))$/.exec(key);
  if (m === null) return null;
  const name = m[2]!;
  if (!NAME.test(name) || dayOf(name) !== m[1]) return null;
  return { name, own: m[3] ?? null };
}

export const isState = (v: unknown): v is State => (STATES as readonly string[]).includes(v as string);

/** The marks in a state object's custom metadata, or null if they are not in their form. */
function marksOf(meta: Record<string, string> | undefined): Marks | null {
  if (meta === undefined || !isState(meta.state) || (meta.replied !== "yes" && meta.replied !== "no") || typeof meta.issues !== "string") return null;
  const issues = meta.issues === "" ? [] : meta.issues.split(",");
  if (!issues.every((i) => ISSUE.test(i))) return null;
  return { state: meta.state, issues: issues.map(Number), replied: meta.replied === "yes" };
}

/** A feedback as a listing of the bucket tells it: its name, its marks and how many screenshots it has. */
export interface Listed {
  readonly name: string;
  readonly marks: Marks;
  readonly screenshots: number;
}

/**
 * Every feedback in the bucket, oldest first, with its marks and how many
 * screenshots it has, from listings of the prefix alone. A state object whose marks are not in their form
 * counts as none: the feedback shows as new, which a maintainer sees.
 */
export async function listFeedback(bucket: R2Bucket): Promise<Listed[]> {
  const names = new Set<string>();
  const marks = new Map<string, Marks>();
  const screenshots = new Map<string, number>();
  for (let cursor: string | undefined; ; ) {
    const page = await bucket.list({ prefix: FEEDBACK_PREFIX, include: ["customMetadata"], ...(cursor !== undefined && { cursor }) });
    for (const o of page.objects) {
      const k = parseKey(o.key);
      if (k === null) continue;
      if (k.own === null) names.add(k.name);
      else if (k.own === "state.json") {
        const m = marksOf(o.customMetadata);
        if (m !== null) marks.set(k.name, m);
      } else if (SCREENSHOT_OBJECT.test(k.own)) screenshots.set(k.name, (screenshots.get(k.name) ?? 0) + 1);
    }
    if (!page.truncated) break;
    cursor = page.cursor;
  }
  return [...names].sort().map((name) => ({ name, marks: marks.get(name) ?? UNMARKED, screenshots: screenshots.get(name) ?? 0 }));
}

/**
 * The names of the feedback received after the one named `after` (every one
 * with null), oldest first: the listings of the prefix start after its key,
 * so a feedback older than it is never read again. What the mail of new
 * feedback counts (feedback-notice.ts).
 */
export async function namesAfter(bucket: R2Bucket, after: string | null): Promise<string[]> {
  const names: string[] = [];
  for (let cursor: string | undefined; ; ) {
    const page = await bucket.list({ prefix: FEEDBACK_PREFIX, ...(cursor !== undefined ? { cursor } : after !== null && { startAfter: feedbackKeyOf(after) }) });
    for (const o of page.objects) {
      const k = parseKey(o.key);
      if (k !== null && k.own === null && (after === null || k.name > after)) names.push(k.name);
    }
    if (!page.truncated) return names.sort();
    cursor = page.cursor;
  }
}

/** A screenshot of a feedback: its number, and the type it was taken as. */
export interface ScreenshotOf {
  readonly n: number;
  readonly type: ScreenshotType;
}

/** A feedback as its page shows it. */
export interface Stored {
  readonly received: string;
  readonly message: string;
  readonly email: string | null;
  readonly device: Readonly<Record<string, string>>;
  readonly marks: Marks;
  /** Its screenshots, in the order they were sent. */
  readonly screenshots: readonly ScreenshotOf[];
}

/** The type of a screenshot's object by the end of its name, as feedback.ts names it (SCREENSHOT_TYPES). */
const TYPE_OF_ENDING: ReadonlyMap<string, ScreenshotType> = new Map(Object.entries(SCREENSHOT_TYPES).map(([type, ending]) => [ending, type as ScreenshotType]));

/** The screenshots of the feedback of `name`, from a listing of what goes with it. */
async function screenshotsOf(bucket: R2Bucket, name: string): Promise<ScreenshotOf[]> {
  const found: ScreenshotOf[] = [];
  for (const key of await keysUnder(bucket, ownPrefixOf(name))) {
    const m = SCREENSHOT_OBJECT.exec(key.slice(ownPrefixOf(name).length));
    if (m !== null) found.push({ n: Number(m[1]), type: TYPE_OF_ENDING.get(m[2]!)! });
  }
  return found.sort((a, b) => a.n - b.n);
}

/**
 * The `n`th screenshot of the feedback of `name`, with the type it was taken
 * as, by the name of its object, never what the object says it is: null if
 * the feedback or the screenshot is not there.
 */
export async function readScreenshot(bucket: R2Bucket, name: string, n: number): Promise<{ type: ScreenshotType; body: ReadableStream } | null> {
  if ((await bucket.head(feedbackKeyOf(name))) === null) return null;
  for (const type of Object.keys(SCREENSHOT_TYPES) as ScreenshotType[]) {
    const object = await bucket.get(screenshotKeyOf(name, n, type));
    if (object !== null) return { type, body: object.body };
  }
  return null;
}

/**
 * The text of a feedback's object, read as feedback.ts writes it; anything else is shown as nothing but its text. With only the
 * characters that can be seen, as feedback.ts keeps it now: one kept before it did is not written again, and is read the same.
 */
function readStored(text: string, name: string): Omit<Stored, "marks" | "screenshots"> {
  try {
    const v = JSON.parse(text, visibleStrings) as Record<string, unknown>;
    const device: Record<string, string> = {};
    if (typeof v.device === "object" && v.device !== null) for (const [k, d] of Object.entries(v.device)) if (typeof d === "string") device[k] = d;
    return { received: typeof v.received === "string" ? v.received : receivedOf(name), message: typeof v.message === "string" ? v.message : visibleText(text), email: typeof v.email === "string" ? v.email : null, device };
  } catch {
    return { received: receivedOf(name), message: visibleText(text), email: null, device: {} };
  }
}

/** The marks of the feedback of `name`, as its state object says them. */
async function marksNow(bucket: R2Bucket, name: string): Promise<Marks> {
  const state = await bucket.head(stateKeyOf(name));
  return (state !== null && marksOf(state.customMetadata)) || UNMARKED;
}

/** The feedback of `name` with its marks, or null if it is not there (deleted, or never was). */
export async function readFeedbackOf(bucket: R2Bucket, name: string): Promise<Stored | null> {
  const object = await bucket.get(feedbackKeyOf(name));
  if (object === null) return null;
  const stored = readStored(await object.text(), name);
  const [marks, screenshots] = await Promise.all([marksNow(bucket, name), screenshotsOf(bucket, name)]);
  return { ...stored, marks, screenshots };
}

/** What a row of the list shows of what a feedback holds. */
export interface Glance {
  /** The first characters of its text. */
  readonly opening: string;
  /** The client it was sent from, if it says one. */
  readonly client: string | undefined;
  /** Whether an email was left; the address is on the feedback's own page. */
  readonly email: boolean;
}

/** A feedback's `Glance`, the first `chars` characters of its text; null if it is not there. */
export async function glanceOf(bucket: R2Bucket, name: string, chars: number): Promise<Glance | null> {
  const object = await bucket.get(feedbackKeyOf(name));
  if (object === null) return null;
  const f = readStored(await object.text(), name);
  const message = f.message.replace(/\s+/g, " ").trim();
  const cut = [...message];
  return { opening: cut.length > chars ? `${cut.slice(0, chars).join("")}…` : message, client: f.device.client, email: f.email !== null };
}

/** A pasted return link may include the fragment that focuses the report link. */
const openingLink = (message: string): string => message.split("\n", 1)[0]!.trim().replace(/#report-problem$/, "");

/** Only the canonical public link of this site's face, on the first line of the editable text. */
export function reportedFaceCode(message: string, siteRoot: string): string | null {
  const prefix = new URL(facePagePath(""), siteRoot).href;
  const line = openingLink(message);
  const code = line.slice(prefix.length);
  return line.startsWith(prefix) && isFaceCode(code) ? code : null;
}

export interface RelatedReports {
  readonly matches: readonly (Pick<Listed, "name" | "marks"> & { readonly sameMessage: boolean })[];
  readonly before: string | null;
}

/**
 * Search a bounded batch of retained feedback without adding an index or reading screenshots.
 * `report` is the feedback the others are compared with, or null for every report of the face (the patrol page's).
 */
export async function relatedReports(bucket: R2Bucket, listed: readonly Listed[], href: string, report: { name: string; message: string } | null, before: string | null): Promise<RelatedReports> {
  const batchSize = 20;
  const candidates = listed.filter(({ name }) => name !== report?.name && (before === null || name < before)).slice(-(batchSize + 1)).reverse();
  const batch = candidates.slice(0, batchSize);
  const matches = await Promise.all(batch.map(async ({ name, marks }) => {
    const object = await bucket.get(feedbackKeyOf(name));
    if (object === null) return [];
    const { message } = readStored(await object.text(), name);
    return openingLink(message) === href ? [{ name, marks, sameMessage: report !== null && message.trim() === report.message.trim() }] : [];
  }));
  return { matches: matches.flat(), before: candidates.length > batchSize ? batch.at(-1)!.name : null };
}

/**
 * Writes the marks of the feedback of `name`: its state object, never the
 * feedback's. False if the feedback is not there, and nothing is written.
 */
export async function markFeedback(bucket: R2Bucket, name: string, marks: Marks): Promise<boolean> {
  if ((await bucket.head(feedbackKeyOf(name))) === null) return false;
  await writeMarks(bucket, name, marks);
  return true;
}

function writeMarks(bucket: R2Bucket, name: string, marks: Marks, onlyIf?: Headers | { etagMatches: string }) {
  const customMetadata = { state: marks.state, issues: marks.issues.join(","), replied: marks.replied ? "yes" : "no" };
  return bucket.put(stateKeyOf(name), `${JSON.stringify({ state: marks.state, issues: marks.issues, replied: marks.replied })}\n`, {
    httpMetadata: { contentType: "application/json" },
    customMetadata,
    ...(onlyIf !== undefined && { onlyIf }),
  });
}

/** Apply just the requested mark, retrying if another write changed the marks we read. */
export async function changeMarks(bucket: R2Bucket, name: string, change: (marks: Marks) => Marks | null): Promise<"saved" | "missing" | "limit" | "conflict"> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const previous = await bucket.head(stateKeyOf(name));
    if (await bucket.head(feedbackKeyOf(name)) === null) return "missing";
    const marks = change(marksOf(previous?.customMetadata) ?? UNMARKED);
    if (marks === null) return "limit";
    const onlyIf = previous === null ? new Headers({ "If-None-Match": "*" }) : { etagMatches: previous.etag };
    if (await writeMarks(bucket, name, marks, onlyIf) === null) continue;
    // Early deletion or the lifecycle rule can remove the receipt during the write.
    if (await bucket.head(feedbackKeyOf(name)) !== null) return "saved";
    await bucket.delete(stateKeyOf(name));
    return "missing";
  }
  return "conflict";
}

/** Marks the feedback of `name` as `state`, its issues and whether it was replied to as they are. False if it is not there, and nothing is written. */
export const setState = (bucket: R2Bucket, name: string, state: State) => changeMarks(bucket, name, marks => ({ ...marks, state }));

/** Every key under `prefix`. */
async function keysUnder(bucket: R2Bucket, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  for (let cursor: string | undefined; ; ) {
    const page = await bucket.list({ prefix, ...(cursor !== undefined && { cursor }) });
    keys.push(...page.objects.map((o) => o.key));
    if (!page.truncated) return keys;
    cursor = page.cursor;
  }
}

/**
 * Deletes the feedback of `name` early, and what goes with it. False if it
 * is not there. The feedback first: what is left of the rest if this stops
 * halfway is deleted by the schedule (`clearLeftOver`).
 */
export async function deleteFeedback(bucket: R2Bucket, name: string): Promise<boolean> {
  if ((await bucket.head(feedbackKeyOf(name))) === null) return false;
  await bucket.delete(feedbackKeyOf(name));
  const own = await keysUnder(bucket, ownPrefixOf(name));
  if (own.length > 0) await bucket.delete(own);
  return true;
}

/**
 * Deletes what goes with a feedback that is no longer there: the lifecycle
 * rule deleted it, or an early deletion stopped halfway. Returns how many
 * objects it deleted.
 */
export async function clearLeftOver(bucket: R2Bucket): Promise<number> {
  const names = new Set<string>();
  const own: { key: string; name: string }[] = [];
  for (const key of await keysUnder(bucket, FEEDBACK_PREFIX)) {
    const k = parseKey(key);
    if (k === null) continue;
    if (k.own === null) names.add(k.name);
    else own.push({ key, name: k.name });
  }
  const left = own.filter((o) => !names.has(o.name)).map((o) => o.key);
  // R2 deletes at most 1,000 keys in one call.
  for (let i = 0; i < left.length; i += 1000) await bucket.delete(left.slice(i, i + 1000));
  return left.length;
}
