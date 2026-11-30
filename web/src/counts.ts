// The counts the card proof page sends (spec/counts.md; ADR-0032,
// ADR-0039): which step a card proof reached, and why it stopped. One
// request to `POST /api/v1/counts` for each, whose answer nobody reads.
//
// - Every value is a code of the table (protocol/src/counts.ts), chosen
//   here, or one of two random IDs. Nothing of a failure but its code: not
//   the text a card, the component, the browser or the server gave, not a
//   file's path, not a date (`reasonOf`). No account, no scoped ID, nothing
//   read from the card.
// - The card proof device ID is 16 random bytes kept in `localStorage`
//   with the date it was made on; 31 days after that date it is replaced,
//   and the old one is not kept anywhere. The submission of a record
//   carries it too (api.ts). The attempt ID is 16 random bytes kept in
//   memory, and dropped when the card proof stops; one that was done is
//   kept while the steps after it are on the screen, for the two actions
//   pressed there (`done_copy_link`, `done_share_threads`), and dropped
//   when the cardholder leaves them or a new card proof begins.
// - The browser and the operating system are sent as one of a few names,
//   worked out from the `User-Agent` (protocol/src/families.ts, which the
//   visitors' pages use too), with the versions it holds (`versionsOf`,
//   protocol/src/versions.ts, which the feedback page uses too);
//   the text itself is not sent in a count.
// - The card reader's name is the one field the component reports for it,
//   sent only in its form (letters, digits and spaces, at most 64), with
//   every count of the attempt once it is known.
// - How long a timed step took is one of a few durations (`tookOf`), never
//   the time.
// - Sending never holds the card proof up: nothing waits for the request,
//   and one that fails is not sent again. The request is marked to be kept
//   alive, so that the last count of a page being left is still sent.
import { type Day, formatDay, parseDay, taiwanDay } from "iamreal-protocol/date.ts";
import { COUNT_ID, type CardProofAction, READER, REASONS, type Reason, type Step, type TimedStep, VISIT_ID_KEY, tookOf } from "iamreal-protocol/counts.ts";
import { familiesOf } from "iamreal-protocol/families.ts";
import { versionsOf } from "iamreal-protocol/versions.ts";
import type { Fetch } from "./api.ts";
import type { Stop } from "./flow.ts";

export { familiesOf, versionsOf };

/** Where the card proof device ID is kept in `localStorage`: `<ID>.<the date it was made on>`. */
export const DEVICE_ID_KEY = "iamreal.card_proof_device_id";

/** After how many days a card proof device ID is replaced, counted from the date it was made on. */
export const DEVICE_ID_DAYS = 31;

/** What the counts use of `localStorage`. */
export interface IdStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** 16 random bytes as 32 hex digits. */
const newId = (random: (bytes: Uint8Array) => Uint8Array): string => hex(random(new Uint8Array(16)));

/**
 * The card proof device ID on `today`: the stored one if it was made less
 * than 31 days ago, otherwise a new one, written over the old. A stored
 * value that cannot be read, or is dated after today, is replaced too.
 * If the storage cannot be read or written (a browser that refuses it),
 * `fallback` is used: an ID that lasts as long as the page.
 */
export function deviceIdOn(today: Day, storage: IdStorage, random: (bytes: Uint8Array) => Uint8Array, fallback: () => string): string {
  try {
    const stored = /^([0-9a-f]{32})\.(\d{4}-\d{2}-\d{2})$/.exec(storage.getItem(DEVICE_ID_KEY) ?? "");
    const made = stored === null ? null : parseDay(stored[2]!);
    if (stored !== null && made !== null && made <= today && today - made < DEVICE_ID_DAYS) return stored[1]!;
    const id = newId(random);
    storage.setItem(DEVICE_ID_KEY, `${id}.${formatDay(today)}`);
    return id;
  } catch {
    return fallback();
  }
}

/**
 * Ends the tab's visit, as the card proof page opens: the visit ID the
 * visitors' pages keep in `sessionStorage` is taken away, unread, so that a
 * visitor's page opened after this one makes a new one (ADR-0039). A
 * storage that cannot be used has none to take away.
 */
export function endVisit(storage: { removeItem(key: string): void }): void {
  try {
    storage.removeItem(VISIT_ID_KEY);
  } catch {
    // Nothing kept, nothing to end.
  }
}

/** The codes the server answers that the table has a reason for. */
const SERVER_REASONS: ReadonlySet<string> = new Set(Object.keys(REASONS).filter((r) => r.startsWith("server_")));

/**
 * The reason code of a stop: chosen from the table by the stop's own codes,
 * and by nothing else it holds. A stop's detail, path, dates, platform and
 * request ID are not read here.
 */
export function reasonOf(stop: Stop): Reason {
  switch (stop.code) {
    case "card":
      return stop.card;
    case "certificate":
      switch (stop.problem) {
        case "no_certificate":
          return "no_certificate";
        case "expired":
          return "cert_expired";
        case "not_yet_valid":
          return "cert_not_yet_valid";
        case "not_citizen_primary":
          return "cert_not_citizen_primary";
        case "unsupported_format":
          return "cert_unsupported_format";
        case "unknown_issuer":
          return "cert_unknown_issuer";
        case "ambiguous_certificate":
          return "cert_ambiguous";
      }
    // eslint-disable-next-line no-fallthrough
    case "revocation":
      return stop.problem.code;
    case "blocked":
      return `blocked_${stop.reason}`;
    case "server": {
      const reason = `server_${stop.server}`;
      return SERVER_REASONS.has(reason) ? (reason as Reason) : "server_other";
    }
    case "revoked":
    case "card_signature":
    case "challenge_malformed":
    case "challenge_not_today":
    case "idle":
    case "artifact":
    case "engine":
    case "proof_check":
    case "username":
    case "state":
      return stop.code;
  }
}

/** The actions pressed on the steps after a card proof was done: sent with its attempt ID, and only then. */
const AFTER_DONE: ReadonlySet<CardProofAction> = new Set(["done_copy_link", "done_share_threads"]);

/** What the flow tells the counts (flow.ts). */
export interface FlowCounts {
  /**
   * A card proof begins: the card is about to be read for it. One that
   * the page's opening began and whose card was not read yet goes on; any
   * other is over, however it ended.
   */
  begin(): void;
  /** The card proof reached a step. A step is sent once in a card proof. */
  step(step: Step): void;
  /** The card proof stopped, and is over. */
  stop(reason: Reason): void;
  /** A step did not pass and can be tried again. */
  retry(reason: Reason): void;
  /**
   * An action of the cardholder's. The two `done_` are pressed on the steps
   * after a card proof was done, and sent with its attempt ID; with none
   * done, or after leave(), they are not sent.
   */
  action(action: CardProofAction): void;
  /** The cardholder left the steps after a card proof was done (back to the beginning): its attempt ID is dropped. */
  leave(): void;
  /** A timed step was done, after `ms` milliseconds: sent as its duration, not the time. */
  duration(step: TimedStep, ms: number): void;
  /**
   * The card reader the card was read in, as the component names it: kept
   * for the rest of the attempt and sent with each of its counts. A name not
   * in its form (READER) is none, and is not shortened or rewritten.
   */
  reader(name: string | null): void;
  /** The card proof device ID, for the submission of a record; null if none could be made. */
  deviceId(): string | null;
}

export interface CountsDeps {
  /** The page's own origin (api.ts, `sameOriginFetch`). */
  fetch: Fetch;
  /** `localStorage`. */
  storage: IdStorage;
  /** Milliseconds since the epoch. */
  clock: () => number;
  /** `crypto.getRandomValues`. */
  random: (bytes: Uint8Array) => Uint8Array;
  /** `navigator.userAgent`: read here for the two names, and not sent. */
  userAgent: string;
}

/** The counts of the card proofs made on one page. */
export function cardProofCounts(deps: CountsDeps): FlowCounts {
  const { browser, os } = familiesOf(deps.userAgent);
  const versions = versionsOf(deps.userAgent);
  /** For a browser whose storage cannot be used: one ID while the page is open. */
  let pageId: string | null = null;
  const deviceId = (): string => deviceIdOn(taiwanDay(deps.clock()), deps.storage, deps.random, () => (pageId ??= newId(deps.random)));
  /**
   * The attempt under way, the steps sent in it and its card reader's name;
   * null when the next count begins one. One that is done is kept for the
   * actions after it (AFTER_DONE), and any other count begins a new one.
   */
  type Attempt = { id: string; steps: Set<Step>; reader: string | null };
  let attempt: Attempt | null = null;
  const isDone = (a: Attempt | null): a is Attempt => a !== null && a.steps.has("done");
  const current = (): Attempt => {
    if (isDone(attempt)) attempt = null;
    return (attempt ??= { id: newId(deps.random), steps: new Set(), reader: null });
  };

  const send = (members: Record<string, string>, of: () => Attempt = current): void => {
    try {
      const device = deviceId();
      const { id, reader } = of();
      if (!COUNT_ID.test(device) || !COUNT_ID.test(id)) return;
      const body = JSON.stringify({ client: "web", ...members, device_id: device, attempt_id: id, browser, os, ...versions, ...(reader !== null && { reader }) });
      // Not awaited, and its failure is nobody's: a count never holds a card proof up, and is not sent again.
      void Promise.resolve()
        .then(() => deps.fetch("/api/v1/counts", { method: "POST", body, keepalive: true }))
        .then((res) => res.body?.cancel())
        .catch(() => undefined);
    } catch {
      // A count that cannot be made is not sent.
    }
  };

  return {
    begin() {
      if (attempt?.steps.has("read")) attempt = null;
    },
    step(step) {
      let now: Attempt;
      try {
        now = current();
        if (now.steps.has(step)) return;
        now.steps.add(step);
      } catch {
        // Without a random source there is no attempt, and no count.
        return;
      }
      // The attempt it was added to: once the step is done, the next count other than AFTER_DONE begins another.
      send({ event: "step", step }, () => now);
    },
    stop(reason) {
      send({ event: "stop", reason });
      attempt = null;
    },
    retry(reason) {
      send({ event: "retry", reason });
    },
    action(action) {
      if (!AFTER_DONE.has(action)) return send({ event: "action", action });
      const done = attempt;
      if (isDone(done)) send({ event: "action", action }, () => done);
    },
    leave() {
      if (isDone(attempt)) attempt = null;
    },
    duration(step, ms) {
      const took = tookOf(ms);
      if (took !== null) send({ event: "duration", step, took });
    },
    reader(name) {
      try {
        current().reader = name !== null && READER.test(name) ? name : null;
      } catch {
        // Without a random source there is no attempt, and no count to carry it.
      }
    },
    deviceId() {
      try {
        const id = deviceId();
        return COUNT_ID.test(id) ? id : null;
      } catch {
        return null;
      }
    },
  };
}
