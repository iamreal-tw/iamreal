// Play API contracts and the assumptions to check on a phone: worker/docs/google-play.md.
import { now, playFetch } from "#target";
import { bytesOfHex, sha256Hex } from "iamreal-protocol/bytes.ts";
import type { AppDomain } from "./app-domain-setting.ts";
import type { Store, Verification } from "./store.ts";

const OAUTH = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const PUBLISHER = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/";
const encoder = new TextEncoder();
const hash = (token: string) => sha256Hex(encoder.encode(token));
const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const encoded = (value: object) => base64(encoder.encode(JSON.stringify(value)));
const uncertain = (status: number) => status >= 400 && status < 500 && status !== 429;
const fields = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

type Settings = { packageName: string; allowTest: boolean; perMinute: number; perDay: number };
function playSettings(env: Env): Settings | null {
  const config = env.PLAY as Settings;
  if (
    !config || !(env.APP_DOMAIN as AppDomain)?.apps?.some((app) => app.id === config.packageName) ||
    config.packageName.endsWith(".test") !== (env.PROOF_LOG_KIND === "test") ||
    typeof config.allowTest !== "boolean" || ![config.perMinute, config.perDay].every((n) => Number.isSafeInteger(n) && n >= 0)
  ) return null;
  return config;
}

// Only the short-lived access token is cached, never a purchase token or a request.
let cached: { issuer: string; expires: number; token: string } | undefined;
async function access(issuer: string, jwk: string): Promise<string> {
  const iat = Math.floor(now().getTime() / 1000);
  if (cached?.issuer === issuer && cached.expires > iat + 60) return cached.token;
  const key = await crypto.subtle.importKey("jwk", JSON.parse(jwk), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const data = encoded({ alg: "RS256", typ: "JWT" }) + "." + encoded({ iss: issuer, scope: SCOPE, aud: OAUTH, iat, exp: iat + 600 });
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(data));
  const body = new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: data + "." + base64(new Uint8Array(signature)) });
  const res = await playFetch(OAUTH, { method: "POST", body, redirect: "manual", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error("OAuth unavailable");
  const reply = await res.json();
  if (!fields(reply) || typeof reply.access_token !== "string" || !reply.access_token || typeof reply.expires_in !== "number") throw new Error("OAuth response");
  cached = { issuer, token: reply.access_token, expires: iat + reply.expires_in };
  return reply.access_token;
}

export function googlePlay(env: Env): Store | null {
  const config = playSettings(env);
  const { PLAY_CLIENT_EMAIL: issuer, PLAY_PRIVATE_JWK: jwk } = env as Env & { PLAY_CLIENT_EMAIL?: string; PLAY_PRIVATE_JWK?: string };
  const retryKey = (env as Env & { PLAY_ACK_KEY?: string }).PLAY_ACK_KEY;
  if (!config || !issuer || !jwk) return null;
  const canSeal = !!retryKey && /^[0-9a-f]{64}$/.test(retryKey);
  if (!canSeal) console.error('{"event":"purchase_ack_key_unavailable"}');
  const prefix = PUBLISHER + encodeURIComponent(config.packageName) + "/purchases/";
  const request = async (path: string, deadline?: number, post = false) => {
    const send = (bearer: string) => {
      // Obtaining either the initial bearer or its replacement may have taken us past expiry.
      if (deadline !== undefined && now().getTime() >= deadline) throw new Error("Expired acknowledgement");
      return playFetch(prefix + path, {
        method: post ? "POST" : "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
        headers: { Authorization: "Bearer " + bearer, ...(post && { "Content-Type": "application/json" }) },
        ...(post && { body: "{}" }),
      });
    };
    let bearer = await access(issuer, jwk);
    let response = await send(bearer);
    if (response.status === 401) {
      if (cached?.token === bearer) cached = undefined;
      bearer = await access(issuer, jwk);
      response = await send(bearer);
      if (response.status === 401 && cached?.token === bearer) cached = undefined;
    }
    // No documented HTTP error alone proves a purchase invalid.
    if (response.status === 401 || response.status === 403) console.error('{"event":"purchase_play_authorization_failed"}');
    else if (uncertain(response.status)) console.error('{"event":"purchase_play_unclassified_response"}');
    return response;
  };
  return {
    name: "google",
    limits: config,
    ...(canSeal && { retryKey: () => crypto.subtle.importKey("raw", bytesOfHex(retryKey), "AES-GCM", false, ["encrypt", "decrypt"]) }),
    async verify(token, _product, deadline): Promise<Verification> {
      if (token === "." || token === "..") return { state: "invalid" };
      const res = await request("productsv2/tokens/" + encodeURIComponent(token), deadline);
      if (!res.ok) throw new Error("Play unavailable");
      const v = await res.json();
      if (!fields(v) || !fields(v.purchaseStateContext)) throw new Error("Play response");
      const test = "testPurchaseContext" in v;
      if ((test && !fields(v.testPurchaseContext)) || (test && !config.allowTest) || (!test && env.PROOF_LOG_KIND === "test")) return { state: "invalid" };
      const items = v.productLineItem;
      if (!Array.isArray(items) || items.length !== 1 || !fields(items[0]) || typeof items[0].productId !== "string") return { state: "invalid" };
      const purchase = { store: "google", tx: await hash(token), product: items[0].productId };
      const state = v.purchaseStateContext.purchaseState;
      if (state === "CANCELLED") return { state: "revoked", purchase };
      if (state === "PENDING") return { state: "pending" };
      const offer = items[0].productOfferDetails;
      if (state !== "PURCHASED" || !fields(offer) || offer.quantity !== 1 || offer.consumptionState === "CONSUMPTION_STATE_CONSUMED") return { state: "invalid" };
      if (v.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED") return { state: "active", purchase };
      const completed = typeof v.purchaseCompletionTime === "string" ? Date.parse(v.purchaseCompletionTime) : NaN;
      if (v.acknowledgementState !== "ACKNOWLEDGEMENT_STATE_PENDING" || !Number.isFinite(completed) || completed > now().getTime()) return { state: "invalid" };
      return { state: "unacknowledged", purchase, deadline: completed + (test ? 180_000 : 3 * 86_400_000) };
    },
    async acknowledge(token, product, deadline) {
      try {
        const res = await request("products/" + encodeURIComponent(product) + "/tokens/" + encodeURIComponent(token) + ":acknowledge", deadline, true);
        return res.ok ? "ok" : uncertain(res.status) ? "unavailable" : "temporary";
      } catch {
        return "temporary";
      }
    },
    async revocations(window, cursor) {
      const query = new URLSearchParams(
        cursor === null ? { startTime: String(window.start), endTime: String(window.end), type: "0" } : { "pageSelection.token": cursor },
      );
      const res = await request("voidedpurchases?" + query);
      if (!res.ok) throw new Error("Voided purchases unavailable");
      const v = await res.json();
      if (!fields(v)) throw new Error("Voided purchases response");
      const page = v.tokenPagination;
      const next = fields(page) ? page.nextPageToken : undefined;
      const rows = v.voidedPurchases ?? [];
      if ((page !== undefined && !fields(page)) || (next !== undefined && typeof next !== "string") || !Array.isArray(rows)) throw new Error("Voided purchases page");
      const revoked = await Promise.all(rows.map((row) => {
        if (!fields(row) || typeof row.purchaseToken !== "string" || !row.purchaseToken) throw new Error("Missing voided token");
        return hash(row.purchaseToken);
      }));
      return { revoked, next: next || null };
    },
  };
}
