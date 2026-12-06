// Who sent a request that came through Cloudflare Access (worker/docs/admin.md,
// "網域和登入"): the Worker checks the JWT Access puts in
// `Cf-Access-Jwt-Assertion` itself, as https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
// says (read 2026-11-29). Access in front of the domain is the first check;
// this one holds when Access is set wrong or a request comes in some other
// way.
//
// Two Workers check a JWT with this one file, each for an Access application
// of its own: the back end's admin (admin/access.ts) and the designers'
// studio's review pages (studio/src/review/access.ts, ADR-0043). It touches
// no binding and reads no setting: the clock and the way to the team
// domain's keys are the caller's (`accessVerifier`), and the keys kept are
// that caller's alone.
//
// A JWT is accepted only if all of these hold, and is refused otherwise:
//
//   - three parts of base64url; a header of `alg` RS256 and a `kid`
//   - the key of that `kid` is among the team domain's keys
//     (`<team_domain>/cdn-cgi/access/certs`), and the signature is its
//   - `iss` is the team domain; `aud` holds the application's AUD
//   - `exp` is later than now; `nbf`, if there is one, is not later than now
//   - it is one of two kinds (README.md, "service token 和一般登入在 JWT 裡怎麼分"):
//     a maintainer's, who logged in, with an `email` and a `sub` that are not
//     empty and no `common_name`; or the AI's, by a service token, with a
//     `common_name` that is not empty (the token's Client ID), a `sub` that
//     is empty and no `email`. A JWT of neither, or of something of both, is
//     refused. What each may do is the caller's table of routes'.
//
// The keys are read from the team domain, never written here: Access
// rotates them every six weeks. They are kept in the isolate's memory for
// an hour; a `kid` that is not among them makes the Worker read them again,
// at most once a minute, so that JWTs with made-up `kid`s cannot make it ask
// the team domain on every request. When they cannot be read again, the ones
// kept are used for a day after they were read, and no longer.

/** Who may ask a route: a maintainer, or the AI by a service token. */
export type Who = "maintainer" | "ai";

/** The Access application a JWT must be of. */
export interface AccessApp {
  /** The Zero Trust team domain, e.g. `https://steep-sea-44e4.cloudflareaccess.com`: the JWT's `iss`, and where its keys are read from. */
  readonly team_domain: string;
  /** The application's AUD, 64 hexadecimal digits: what the JWT's `aud` must hold. */
  readonly aud: string;
}

/** What a verifier is made of: the caller's own, so that a test build puts its own in their place. */
export interface AccessTarget {
  /** Asks the team domain for its keys: `url` is `<team_domain>/cdn-cgi/access/certs`. */
  certs(url: string): Promise<Response>;
  /** The time. */
  now(): Date;
  /** The `event` of the line of the live log that says the keys could not be read again. */
  readonly notReadEvent: string;
}

/** A maintainer, who logged in with a one-time PIN. */
export interface Maintainer {
  readonly kind: "maintainer";
  readonly email: string;
}

/** The AI on a maintainer's computer, by a service token (ADR-0041). */
export interface ServiceToken {
  readonly kind: "ai";
}

/** Who a request is from, when its JWT is accepted. */
export type Identity = Maintainer | ServiceToken;

/** How long the keys read are used before they are read again: an hour. */
const KEYS_KEPT_MS = 60 * 60 * 1000;
/** How soon after one reading of the keys another may be made for a `kid` not among them: a minute. */
const KEYS_READ_AGAIN_MS = 60 * 1000;
/**
 * For how long keys read are used at most when they cannot be read again: a
 * day. After that the caller answers 500 until the team domain answers; a key
 * Access rotated away from is not trusted for as long as it does not.
 */
const KEYS_USED_AT_MOST_MS = 24 * 60 * 60 * 1000;

interface Keys {
  /** The team domain they are of. */
  readonly team: string;
  readonly byKid: ReadonlyMap<string, CryptoKey>;
  /** When they were read, by `now()`. */
  readonly read: number;
}

const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

/** The team domain's keys, by `kid`: the RSA keys of `keys` in its certs (other members and other keys are left out). */
async function readKeys(certs: AccessTarget["certs"], team: string): Promise<Map<string, CryptoKey>> {
  const res = await certs(`${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`the team domain's certs answered ${res.status}`);
  const body: unknown = await res.json();
  const list = typeof body === "object" && body !== null ? (body as { keys?: unknown }).keys : undefined;
  if (!Array.isArray(list)) throw new Error("the team domain's certs have no keys");
  const byKid = new Map<string, CryptoKey>();
  for (const jwk of list as unknown[]) {
    if (typeof jwk !== "object" || jwk === null) continue;
    const { kid, kty, n, e } = jwk as Record<string, unknown>;
    if (typeof kid !== "string" || kty !== "RSA" || typeof n !== "string" || typeof e !== "string") continue;
    byKid.set(kid, await crypto.subtle.importKey("jwk", { kty: "RSA", n, e, alg: "RS256", ext: true }, RS256, false, ["verify"]));
  }
  return byKid;
}

const base64url = (part: string): Uint8Array<ArrayBuffer> | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(part)) return null;
  try {
    const bin = atob(part.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (part.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};

const objectOf = (bytes: Uint8Array | null): Record<string, unknown> | null => {
  if (bytes === null) return null;
  try {
    const v: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes));
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * A verifier of `target`'s: the function that says who sent a request, with
 * the keys it keeps. One to a Worker, made once (the keys are kept in it).
 */
export function accessVerifier(target: AccessTarget): (request: Request, app: AccessApp) => Promise<Identity | null> {
  let keys: Keys | null = null;
  /** When the keys were last asked for, read or not, by `now()`. */
  let lastAsked = -Infinity;

  /**
   * The key of `kid`, from the keys kept or read again (see above), or null for
   * none. Throws if they cannot be read and none are kept. While none are kept
   * (an isolate that has just started, or one whose keys are more than a day
   * old), every request reads them itself: no promise is shared between
   * requests, and none is refused for another's read still running.
   */
  async function keyOf(team: string, kid: string): Promise<CryptoKey | null> {
    const time = target.now().getTime();
    const kept = keys !== null && keys.team === team && time - keys.read < KEYS_USED_AT_MOST_MS ? keys : null;
    if (kept !== null && time - kept.read < KEYS_KEPT_MS && kept.byKid.has(kid)) return kept.byKid.get(kid)!;
    if (kept !== null && time - lastAsked < KEYS_READ_AGAIN_MS) return kept.byKid.get(kid) ?? null;
    lastAsked = time;
    try {
      keys = { team, byKid: await readKeys(target.certs, team), read: time };
    } catch (e) {
      // Keys kept from before still count, for a day: Access keeps a key it rotated away from valid for a while.
      if (kept === null) throw e;
      console.error(JSON.stringify({ event: target.notReadEvent, error: e instanceof Error ? e.name : "unknown" }));
      return kept.byKid.get(kid) ?? null;
    }
    return keys.byKid.get(kid) ?? null;
  }

  /**
   * Who sent `request`, by its Access JWT (see above), or null if it is not
   * accepted. Throws only if the team domain's keys cannot be read and none
   * are kept: the caller then answers 500, not that the JWT is wrong.
   */
  return async function identityOf(request: Request, app: AccessApp): Promise<Identity | null> {
    const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
    if (jwt === null) return null;
    const parts = jwt.split(".");
    if (parts.length !== 3) return null;
    const [h, p, s] = parts as [string, string, string];
    const header = objectOf(base64url(h));
    const claims = objectOf(base64url(p));
    const signature = base64url(s);
    if (header === null || claims === null || signature === null) return null;
    if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
    const key = await keyOf(app.team_domain, header.kid);
    if (key === null) return null;
    if (!(await crypto.subtle.verify(RS256, key, signature, new TextEncoder().encode(`${h}.${p}`)))) return null;
    if (claims.iss !== app.team_domain) return null;
    const aud = claims.aud;
    if (!(aud === app.aud || (Array.isArray(aud) && aud.includes(app.aud)))) return null;
    const seconds = target.now().getTime() / 1000;
    if (typeof claims.exp !== "number" || !(claims.exp > seconds)) return null;
    if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > seconds)) return null;
    const filled = (v: unknown): v is string => typeof v === "string" && v !== "";
    if (filled(claims.email) && filled(claims.sub) && claims.common_name === undefined) return { kind: "maintainer", email: claims.email };
    if (filled(claims.common_name) && claims.sub === "" && claims.email === undefined) return { kind: "ai" };
    return null;
  };
}
