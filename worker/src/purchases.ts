// ADR for paid faces (#1445). Only ciphertext and the store's transaction
// key cross into ProofLog. No client identifiers go to a store.
import { now } from "#target";
import { bytesOfHex } from "iamreal-protocol/bytes.ts";
import { googlePlay, playSettings } from "./google-play.ts";
import { proofLogOf } from "./proof-log.ts";
import type { Sealed } from "./purchase-ledger.ts";
import type { Purchase, Refusal, Store } from "./store.ts";

const text = new TextEncoder();
const aad = (purchase: Purchase, deadline: number) => text.encode(JSON.stringify([purchase.store,purchase.tx,purchase.product,deadline]));

function ackKey(env: Env): Promise<CryptoKey> | null {
  const key = (env as Env & {PLAY_ACK_KEY?: string}).PLAY_ACK_KEY;
  if (!key || !/^[0-9a-f]{64}$/.test(key)) return null;
  return crypto.subtle.importKey("raw", bytesOfHex(key), "AES-GCM", false, ["encrypt","decrypt"]);
}

async function seal(key: CryptoKey, purchase: Purchase, credential: string, deadline: number): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({name: "AES-GCM", iv, additionalData: aad(purchase,deadline)}, key, text.encode(credential));
  return {iv: iv.buffer, ciphertext, deadline};
}

type Receipt = {store: string; credential: string};
export const validReceipt = (r: Receipt) => r.store === "google" && r.credential.length > 0 && r.credential.length <= 8192 && !/[\x00-\x20\x7f]/.test(r.credential);
type Result = Purchase | Refusal;

// No retry loop on the request path. After an ambiguous failure always read
// the purchase back before trying once more, then leave the encrypted job.
async function confirm(env: Env, store: Store, credential: string, product: string, key: CryptoKey, retry = true): Promise<Result> {
  const log = proofLogOf(env);
  const v = await store.verify(credential,product);
  if (!("purchase" in v)) return v.state === "pending" ? "purchase_pending" : "purchase_invalid";
  const p = v.purchase;
  if (p.product !== product) return "product_mismatch";
  if (v.state === "revoked") {
    await log.rememberPurchase(p,"revoked");
    return "purchase_revoked";
  }
  if (v.state === "unacknowledged") {
    if (v.deadline <= now().getTime()) return "purchase_invalid";
    const job = await seal(key,p,credential,v.deadline);
    const state = await log.rememberPurchase(p,"unacknowledged",job);
    if (state === "revoked") return "purchase_revoked";
    if (state === "active") return p;
    const outcome = await store.acknowledge(credential,product);
    if (outcome !== "ok") {
      const check = await store.verify(credential,product);
      if (!("purchase" in check) || check.purchase.tx !== p.tx || check.purchase.product !== product) return "purchase_invalid";
      if (check.state === "revoked") {
        await log.rememberPurchase(p,"revoked");
        return "purchase_revoked";
      }
      if (check.state !== "active") {
        if (outcome === "invalid") return "purchase_invalid";
        if (!retry) return "busy";
        await new Promise((resolve) => setTimeout(resolve,250));
        return confirm(env,store,credential,product,key,false);
      }
    }
  }
  return await log.rememberPurchase(p,"active") === "active" ? p : "purchase_revoked";
}

export async function register(env: Env, receipt: Receipt, product: string): Promise<Result> {
  try {
    const config = playSettings(env);
    const store = googlePlay(env);
    if (!config || !store || receipt.store !== store.name) return "busy";
    const key = await ackKey(env);
    if (!key) return "busy";
    const limits = env.STARTS.get(env.STARTS.idFromName("purchase-checks"));
    if (!await limits.purchase(config.perMinute,config.perDay)) return "busy";
    return await confirm(env,store,receipt.credential,product,key);
  } catch {
    console.error('{"event":"purchase_unavailable"}');
    return "busy";
  }
}
