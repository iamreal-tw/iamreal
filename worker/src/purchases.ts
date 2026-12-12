// ADR for paid faces (#1445). Only ciphertext and the store's transaction
// key cross into ProofLog. No client identifiers go to a store.
import { now } from "#target";
import { bytesOfHex } from "iamreal-protocol/bytes.ts";
import { googlePlay, playSettings } from "./google-play.ts";
import { proofLogOf } from "./proof-log.ts";
import type { Job, Sealed } from "./purchase-ledger.ts";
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
        if (outcome === "invalid") {
          await log.forgetJob(p);
          return "purchase_invalid";
        }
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

async function retryJob(env: Env, store: Store, key: CryptoKey, job: Job): Promise<void> {
  const remaining = job.deadline - now().getTime();
  if (remaining <= 0) return;
  if (remaining <= 6 * 3_600_000) console.error('{"event":"purchase_ack_near_deadline"}');
  let credential: string;
  try {
    const plain = await crypto.subtle.decrypt({name: "AES-GCM", iv: job.iv, additionalData: aad(job,job.deadline)}, key, job.ciphertext);
    credential = new TextDecoder().decode(plain);
  } catch {
    console.error('{"event":"purchase_ack_decrypt_failed"}');
    return;
  }
  if (job.deadline <= now().getTime()) return;
  try {
    const result = await confirm(env,store,credential,job.product,key,false);
    if (result === "purchase_invalid") await proofLogOf(env).forgetJob(job);
    if (typeof result === "string" && result !== "purchase_revoked") console.error('{"event":"purchase_ack_failed"}');
  } catch {
    console.error('{"event":"purchase_ack_failed"}');
  }
}

/** Once an hour. Process revocations first, then retry outstanding acknowledgements.
 * At most 25 pages per run, leaving room under both of Play's voided-list quotas. */
export async function maintainPurchases(env: Env): Promise<void> {
  const store = googlePlay(env);
  if (!store) return;
  const key = await ackKey(env);
  if (!key) {
    console.error('{"event":"purchase_ack_key_missing"}');
    return;
  }
  const log = proofLogOf(env);
  const stop = Date.now() + 20_000;
  try {
    const window = await log.beginVoids(store.name);
    if (window) {
      let cursor = window.cursor;
      for (let page = 0; page < 25 && Date.now() < stop; page++) {
        const {revoked,next} = await store.revocations(window,cursor,() => log.knownPurchases(store.name));
        if (next && next === cursor) throw new Error("Repeated page");
        await log.applyVoids(store.name,window,revoked,next);
        if (!next) break;
        cursor = next;
      }
    }
  } catch {
    console.error('{"event":"purchase_voids_failed"}');
  }
  const jobs = await log.dueJobs(store.name);
  for (const job of jobs) {
    if (Date.now() >= stop) break;
    await retryJob(env,store,key,job);
  }
}
