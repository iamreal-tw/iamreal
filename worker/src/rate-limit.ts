// The per-IP limits of ADR-0026, its third layer: Workers' Rate Limiting
// binding, one binding to a class of request, each with its own limit in
// wrangler.jsonc ("ratelimits"). What the binding counts is a key this
// file makes: the class and where the request came from. Below them, the
// site-wide limit, which is not a binding (`withinStarts`, starts.ts).
//
// - An IPv4 address is counted by itself; an IPv6 address by its /64, since
//   one machine usually has a whole /64 to take addresses from.
// - The classes are counted apart: a network that is stopped from one is
//   not stopped from another.
// - A request without an address, or from this computer itself (the
//   loopback addresses), is not counted. On Cloudflare every request has
//   `CF-Connecting-IP`, and it is never a loopback address; a local
//   workerd gives a request that carries none the loopback address it came
//   from, so the Worker run on a developer's computer, and a card proof
//   with a real card against it, are not limited.
//
// The binding answers yes or no and nothing else: not how many requests are
// left, nor when the count starts again. Its period here is 60 seconds, so
// a request that is turned away is told to come back in 60 (`Retry-After`),
// which is the longest it can take. The count is Cloudflare's and
// approximate
// (https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/):
// the limits stop one source's flood, they do not meter anyone. Measured on
// the test site, the count is one to each of Cloudflare's machines, not one
// to each location: 50 requests over one connection were turned away from
// the 30th on, 100 that each opened a connection were all let through. So
// these limits stop a network that sends many requests over one
// connection; one that opens a connection for each is for the WAF's rule,
// the second layer of ADR-0026 (README.md, "限流").
//
// Nothing is written for a request that is turned away, here or in the
// connection log (ADR-0022).

import { isLoopback, networkOf } from "./network.ts";

export { networkOf };

/** The classes of request that are counted apart. */
export type RateClass = "challenges" | "card_state" | "records" | "card_face" | "public_reads" | "pages" | "counts" | "feedback" | "face_previews" | "card_pages";

/** The binding of each class (wrangler.jsonc, "ratelimits"). */
const BINDINGS: Readonly<Record<RateClass, "RATE_CHALLENGES" | "RATE_CARD_STATE" | "RATE_RECORDS" | "RATE_CARD_FACE" | "RATE_PUBLIC_READS" | "RATE_PAGES" | "RATE_COUNTS" | "RATE_FEEDBACK" | "RATE_FACE_PREVIEWS" | "RATE_CARD_PAGES">> = {
  challenges: "RATE_CHALLENGES",
  card_state: "RATE_CARD_STATE",
  records: "RATE_RECORDS",
  card_face: "RATE_CARD_FACE",
  public_reads: "RATE_PUBLIC_READS",
  pages: "RATE_PAGES",
  counts: "RATE_COUNTS",
  feedback: "RATE_FEEDBACK",
  face_previews: "RATE_FACE_PREVIEWS",
  card_pages: "RATE_CARD_PAGES",
};

/** The period of every binding, in seconds, and so what `Retry-After` says. */
export const RETRY_AFTER_SECONDS = 60;


/**
 * The key a request is counted under: its class and its network; null for
 * a request that is not counted (no address, a loopback address). One
 * function makes it, so that a later kind of key (a key issued to a caller
 * of a lookup API, ADR-0026) changes this and nothing else.
 */
export function rateKey(kind: RateClass, ip: string | null): string | null {
  const network = ip === null ? null : networkOf(ip);
  return network === null || isLoopback(network) ? null : `${kind}:${network}`;
}

/**
 * Whether this request is within its class's limit, and counts it. A
 * request that has no key is. If the binding fails or is not there, the
 * request is let through, and one line in the live log says which class
 * is not limited: a limit that cannot be asked must not stop everyone, and
 * must not go unnoticed either. The line has nothing of the request.
 */
export async function withinLimit(env: Env, kind: RateClass, request: Request): Promise<boolean> {
  const key = rateKey(kind, request.headers.get("CF-Connecting-IP"));
  if (key === null) return true;
  try {
    return (await env[BINDINGS[kind]].limit({ key })).success;
  } catch (e) {
    console.error(JSON.stringify({ event: "rate_limit_unavailable", class: kind, error: e instanceof Error ? e.name : "unknown" }));
    return true;
  }
}

/**
 * The site-wide limit of ADR-0026: how many card proofs may start in a
 * minute, whoever starts them, of which one network takes a few at most
 * (starts.ts). A card proof starts when the cardholder
 * presses the button that begins it, and the client then asks for
 * `GET /api/v1/config?start` (docs/api/card-proof.md); only that request
 * is counted here, not the other times a client asks for `config`. A
 * request whose network is not known is counted too, each one; the loopback
 * addresses a local workerd gives are a network like any other.
 *
 * Not a binding like the limits above: with one key for the whole site, the
 * binding's count on each of Cloudflare's machines let a minute's limit
 * through on every machine a request came in on (README.md, "全站的總量上限").
 * The count is kept by one Durable Object of its own (starts.ts), so it is
 * one for the whole site, every location together.
 */
const STARTS_OBJECT = "starts";

/** The most card proofs a minute may be set to let start. */
const MOST_STARTS_PER_MINUTE = 100_000;

/**
 * How many card proofs may start in a minute (`CARD_PROOF_STARTS_PER_MINUTE`,
 * wrangler.jsonc): plain digits, 0 to 100,000. Throws for anything else.
 */
function startsPerMinuteOf(env: Env): number {
  const set: unknown = (env as { CARD_PROOF_STARTS_PER_MINUTE?: unknown }).CARD_PROOF_STARTS_PER_MINUTE;
  if (typeof set !== "string" || !/^(0|[1-9][0-9]{0,5})$/.test(set) || Number(set) > MOST_STARTS_PER_MINUTE) throw new Error("CARD_PROOF_STARTS_PER_MINUTE is not a number of starts");
  return Number(set);
}

/**
 * Whether one more card proof may start this minute, and counts it. An
 * object that fails or is not there, or a setting that cannot be read, lets
 * it start, and says so in the live log, as a binding of the limits above
 * does. An overloaded object is one of those: the proof log's object, asked
 * next, answers `busy` itself when it is overloaded (api.ts).
 */
export async function withinStarts(env: Env, request: Request): Promise<boolean> {
  try {
    const perMinute = startsPerMinuteOf(env);
    const ip = request.headers.get("CF-Connecting-IP");
    return await env.STARTS.get(env.STARTS.idFromName(STARTS_OBJECT)).start(perMinute, ip === null ? null : networkOf(ip));
  } catch (e) {
    console.error(JSON.stringify({ event: "rate_limit_unavailable", class: "starts", error: e instanceof Error ? e.name : "unknown" }));
    return true;
  }
}

/**
 * Whether a call to the proof log's object was turned away because the
 * object is overloaded: Cloudflare sets `overloaded` on such an error, and
 * says not to retry it at once
 * (https://developers.cloudflare.com/durable-objects/best-practices/error-handling/).
 * The API answers `503` `busy` and a page answers the page of too many
 * people (ADR-0026, "Durable Object 撐不住時").
 */
export function isOverloaded(e: unknown): boolean {
  for (let x: unknown = e, depth = 0; typeof x === "object" && x !== null && depth < 4; x = (x as { cause?: unknown }).cause, depth++) {
    if ((x as { overloaded?: unknown }).overloaded === true) return true;
  }
  return false;
}
