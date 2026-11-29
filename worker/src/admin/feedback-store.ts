// What the admin reads and writes of the feedback in the bucket that is not
// public (ADR-0041, "處理狀態"; src/feedback.ts):
//
//   feedback/<day>/<name>.json           a feedback, as it was received; never written again
//   feedback/<day>/<name>/state.json     what the maintainers marked of it
//
// `<name>` is the time it was received and its 16 hexadecimal digits
// (feedback.ts, `feedbackKey`). The state is an object of its own because a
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
import { FEEDBACK_PREFIX } from "../feedback.ts";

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

/** The key of the feedback of `name` (NAME). */
export const feedbackKeyOf = (name: string): string => `${FEEDBACK_PREFIX}${dayOf(name)}/${name}.json`;
/** The prefix of what goes with the feedback of `name`. */
const ownPrefixOf = (name: string): string => `${FEEDBACK_PREFIX}${dayOf(name)}/${name}/`;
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

/** A feedback as the list shows it: its name and its marks. */
export interface Listed {
  readonly name: string;
  readonly marks: Marks;
}

/**
 * Every feedback in the bucket, oldest first, with its marks, from listings
 * of the prefix alone. A state object whose marks are not in their form
 * counts as none: the feedback shows as new, which a maintainer sees.
 */
export async function listFeedback(bucket: R2Bucket): Promise<Listed[]> {
  const names = new Set<string>();
  const marks = new Map<string, Marks>();
  for (let cursor: string | undefined; ; ) {
    const page = await bucket.list({ prefix: FEEDBACK_PREFIX, include: ["customMetadata"], ...(cursor !== undefined && { cursor }) });
    for (const o of page.objects) {
      const k = parseKey(o.key);
      if (k === null) continue;
      if (k.own === null) names.add(k.name);
      else if (k.own === "state.json") {
        const m = marksOf(o.customMetadata);
        if (m !== null) marks.set(k.name, m);
      }
    }
    if (!page.truncated) break;
    cursor = page.cursor;
  }
  return [...names].sort().map((name) => ({ name, marks: marks.get(name) ?? UNMARKED }));
}

/** A feedback as its page shows it. */
export interface Stored {
  readonly received: string;
  readonly message: string;
  readonly email: string | null;
  readonly device: Readonly<Record<string, string>>;
  readonly marks: Marks;
}

/** The text of a feedback's object, read as feedback.ts writes it; anything else is shown as nothing but its text. */
function readStored(text: string, name: string): Omit<Stored, "marks"> {
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    const device: Record<string, string> = {};
    if (typeof v.device === "object" && v.device !== null) for (const [k, d] of Object.entries(v.device)) if (typeof d === "string") device[k] = d;
    return { received: typeof v.received === "string" ? v.received : receivedOf(name), message: typeof v.message === "string" ? v.message : text, email: typeof v.email === "string" ? v.email : null, device };
  } catch {
    return { received: receivedOf(name), message: text, email: null, device: {} };
  }
}

/** The feedback of `name` with its marks, or null if it is not there (deleted, or never was). */
export async function readFeedbackOf(bucket: R2Bucket, name: string): Promise<Stored | null> {
  const object = await bucket.get(feedbackKeyOf(name));
  if (object === null) return null;
  const stored = readStored(await object.text(), name);
  const state = await bucket.head(stateKeyOf(name));
  return { ...stored, marks: (state !== null && marksOf(state.customMetadata)) || UNMARKED };
}

/** The first `chars` characters of a feedback's text, for the list; null if it is not there. */
export async function openingOf(bucket: R2Bucket, name: string, chars: number): Promise<string | null> {
  const object = await bucket.get(feedbackKeyOf(name));
  if (object === null) return null;
  const message = readStored(await object.text(), name).message.replace(/\s+/g, " ").trim();
  const cut = [...message];
  return cut.length > chars ? `${cut.slice(0, chars).join("")}…` : message;
}

/**
 * Writes the marks of the feedback of `name`: its state object, never the
 * feedback's. False if the feedback is not there, and nothing is written.
 */
export async function markFeedback(bucket: R2Bucket, name: string, marks: Marks): Promise<boolean> {
  if ((await bucket.head(feedbackKeyOf(name))) === null) return false;
  const customMetadata = { state: marks.state, issues: marks.issues.join(","), replied: marks.replied ? "yes" : "no" };
  await bucket.put(stateKeyOf(name), `${JSON.stringify({ state: marks.state, issues: marks.issues, replied: marks.replied })}\n`, {
    httpMetadata: { contentType: "application/json" },
    customMetadata,
  });
  return true;
}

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
