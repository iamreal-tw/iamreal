// StoreKit and Get Transaction Info use the same signed transaction format.
// Only a verified original ID ever reaches the network. See docs/apple.md.
import { appleFetch, now } from "#target";
import { appleSigningKey } from "./apple-chain.ts";
import type { AppDomain } from "./app-domain-setting.ts";
import { parseJson } from "./json.ts";
import type { Purchase, Store, Verification } from "./store.ts";

const sandbox = "https://api.storekit-sandbox.apple.com/inApps/v1/transactions/";
const production = "https://api.storekit.apple.com/inApps/v1/transactions/";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const base64url = (v: Uint8Array) => btoa(String.fromCharCode(...v)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const encoded = (v: object) => base64url(encoder.encode(JSON.stringify(v)));

function decode(s: string) {
  const bytes = Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
  if (!s || base64url(bytes) !== s) throw new Error("Invalid encoding");
  return bytes;
}

type Settings = { bundleId: string; environment: string; perMinute: number; perDay: number };
type Signed = { purchase: Purchase; transactionId: string; revoked: boolean };

async function verifySigned(value: unknown, config: Settings): Promise<Signed | null> {
  if (typeof value !== "string" || value.length > 8192) return null;
  try {
    const parts = value.split(".");
    if (parts.length !== 3) return null;
    const header = parseJson(decoder.decode(decode(parts[0]!)));
    const payload = parseJson(decoder.decode(decode(parts[1]!)));
    const signature = decode(parts[2]!);
    if (!(header instanceof Map) || !(payload instanceof Map) || signature.length !== 64 ||
        header.get("alg") !== "ES256" || header.has("crit") || header.has("b64")) return null;
    const chain = header.get("x5c");
    const signed = payload.get("signedDate");
    if (!Array.isArray(chain) || !chain.every((s): s is string => typeof s === "string") ||
        typeof signed !== "number" || !Number.isSafeInteger(signed) || signed > now().getTime() + 60_000) return null;
    const key = await appleSigningKey(chain, signed);
    const input = encoder.encode(parts[0] + "." + parts[1]);
    if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, input)) return null;
    const tx = payload.get("originalTransactionId");
    const transactionId = payload.get("transactionId");
    const product = payload.get("productId");
    if (payload.get("bundleId") !== config.bundleId || payload.get("environment") !== config.environment ||
        payload.get("type") !== "Non-Consumable" || payload.get("inAppOwnershipType") !== "PURCHASED" ||
        typeof tx !== "string" || !tx || tx === "." || tx === ".." || typeof transactionId !== "string" ||
        !transactionId || typeof product !== "string" || !product) return null;
    const date = payload.get("revocationDate");
    if (date !== undefined && (typeof date !== "number" || !Number.isSafeInteger(date) || date < 0)) return null;
    return { purchase: { store: "apple", tx, product }, transactionId, revoked: date !== undefined };
  } catch {
    return null;
  }
}

function configurationError(): null {
  console.error('{"event":"purchase_apple_configuration_unavailable"}');
  return null;
}

export async function apple(env: Env): Promise<Store | null> {
  const config = env.APPLE as Settings;
  const test = env.PROOF_LOG_KIND === "test";
  const { APPLE_ISSUER_ID: iss, APPLE_KEY_ID: kid, APPLE_PRIVATE_JWK: jwk } = env as Env & {
    APPLE_ISSUER_ID?: string; APPLE_KEY_ID?: string; APPLE_PRIVATE_JWK?: string;
  };
  if (config == null && iss === undefined && kid === undefined && jwk === undefined) return null;
  if (!config || config.bundleId !== (test ? "tw.iamreal.app.test" : "tw.iamreal.app") ||
      config.environment !== (test ? "Sandbox" : "Production") ||
      !(env.APP_DOMAIN as AppDomain)?.apps?.some(a => a.id === config.bundleId) ||
      ![config.perMinute, config.perDay].every(n => Number.isSafeInteger(n) && n >= 0) || !iss || !kid || !jwk) {
    return configurationError();
  }

  // Import once per foreground request or scheduled batch. No scan work is
  // claimed if the key cannot be used to sign ES256 assertions.
  let key: CryptoKey;
  try {
    key = await crypto.subtle.importKey("jwk", JSON.parse(jwk), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  } catch {
    return configurationError();
  }

  const limits = env.STARTS.getByName("purchase-checks:apple");
  async function lookupRevocation({ tx, product }: Purchase, timeout = 5000): Promise<boolean> {
    const iat = Math.floor(now().getTime() / 1000);
    const data = encoded({ alg: "ES256", kid, typ: "JWT" }) + "." +
      encoded({ iss, iat, exp: iat + 300, aud: "appstoreconnect-v1", bid: config.bundleId });
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(data));
    const response = await appleFetch((test ? sandbox : production) + encodeURIComponent(tx), {
      method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeout),
      headers: { Authorization: "Bearer " + data + "." + base64url(new Uint8Array(sig)) },
    });
    if (response.status === 429) {
      const header = response.headers.get("Retry-After") ?? "";
      const retry = /^\d+$/.test(header) ? Number(header) : 0;
      const time = now().getTime();
      const latest = time + 3_600_000;
      if (retry > latest) console.error('{"event":"purchase_apple_retry_after_capped"}');
      await limits.pauseStore(retry > time ? Math.min(retry, latest) : time + 60_000);
      console.error('{"event":"purchase_apple_rate_limited"}');
    }
    if (response.status === 401 || response.status === 403) console.error('{"event":"purchase_apple_authorization_failed"}');
    if (response.status !== 200) throw new Error("Apple unavailable");
    const body = parseJson(await response.text());
    const original = body instanceof Map && await verifySigned(body.get("signedTransactionInfo"), config);
    if (!original || original.transactionId !== tx || original.purchase.tx !== tx || original.purchase.product !== product) {
      throw new Error("Unconfirmed original transaction");
    }
    return original.revoked;
  }

  return {
    name: "apple", limits: "atLookup",
    async verify(credential, product): Promise<Verification> {
      const signed = await verifySigned(credential, config);
      if (!signed) return { state: "invalid" };
      const { purchase } = signed;
      // The device may have an old snapshot. Only the signed lookup can
      // establish a new revocation. Never spend quota on a mismatched item.
      if (purchase.product !== product) return { state: "product_mismatch" };
      if (!await limits.purchase(config.perMinute, config.perDay)) return { state: "busy" };
      return { state: await lookupRevocation(purchase) ? "revoked" : "active", purchase };
    },
    paused: () => limits.storePaused(),
    async revoked(purchase, timeout) {
      if (await limits.storePaused()) throw new Error("Store paused");
      return lookupRevocation(purchase, timeout);
    },
  };
}
