// The per-IP limits of the studio (ADR-0026, the third layer): Workers' Rate
// Limiting binding, a class of the studio's own for every request
// (RATE_STUDIO) and another for the requests that ask for a code or try one
// (RATE_STUDIO_CODES), each with its limit in wrangler.jsonc. Counted apart
// from the back end's classes: the studio's requests never use up a card
// holder's, nor the other way round.
//
// What a request is counted as is the back end's own reading of an address
// (worker/src/rate-limit.ts, `networkOf`): an IPv4 address by itself, an
// IPv6 address by its /64. A request without an address, or from this
// computer itself, is not counted. Nothing is written for a request that is
// turned away, and nothing here keeps an address.
import { networkOf } from "../../worker/src/rate-limit.ts";

/** The classes of request that are counted apart. */
export type RateClass = "studio" | "codes";

const BINDINGS = { studio: "RATE_STUDIO", codes: "RATE_STUDIO_CODES" } as const satisfies Record<RateClass, string>;

/** The period of every binding, in seconds, and so what `Retry-After` says. */
export const RETRY_AFTER_SECONDS = 60;

/** The network a request came from (`networkOf`), or null for one that is not counted: no address, no address at all in the text, or this computer's own. */
export function networkOfRequest(request: Request): string | null {
  const ip = request.headers.get("CF-Connecting-IP");
  const network = ip === null ? null : networkOf(ip);
  return network === null || network.startsWith("127.") || network === "0:0:0:0::/64" ? null : network;
}

/**
 * Whether this request is within its class's limit, and counts it. A request
 * that is not counted is. If the binding fails, the request is let through,
 * and one line in the live log says which class is not limited.
 */
export async function withinLimit(env: Env, kind: RateClass, request: Request): Promise<boolean> {
  const network = networkOfRequest(request);
  if (network === null) return true;
  try {
    return (await env[BINDINGS[kind]].limit({ key: `${kind}:${network}` })).success;
  } catch (e) {
    console.error(JSON.stringify({ event: "rate_limit_unavailable", class: kind, error: e instanceof Error ? e.name : "unknown" }));
    return true;
  }
}
