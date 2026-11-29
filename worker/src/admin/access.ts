// Who sent a request to the admin (ADR-0041, "Worker 自己再驗一次"): the
// Worker checks the JWT Cloudflare Access puts in `Cf-Access-Jwt-Assertion`
// itself, as https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
// says (read 2026-11-29). Access in front of the domain is the first check;
// this one holds when Access is set wrong or a request comes in some other
// way.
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
//     refused. What each may do is the table of routes' (routes.ts).
//
// The keys are read from the team domain, never written here: Access
// rotates them every six weeks. They are kept in the isolate's memory for
// an hour; a `kid` that is not among them makes the Worker read them again,
// at most once a minute, so that JWTs with made-up `kid`s cannot make it ask
// the team domain on every request. When they cannot be read again, the ones
// kept are used for a day after they were read, and no longer.
import { accessCerts, now } from "#target";
import type { AdminSetting } from "./setting.ts";
import type { Who } from "./routes.ts";

/** A maintainer, who logged in with a one-time PIN. */
export interface Maintainer {
  readonly kind: Extract<Who, "maintainer">;
  readonly email: string;
}

/** The AI on a maintainer's computer, by the admin's service token (ADR-0041). */
export interface ServiceToken {
  readonly kind: Extract<Who, "ai">;
}

/** Who a request is from, when its JWT is accepted. */
export type Identity = Maintainer | ServiceToken;

/** How long the keys read are used before they are read again: an hour. */
const KEYS_KEPT_MS = 60 * 60 * 1000;
/** How soon after one reading of the keys another may be made for a `kid` not among them: a minute. */
const KEYS_READ_AGAIN_MS = 60 * 1000;
/**
 * For how long keys read are used at most when they cannot be read again: a
 * day. After that the admin answers 500 until the team domain answers; a key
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

let keys: Keys | null = null;
/** When the keys were last asked for, read or not, by `now()`. */
let lastAsked = -Infinity;

const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

/** The team domain's keys, by `kid`: the RSA keys of `keys` in its certs (other members and other keys are left out). */
async function readKeys(team: string): Promise<Map<string, CryptoKey>> {
  const res = await accessCerts(`${team}/cdn-cgi/access/certs`);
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

/**
 * The key of `kid`, from the keys kept or read again (see above), or null for
 * none. Throws if they cannot be read and none are kept. While none are kept
 * (an isolate that has just started, or one whose keys are more than a day
 * old), every request reads them itself: no promise is shared between
 * requests, and none is refused for another's read still running.
 */
async function keyOf(team: string, kid: string): Promise<CryptoKey | null> {
  const time = now().getTime();
  const kept = keys !== null && keys.team === team && time - keys.read < KEYS_USED_AT_MOST_MS ? keys : null;
  if (kept !== null && time - kept.read < KEYS_KEPT_MS && kept.byKid.has(kid)) return kept.byKid.get(kid)!;
  if (kept !== null && time - lastAsked < KEYS_READ_AGAIN_MS) return kept.byKid.get(kid) ?? null;
  lastAsked = time;
  try {
    keys = { team, byKid: await readKeys(team), read: time };
  } catch (e) {
    // Keys kept from before still count, for a day: Access keeps a key it rotated away from valid for a while.
    if (kept === null) throw e;
    console.error(JSON.stringify({ event: "admin_access_keys_not_read", error: e instanceof Error ? e.name : "unknown" }));
    return kept.byKid.get(kid) ?? null;
  }
  return keys.byKid.get(kid) ?? null;
}

const base64url = (part: string): Uint8Array | null => {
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
 * Who sent `request`, by its Access JWT (see above), or null if it is not
 * accepted. Throws only if the team domain's keys cannot be read and none
 * are kept: the admin then answers 500, not that the JWT is wrong.
 */
export async function identityOf(request: Request, setting: AdminSetting): Promise<Identity | null> {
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
  const key = await keyOf(setting.team_domain, header.kid);
  if (key === null) return null;
  if (!(await crypto.subtle.verify(RS256, key, signature, new TextEncoder().encode(`${h}.${p}`)))) return null;
  if (claims.iss !== setting.team_domain) return null;
  const aud = claims.aud;
  if (!(aud === setting.aud || (Array.isArray(aud) && aud.includes(setting.aud)))) return null;
  const seconds = now().getTime() / 1000;
  if (typeof claims.exp !== "number" || !(claims.exp > seconds)) return null;
  if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > seconds)) return null;
  const filled = (v: unknown): v is string => typeof v === "string" && v !== "";
  if (filled(claims.email) && filled(claims.sub) && claims.common_name === undefined) return { kind: "maintainer", email: claims.email };
  if (filled(claims.common_name) && claims.sub === "" && claims.email === undefined) return { kind: "ai" };
  return null;
}
