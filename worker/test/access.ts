// Access JWTs for the tests of the admin (test/admin.test.ts): a key of the
// test's own, made here, signs them, and the test build is told to trust it
// (`TestWorker.setAccessCerts`, test build `PUT /__test/access-certs`) in
// place of the team domain's. The claims are the ones Access sends
// (https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/,
// read 2026-11-29; worker/README.md, "service token 和一般登入在 JWT 裡怎麼分").
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import { unstable_readConfig } from "wrangler";
import { WORKER_DIR } from "./build.ts";

/** The admin's setting in wrangler.jsonc's test environment: what a JWT must be of. */
export const ADMIN = unstable_readConfig({ config: join(WORKER_DIR, "wrangler.jsonc"), env: "test" }, { hideWarnings: true }).vars.ADMIN as { host: string; team_domain: string; aud: string };

const RS256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

export interface SigningKey {
  readonly kid: string;
  readonly privateKey: webcrypto.CryptoKey;
  /** Its public half as the team domain's certs list it. */
  readonly jwk: Record<string, unknown>;
}

/** A new RSA key of 2,048 bits, named `kid`. */
export async function signingKey(kid: string): Promise<SigningKey> {
  const pair = await webcrypto.subtle.generateKey({ ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"]);
  const { n, e } = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  return { kid, privateKey: pair.privateKey, jwk: { kid, kty: "RSA", alg: "RS256", use: "sig", e, n } };
}

/** What `<team_domain>/cdn-cgi/access/certs` answers with these keys. */
export const certsOf = (...keys: readonly SigningKey[]): unknown => ({ keys: keys.map((k) => k.jwk), public_cert: { kid: keys[0]?.kid, cert: "" }, public_certs: [] });

const b64url = (bytes: Uint8Array | string): string => Buffer.from(bytes).toString("base64url");

/** The claims of a maintainer's JWT at `time`, valid for a month, as Access makes them for one who logged in with a one-time PIN. */
export function maintainerClaims(time: Date): Record<string, unknown> {
  const iat = Math.floor(time.getTime() / 1000);
  return {
    aud: [ADMIN.aud],
    email: "maintainer@example.com",
    exp: iat + 2_628_000,
    iat,
    nbf: iat,
    iss: ADMIN.team_domain,
    type: "app",
    identity_nonce: "nonce",
    sub: "7335d417-61da-459d-899c-0a01c76a2f94",
    country: "TW",
  };
}

/** The claims of a service token's JWT at `time` (README.md, "service token 和一般登入在 JWT 裡怎麼分"). */
export function serviceTokenClaims(time: Date): Record<string, unknown> {
  const iat = Math.floor(time.getTime() / 1000);
  return { type: "app", aud: [ADMIN.aud], iss: ADMIN.team_domain, common_name: "0123456789abcdef0123456789abcdef.access", sub: "", iat, exp: iat + 2_628_000, policy_id: "policy" };
}

/** A JWT of `claims`, signed with `key`; `header` in place of the usual one if given. */
export async function accessJwt(key: SigningKey, claims: Record<string, unknown>, header: Record<string, unknown> = { alg: "RS256", kid: key.kid, typ: "JWT" }): Promise<string> {
  const signed = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = new Uint8Array(await webcrypto.subtle.sign(RS256, key.privateKey, new TextEncoder().encode(signed)));
  return `${signed}.${b64url(signature)}`;
}
