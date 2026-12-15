// The requests to the server (docs/api/card-proof.md). Every path is on the
// page's own origin, except the CRL archive and proving key on the data domain
// (dataOriginFetch). Each response is read strictly, and what the device then
// does with each value is in the README's table. Nothing here reports a
// failure of the device's own checks to the server: what is told of one is
// a code of a fixed table, sent by counts.ts (ADR-0032).
//
// Every request has a time limit, the response's body included. A request
// that runs out of it is aborted and counts as no answer (`network`), the
// same as a failed connection: a server that holds its answer cannot hold
// the device. The limits:
//
//   API_TIMEOUT_MS   config, card-state, challenge, submission: small JSON
//                    answers. The server answers from memory, or (a
//                    submission) after verifying one proof, well under a
//                    second; 30 s leaves room for a slow network and stays
//                    far inside the 5 minutes the PIN may wait (flow.ts).
//   FILE_TIMEOUT_MS  the mirror's index, the CRL, the WASM modules and the
//                    compressed proving key. These are fetched before the
//                    first signature, so nothing secret waits on them.
import { type Account, type SaltedAccount, validCommitment } from "iamreal-protocol/declaration-code.ts";
import { type Day, parseDay } from "iamreal-protocol/date.ts";
import type { PlatformRow } from "iamreal-protocol/platforms.ts";
import { type CardState, type Kind, MAX_SWITCHES, type SlotState, isDeclaredValue, possibleLastCardProof, possibleSlot } from "iamreal-protocol/record-rules.ts";
import { parseScopedId } from "iamreal-protocol/scoped-id.ts";
import { isAnyUsername, isPlatformId, parseUsernameFormat } from "iamreal-protocol/username-format.ts";

/** The time limit of a request with a small JSON answer (see above). */
export const API_TIMEOUT_MS = 30_000;
/** The time limit for fetching static files (see above). */
export const FILE_TIMEOUT_MS = 5 * 60_000;

type FetchInit = { method: "GET" | "POST"; body?: string; signal?: AbortSignal; keepalive?: boolean; headers?: Readonly<Record<string, string>> };
/** The page's restricted fetch. Tests pass a fake. `signal` aborts the request. */
export type Fetch = (path: string, init?: FetchInit) => Promise<Response>;

/** The page's fetch: same origin, no credentials, no cache, no redirects. */
export function sameOriginFetch(path: string, init?: FetchInit): Promise<Response> {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("not a same-origin path");
  const headers: Record<string, string> = { ...init?.headers };
  if (init?.body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(path, {
    method: init?.method ?? "GET",
    body: init?.body,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: init?.signal,
    ...(init?.keepalive && { keepalive: true }),
  });
}

/**
 * The fetch of the data domain's files (ADR-0027): `GET`
 * of a path on `origin`, which the page's build fixes (src/target.ts); the
 * empty origin is the page's own. No credentials or redirects. Only the
 * content-addressed proving key uses the browser's HTTP cache. The page's
 * Content-Security-Policy allows this one origin besides its own (README.md).
 */
export function dataOriginFetch(origin: string, { fetch: fetchFn = fetch, cache = "no-store" }: { fetch?: typeof fetch; cache?: "default" | "reload" | "no-store" } = {}): Fetch {
  return (path, init) => {
    if (!path.startsWith("/") || path.startsWith("//")) throw new Error("not a path");
    if ((init?.method ?? "GET") !== "GET" || init?.body !== undefined) throw new Error("the data domain is only read");
    return fetchFn(origin + path, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache,
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: init?.signal,
    });
  };
}

/**
 * Runs `f` with a signal that aborts after `ms` or when the parent is
 * aborted. Rejects even if `f` ignores cancellation.
 */
async function withTimeout<T>(ms: number, f: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal): Promise<T> {
  parent?.throwIfAborted();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    cancel = () => {
      reject(parent?.reason);
      controller.abort(parent?.reason);
    };
    parent?.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      reject(new ServerError("network", 0));
    }, ms);
  });
  try {
    return await Promise.race([f(controller.signal), timedOut]);
  } finally {
    clearTimeout(timer);
    if (cancel) parent?.removeEventListener("abort", cancel);
  }
}

/** The time limit of renewPage: with nothing on the screen to say it is waited for, a moment. */
export const PAGE_TIMEOUT_MS = 3_000;

/**
 * Asks the server for a page of this site that the browser may have kept
 * from before (a page that shows the proof log, up to 60 seconds: ADR-0023)
 * and has the browser keep the answer instead, so that opening the page
 * right after shows what is true now. Never rejects: with no answer in time
 * the page is opened as it would have been. Its credentials are those of a
 * page opened, unlike the fetches above: the browser may keep the answers
 * of the two apart otherwise (the site sets no cookie).
 */
export async function renewPage(path: string, fetchFn: typeof fetch = fetch, ms = PAGE_TIMEOUT_MS): Promise<void> {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("not a same-origin path");
  await withTimeout(ms, async (signal) => {
    const res = await fetchFn(path, { credentials: "same-origin", cache: "reload", redirect: "error", referrerPolicy: "no-referrer", signal });
    await res.arrayBuffer(); // Kept once it is read to its end.
  }).catch(() => {});
}

/** An error the server answered with (`{"error":"CODE"}`), or a response the device cannot read. */
export class ServerError extends Error {
  /** The server's code, `malformed_response` or `network`. */
  readonly code: string;
  readonly status: number;
  /** The response's X-Request-Id, for the cardholder to report; null without a response or a readable one. */
  readonly requestId: string | null;
  readonly proofUntrusted: boolean;
  constructor(code: string, status: number, requestId: string | null = null, proofUntrusted = false) {
    super(`server: ${code} (${status})`);
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.proofUntrusted = proofUntrusted;
  }
}

/** The server's request ID (worker/src/api.ts: 16 hex digits); anything else is not shown. */
function requestIdOf(res: Response): string | null {
  const id = res.headers.get("X-Request-Id");
  return id !== null && HEX.test(id) ? id : null;
}

/** Hex digits: a request ID, a version of a card's link preview. */
const HEX = /^[0-9a-f]{1,64}$/;
/** The version of a card's link preview (`card_image_version`), or null when it is not one. */
const imageVersionOf = (x: unknown): string | null => (typeof x === "string" && HEX.test(x) ? x : null);

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

/** The X-Request-Id of each answer read, so that an answer the device cannot read is reported with it. */
const ids = new WeakMap<object, string | null>();

/** `malformed_response` for the answer `body`, with its request ID. */
function unreadable(body: Record<string, unknown>, status: number): ServerError {
  return new ServerError("malformed_response", status, ids.get(body) ?? null);
}

async function request(fetchFn: Fetch, path: string, init: FetchInit, okStatus: number, timeout = API_TIMEOUT_MS): Promise<Record<string, unknown>> {
  const { res, body } = await withTimeout(timeout, async (signal) => {
    let res: Response;
    try {
      res = await fetchFn(path, { ...init, signal });
    } catch {
      throw new ServerError("network", 0);
    }
    signal.throwIfAborted();
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    // A body cut off by the time limit is no answer, not a malformed one.
    if (signal.aborted) throw new ServerError("network", 0);
    return { res, body };
  }, init.signal);
  if (res.status !== okStatus) {
    const code = isObject(body) && typeof body.error === "string" && /^[a-z_]{1,40}$/.test(body.error) ? body.error : "http_" + res.status;
    const proofUntrusted = code === "paused" && isObject(body) && body.pause_reason === "proof_untrusted";
    throw new ServerError(code, res.status, requestIdOf(res), proofUntrusted);
  }
  if (!isObject(body)) throw new ServerError("malformed_response", res.status, requestIdOf(res));
  ids.set(body, requestIdOf(res));
  return body;
}

/**
 * The header of the early-access code (docs/api/card-proof/rules.md, "Early
 * access"; #1759): the two requests of a card proof that need it carry it
 * when the cardholder typed one, and no other request does.
 */
const earlyAccessHeaders = (code: string | null): Readonly<Record<string, string>> | undefined => (code === null ? undefined : { "Early-Access-Code": code });

/** `POST /api/v1/challenges`: an empty request, with the early-access code if there is one. The caller checks the challenge (spec/challenge.md). */
export async function requestChallenge(fetchFn: Fetch, signal?: AbortSignal, earlyAccessCode: string | null = null): Promise<unknown> {
  const body = await request(fetchFn, "/api/v1/challenges", { method: "POST", signal, headers: earlyAccessHeaders(earlyAccessCode) }, 200);
  return body.challenge;
}

/**
 * A row of the platform table the device can read (docs/api/card-proof.md,
 * `config`): the row type of protocol/, which the record rules take. The
 * display name is as the server sends it; the screen shows the ID beside it
 * before the card signs.
 */
export type { PlatformRow };

export type PauseReason = "maintenance" | "proof_untrusted" | "unknown";

export interface Config {
  /** `paused`: the maintainer stopped taking card proofs (ADR-0033). Absent from an older server's answer: false. */
  paused: boolean;
  /** Only present as a reason for a stop; unknown includes an older server that sends no reason. */
  pauseReason: PauseReason | null;
  /** `crl_max_age_days`; the caller takes the smaller of it and the built-in 7 (crl/revocation.ts). */
  crlMaxAgeDays: number;
  /** The rows the device can read, in ascending order of platform. A platform of no row here is one the device does not know. */
  platforms: readonly PlatformRow[];
  /** `early_access`: a card proof needs an early-access code (#1759). Absent from an older server's answer: false. */
  earlyAccess: boolean;
}

/** A display name: a string of 1 to 100 characters, none of them a control or line-breaking character. */
function isDisplayName(x: unknown): x is string {
  if (typeof x !== "string" || x.length < 1 || x.length > 100) return false;
  for (let i = 0; i < x.length; i++) {
    const c = x.charCodeAt(i);
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) return false;
  }
  return true;
}

/**
 * `GET /api/v1/config`: the CRL age bound the server announces, and its copy
 * of the platform table. The table is a convenience for the device
 * (docs/api/card-proof.md): which scope string the card signs is never taken
 * from it (protocol/src/scope.ts).
 *
 *   - `paused` is true or false, or absent (false), or the answer is not read.
 *   - `early_access` likewise.
 *   - `crl_max_age_days` is a non-negative integer, or the answer is not read.
 *   - `platforms` is a list. Every element that names a platform ID (a
 *     string of 1 to 21 `a-z0-9-`) must do so in strictly ascending order,
 *     or the table is not read: two rows for one ID would be two answers.
 *   - A row is read if it is an object whose `platform` is a platform ID,
 *     `display_name` a string without control characters, and
 *     `username_format` a format in the one form `[…]{m,n}`
 *     (protocol/src/username-format.ts). Another row is a platform the
 *     device does not know. Fields the device does not know are ignored.
 *   - No row it can read: the table is not read (`malformed_response`); the
 *     device has nothing to offer and nothing to check an account against.
 */
export async function requestConfig(fetchFn: Fetch, o: { start?: boolean; signal?: AbortSignal } = {}): Promise<Config> {
  // `?start`: the one request of a card proof's start, which the server counts against its site-wide limit (ADR-0026).
  const b = await request(fetchFn, o.start === true ? "/api/v1/config?start" : "/api/v1/config", { method: "GET", signal: o.signal }, 200);
  const paused = b.paused ?? false;
  if (typeof paused !== "boolean") throw unreadable(b, 200);
  const earlyAccess = b.early_access ?? false;
  if (typeof earlyAccess !== "boolean") throw unreadable(b, 200);
  const reason = b.pause_reason;
  const pauseReason = !paused ? null : reason === "maintenance" || reason === "proof_untrusted" ? reason : "unknown";
  const n = b.crl_max_age_days;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) throw unreadable(b, 200);
  if (!Array.isArray(b.platforms)) throw unreadable(b, 200);
  const named: string[] = [];
  const rows: PlatformRow[] = [];
  for (const r of b.platforms as unknown[]) {
    if (!isObject(r) || !isPlatformId(r.platform)) continue;
    named.push(r.platform);
    const format = parseUsernameFormat(r.username_format);
    if (format === null || !isDisplayName(r.display_name)) continue;
    rows.push(Object.freeze({ platform: r.platform, displayName: r.display_name, format }));
  }
  for (let i = 1; i < named.length; i++) if (!(named[i - 1]! < named[i]!)) throw unreadable(b, 200);
  if (rows.length === 0) throw unreadable(b, 200);
  return { paused, pauseReason, crlMaxAgeDays: n, platforms: Object.freeze(rows), earlyAccess };
}

export type ReadSlot = SlotState;

export interface CardStateResponse extends CardState {
  slots: ReadonlyMap<string, ReadSlot>;
  /**
   * The accounts of the card on platforms the device does not know (no row
   * of `config` it can read), as the server sent them, in ascending order of
   * platform. The device keeps them in the list as they are: a list without
   * one would withdraw it.
   */
  kept: Account[];
  /**
   * The accounts redacted on platforms the device does not know, with the
   * commitment the server sent, in ascending order of platform. No list can
   * carry them: the device stops (spec/list-consequence.md, "Reading the
   * card's state").
   */
  redactedUnknown: { platform: string; commitment: string }[];
  /**
   * The server's count of the card's valid records dated `lastCardProof`, 0
   * without one, and the most records of one card it writes with one date
   * (docs/api/card-proof.md, `card-state`). Not items of the record rules:
   * the server's own limit.
   */
  proofsOnLastDate: number;
  dailyLimit: number;
  count: number;
}

/**
 * `POST /api/v1/card-state`. The scoped ID goes in the body, never in the
 * URL. The answer is read strictly (docs/api/card-proof.md, "What the
 * device does with what it cannot read"); the device shows it and computes
 * what a list would do itself, but cannot check it (README, known limits).
 *
 *   - `last_card_proof` (a date or null), `proofs_on_last_date` and
 *     `daily_limit` (counts), `platforms` (an object) and `count` must be
 *     read. `proofs_on_last_date` is 0 exactly when `last_card_proof` is
 *     null.
 *   - The entry of every platform of `table` that has one must be read:
 *     `current` and `last_declared` null or in the platform's format.
 *     Only `last_declared` may be a commitment when planning a new list.
 *     `switch_count` an integer from 0 to 5. A platform of the table
 *     without an entry is not offered (it is not in `slots`).
 *   - An entry of a platform the device does not know: with `current` null,
 *     ignored; with `current` a commitment (and a last card proof), redacted
 *     (`redactedUnknown`); with `current` set, kept as it is if the platform ID and the
 *     account pass the checks every platform satisfies
 *     (protocol/src/username-format.ts), otherwise the answer is not read.
 *     An entry that is not an object, or has no `current`, is not read.
 *   - A state the record rules cannot produce (possibleSlot,
 *     possibleLastCardProof with `today`, the device's Taiwan date) is not
 *     read either.
 *
 * Fields the device does not know are ignored.
 */
export async function requestCardState(fetchFn: Fetch, scopeString: string, scopedId: string, table: readonly PlatformRow[], today: Day, readRedacted = false): Promise<CardStateResponse> {
  const b = await request(fetchFn, "/api/v1/card-state", { method: "POST", body: JSON.stringify({ scope_string: scopeString, scoped_id: scopedId }) }, 200);
  const bad = (): never => {
    throw unreadable(b, 200);
  };
  const day = (x: unknown): Day | null => {
    if (x === null) return null;
    const d = typeof x === "string" ? parseDay(x) : null;
    return d === null ? bad() : d;
  };
  if (!Number.isSafeInteger(b.count) || (b.count as number) < 0) bad();
  if (!("last_card_proof" in b)) bad();
  const lastCardProof = day(b.last_card_proof);
  if (!possibleLastCardProof(lastCardProof, today)) bad();
  const count = (x: unknown): number => (typeof x === "number" && Number.isSafeInteger(x) && x >= 0 ? x : bad());
  const proofsOnLastDate = count(b.proofs_on_last_date);
  // A valid record of the card is counted on the date it gives the card.
  if ((lastCardProof === null) !== (proofsOnLastDate === 0)) bad();
  const dailyLimit = count(b.daily_limit);
  if (!isObject(b.platforms)) bad();
  const entries = b.platforms as Record<string, unknown>;

  // A known commitment can be shown as a choice when the caller handles redaction.
  // An unknown platform needs a visible name to carry forward in the signed list.
  const known = new Set(table.map((r) => r.platform));
  const slots = new Map<string, ReadSlot>();
  for (const row of table) {
    if (!Object.prototype.hasOwnProperty.call(entries, row.platform)) continue;
    const e = entries[row.platform];
    if (!isObject(e)) bad();
    const entry = e as Record<string, unknown>;
    const user = (x: unknown): string | null => (x === null ? null : typeof x === "string" && row.format.accepts(x) ? x : bad());
    if (!("current" in entry) || !("last_declared" in entry)) bad();
    const switchCount = entry.switch_count;
    if (typeof switchCount !== "number" || !Number.isSafeInteger(switchCount) || switchCount < 0 || switchCount > MAX_SWITCHES) bad();
    const last = entry.last_declared;
    const lastDeclared = isObject(last) && isDeclaredValue(last) ? last : user(last);
    const current = entry.current;
    const slot: ReadSlot = { current: readRedacted && isObject(current) && isDeclaredValue(current) ? current : user(current), lastDeclared, switchCount: switchCount as number };
    if (!possibleSlot(slot, lastCardProof)) bad();
    slots.set(row.platform, slot);
  }
  const kept: Account[] = [];
  const redactedUnknown: CardStateResponse["redactedUnknown"] = [];
  for (const id of Object.keys(entries).sort()) {
    if (known.has(id)) continue;
    const e = entries[id];
    if (!isObject(e) || !("current" in e)) bad();
    const current = (e as Record<string, unknown>).current;
    if (current === null) continue;
    if (isPlatformId(id) && isObject(current) && isDeclaredValue(current) && lastCardProof !== null) {
      redactedUnknown.push(Object.freeze({ platform: id, commitment: current.commitment }));
      continue;
    }
    if (!isPlatformId(id) || !isAnyUsername(current)) bad();
    // An account means a valid record of the card.
    if (lastCardProof === null) bad();
    kept.push(Object.freeze({ platform: id, username: current as string }));
  }
  return { lastCardProof, proofsOnLastDate, dailyLimit, slots, kept, redactedUnknown, count: b.count as number };
}

/** The fields of a record except `seq` (spec/record.md). */
export interface Submission {
  scope_string: string;
  scoped_id: string;
  /** The whole list, in ascending order of platform, each platform at most once. */
  accounts: SaltedAccount[];
  challenge: string;
  issuer: "G2" | "G3";
  smt_root: string;
  circuit: string;
  proof: string;
}

/** One element of the answer's `kinds`: what the server says the record is on one platform. */
export interface AcceptedKind {
  platform: string;
  kind: Kind;
  /** The account: the list's for that platform, or for `withdraw` the one withdrawn. null when the name was redacted. */
  username: string | null;
  /**
   * `account_cards`: the cards whose `current` on that platform is this
   * account once the record is applied. Only says whether other cards
   * declare it too; the device cannot check it, and a wrong number cannot
   * identify the cardholder. null if the element has none, or not a count:
   * the record is in the proof log already, so this field alone does not stop
   * the card proof.
   */
  accountCards: number | null;
}

/**
 * The answer to a submission with status 201: the record is in the proof log.
 * An answer whose body the device cannot read (no `seq` or `record_hash` in
 * their form) is still a 201: `seq`, `recordHash`, `ordinal`, `cardImageVersion`, `facePermit`, `facePermitExpires` and `kinds` are then null,
 * and the screen says only that the record was made
 * (docs/api/card-proof.md: "says only that the list was recorded").
 */
export interface Accepted {
  seq: number | null;
  recordHash: string | null;
  /**
   * `ordinal`: the card's ordinal (spec/record-rules.md, "The ordinal"), only
   * for the text suggested for sharing. null if it is not a count of at
   * least 1: that text then has no number (spec/records-response.md).
   */
  ordinal: number | null;
  /**
   * `card_image_version`: the version of the card page's link preview, only
   * for the link suggested for sharing (`?v=`). null if it is not 1 to 64
   * characters of 0-9a-f: that link then has no version
   * (spec/records-response.md).
   */
  cardImageVersion: string | null;
  /**
   * `face_permit`: the permit to choose a face for the card until it
   * expires (docs/api/card-proof.md, `card-face`), held in memory as it came
   * and never stored by this page. null if it is not 1 to 128 characters of
   * 0-9, a-f and `.`, or the server gave none (spec/records-response.md).
   */
  facePermit: string | null;
  /**
   * `face_permit_expires`: the moment the permit expires, in seconds since
   * the epoch. null if it is not a count from 1, or there is no permit
   * (spec/records-response.md). This page does not read it: it holds a
   * permit no longer than the page is open.
   */
  facePermitExpires: number | null;
  /**
   * `kinds`, in ascending order of platform; null if the device cannot read
   * it (not a non-empty list of readable elements in that order, or a kind it
   * does not know). The record is in the proof log by then: the device then says
   * only that the list was recorded (docs/api/card-proof.md).
   */
  kinds: AcceptedKind[] | null;
}

/** An answer of which nothing is told: a 201 all the same (Accepted). */
export const NOTHING_TOLD: Readonly<Accepted> = Object.freeze({ seq: null, recordHash: null, ordinal: null, cardImageVersion: null, facePermit: null, facePermitExpires: null, kinds: null });

const KINDS: readonly string[] = ["first", "refresh", "switch", "withdraw"];

function readKinds(x: unknown): AcceptedKind[] | null {
  if (!Array.isArray(x) || x.length === 0) return null;
  const out: AcceptedKind[] = [];
  for (const e of x as unknown[]) {
    if (!isObject(e) || !isPlatformId(e.platform) || typeof e.kind !== "string" || !KINDS.includes(e.kind)) return null;
    const hidden = e.kind === "withdraw" && !("username" in e) && validCommitment(e.commitment);
    if (!hidden && ("commitment" in e || !isAnyUsername(e.username))) return null;
    if (out.length > 0 && !(out[out.length - 1]!.platform < e.platform)) return null;
    const n = e.account_cards;
    out.push({ platform: e.platform, kind: e.kind as Kind, username: typeof e.username === "string" ? e.username : null, accountCards: !hidden && Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : null });
  }
  return out;
}

/**
 * `POST /api/v1/records`. `deviceId` is the card proof device ID (counts.ts;
 * ADR-0039), which the request carries beside the record: the server keeps
 * it with the request in its connection log, and not in the record. The
 * early-access code, if there is one, goes in a header (requestChallenge).
 */
export async function submitRecord(fetchFn: Fetch, s: Submission, deviceId: string | null = null, earlyAccessCode: string | null = null): Promise<Accepted> {
  // Keys in the order of spec/record.md; an account's keys platform, then username.
  const body = JSON.stringify({
    scope_string: s.scope_string,
    scoped_id: s.scoped_id,
    accounts: s.accounts.map(({ platform, username, salt }) => ({ platform, username, salt })),
    challenge: s.challenge,
    issuer: s.issuer,
    smt_root: s.smt_root,
    circuit: s.circuit,
    proof: s.proof,
    ...(deviceId !== null && { device_id: deviceId }),
  });
  let b: Record<string, unknown>;
  try {
    b = await request(fetchFn, "/api/v1/records", { method: "POST", body, headers: earlyAccessHeaders(earlyAccessCode) }, 201);
  } catch (e) {
    // A 201 is a record in the proof log, whatever its body: not a failure (Accepted).
    if (e instanceof ServerError && e.status === 201) return { ...NOTHING_TOLD };
    throw e;
  }
  const seq = Number.isSafeInteger(b.seq) && (b.seq as number) >= 1 ? (b.seq as number) : null;
  const recordHash = typeof b.record_hash === "string" && /^[0-9a-f]{64}$/.test(b.record_hash) ? b.record_hash : null;
  // An answer of which seq or record_hash cannot be read is one the device cannot read: nothing of it is told.
  if (seq === null || recordHash === null) return { ...NOTHING_TOLD };
  const ordinal = Number.isSafeInteger(b.ordinal) && (b.ordinal as number) >= 1 ? (b.ordinal as number) : null;
  const cardImageVersion = imageVersionOf(b.card_image_version);
  const facePermit = typeof b.face_permit === "string" && /^[0-9a-f.]{1,128}$/.test(b.face_permit) ? b.face_permit : null;
  const facePermitExpires = facePermit !== null && Number.isSafeInteger(b.face_permit_expires) && (b.face_permit_expires as number) >= 1 ? (b.face_permit_expires as number) : null;
  // kinds and account_cards are only told to the cardholder (Accepted.kinds).
  return { seq, recordHash, ordinal, cardImageVersion, facePermit, facePermitExpires, kinds: readKinds(b.kinds) };
}

/** A static file of the mirror, as bytes. */
export async function getBytes(fetchFn: Fetch, path: string, parent?: AbortSignal): Promise<Uint8Array> {
  return withTimeout(FILE_TIMEOUT_MS, async (signal) => {
    let res: Response;
    try {
      res = await fetchFn(path, { method: "GET", signal });
    } catch {
      throw new ServerError("network", 0);
    }
    signal.throwIfAborted();
    if (res.status !== 200) throw new ServerError("http_" + res.status, res.status);
    try {
      return new Uint8Array(await res.arrayBuffer());
    } catch {
      throw new ServerError("network", 0);
    }
  }, parent);
}

// The faces of a card (docs/api/card-proof.md: faces, card-page,
// face-preview, card-face). The short ID goes in a request's body, never in
// its address (#736, 定了的, 25; ADR-0039).

/** A face of the list (`faces`): its code, name and credit as the card page writes them, where the credit leads, its thumbnail's path on this site. */
export interface FaceItem {
  code: string;
  name: string;
  credit: string;
  /** An https: address, or null for a credit with no link. */
  creditUrl: string | null;
  thumbnail: string;
  designerSeesUse: boolean;
}

/** A face as `card-page` gives the one a card is drawn with. */
export type CardFace = Omit<FaceItem, "thumbnail" | "designerSeesUse">;

/** The list of faces as the screens show it: the faces, the categories in order, the row under 你的島民證明 in order. */
export interface FaceList {
  faces: FaceItem[];
  categories: { code: string; name: string; faces: string[] }[];
  row: string[];
}

const FACE_CODE = /^[a-z0-9-]{1,40}$/;
/** A thumbnail's path: on this site, of plain characters (not // nor a scheme). */
const SITE_PATH = /^\/[A-Za-z0-9._-][A-Za-z0-9._/-]{0,199}$/;
const isText = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 200;

function readCardFace(x: unknown): CardFace | null {
  if (!isObject(x) || typeof x.code !== "string" || !FACE_CODE.test(x.code) || !isText(x.name) || !isText(x.credit)) return null;
  let creditUrl: string | null = null;
  if (typeof x.credit_url === "string") {
    try {
      // Only an https: address is a link; anything else is a credit with no link.
      if (new URL(x.credit_url).protocol === "https:") creditUrl = x.credit_url;
    } catch {
      creditUrl = null;
    }
  }
  return { code: x.code, name: x.name, credit: x.credit, creditUrl };
}

/**
 * `GET /api/v1/faces`. A face that cannot be read is left out, and so is a
 * code in `categories` or `row` that is not one of the faces; a field the
 * device does not know is ignored. Whatever else is not in its form is
 * `malformed_response`.
 */
export async function requestFaces(fetchFn: Fetch): Promise<FaceList> {
  const b = await request(fetchFn, "/api/v1/faces", { method: "GET" }, 200);
  if (!Array.isArray(b.faces) || !Array.isArray(b.categories) || !Array.isArray(b.row)) throw unreadable(b, 200);
  const faces: FaceItem[] = [];
  for (const x of b.faces) {
    const f = readCardFace(x);
    if (f === null || !isObject(x) || typeof x.thumbnail !== "string" || !SITE_PATH.test(x.thumbnail) || faces.some((g) => g.code === f.code)) continue;
    faces.push({ ...f, thumbnail: x.thumbnail, designerSeesUse: x.designer_sees_use === true });
  }
  const known = new Set(faces.map((f) => f.code));
  const codes = (x: unknown): string[] => (Array.isArray(x) ? [...new Set(x.filter((c): c is string => typeof c === "string" && known.has(c)))] : []);
  const categories = b.categories.flatMap((c) => {
    if (!isObject(c) || typeof c.code !== "string" || !isText(c.name)) return [];
    const list = codes(c.faces);
    return list.length > 0 ? [{ code: c.code, name: c.name, faces: list }] : [];
  });
  return { faces, categories, row: codes(b.row) };
}

/** What `card-page` tells the screens of faces: the face the card is drawn with now (null for the one the server draws itself), and its link preview's version. */
export interface CardPage {
  switchesLeft?: number;
  face: CardFace | null;
  cardImageVersion: string | null;
  displayStop?: "account_owner" | "other" | "redacted";
}

/**
 * `POST /api/v1/card-page`, the short ID in the body. A short ID is not
 * certain to be one card's: the card is the one of `ordinal`, which is one
 * card's. With no ordinal (the submission's answer had none), the only card;
 * of several it cannot be told, which is `malformed_response`, as is an
 * answer without the card, and a redacted card whose `account` is not null
 * (#1302).
 */
export async function requestCardPage(fetchFn: Fetch, shortId: string, ordinal: number | null): Promise<CardPage> {
  const b = await request(fetchFn, "/api/v1/card-page", { method: "POST", body: JSON.stringify({ short_id: shortId }) }, 200);
  const cards = (Array.isArray(b.cards) ? b.cards : []).filter(isObject).filter((c) => ordinal === null || c.ordinal === ordinal);
  const card = cards.length === 1 ? cards[0] : undefined;
  if (card === undefined) throw unreadable(b, 200);
  const displayStop = card.display_stop;
  if (displayStop === "redacted" && card.account !== null) throw unreadable(b, 200);
  if (displayStop === "account_owner" || displayStop === "other") return { displayStop, face: null, cardImageVersion: null };
  return {
    ...(displayStop === "redacted" && typeof card.switches_left === "number" && Number.isInteger(card.switches_left) && card.switches_left >= 0 && card.switches_left <= MAX_SWITCHES && { switchesLeft: card.switches_left }),
    face: readCardFace(card.face), cardImageVersion: imageVersionOf(card.card_image_version),
    ...(displayStop === "redacted" ? { displayStop } : {}),
  };
}

export type AccountDisplay = { selection: null | "none" } | { selection: "only"; visibleCard: string | null };

/** The account is the entire request. The device compares a publicly visible card locally. */
export async function requestAccountDisplay(fetchFn: Fetch, account: string): Promise<AccountDisplay> {
  const b = await request(fetchFn, "/api/v1/account-display", { method: "POST", body: JSON.stringify({ account }) }, 200, 3_000);
  if (b.selection === null || b.selection === "none") return { selection: b.selection };
  if (b.selection === "only" && (b.visible_card === null ||
      (typeof b.visible_card === "string" && parseScopedId(b.visible_card) !== null))) {
    return { selection: "only", visibleCard: b.visible_card };
  }
  throw unreadable(b, 200);
}

/**
 * `POST /api/v1/card-face`: chooses `face` with the permit. The version of
 * the card's link preview with it; an answer without one is
 * `malformed_response`. `permit_expired`, `permit_unknown` and the others
 * are ServerErrors.
 */
export async function chooseFace(fetchFn: Fetch, o: { scopeString: string; scopedId: string; permit: string; face: string }): Promise<string> {
  const body = JSON.stringify({ scope_string: o.scopeString, scoped_id: o.scopedId, face_permit: o.permit, face: o.face });
  // keepalive: it may be sent as the page is being left (src/ui/face-choosing.ts).
  const b = await request(fetchFn, "/api/v1/card-face", { method: "POST", body, keepalive: true }, 200);
  const version = imageVersionOf(b.card_image_version);
  if (version === null) throw unreadable(b, 200);
  return version;
}

/** An image the server draws: a PNG with status 200, or the ServerError of its answer. */
async function requestImage(fetchFn: Fetch, path: string, init: { method: "GET" | "POST"; body?: string }): Promise<Blob> {
  return withTimeout(API_TIMEOUT_MS, async (signal) => {
    let res: Response;
    try {
      res = await fetchFn(path, { ...init, signal });
    } catch {
      throw new ServerError("network", 0);
    }
    if (res.status !== 200) {
      let code = "http_" + res.status;
      try {
        const body: unknown = await res.json();
        if (isObject(body) && typeof body.error === "string" && /^[a-z_]{1,40}$/.test(body.error)) code = body.error;
      } catch {
        // no JSON: the status
      }
      throw new ServerError(code, res.status, requestIdOf(res));
    }
    if (res.headers.get("Content-Type") !== "image/png") throw new ServerError("malformed_response", res.status, requestIdOf(res));
    try {
      return await res.blob();
    } catch {
      throw new ServerError("network", 0);
    }
  });
}

/** `POST /api/v1/face-preview`: the card of the short ID drawn with `face`, the short ID in the body. */
export function requestFacePreview(fetchFn: Fetch, shortId: string, face: string): Promise<Blob> {
  return requestImage(fetchFn, "/api/v1/face-preview", { method: "POST", body: JSON.stringify({ short_id: shortId, face }) });
}

