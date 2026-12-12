// ADR for paid faces (#1445). The credential never crosses into ProofLog
// in plaintext. No client identifiers go to a store.
import { clearPurchasesFor, now } from "#target";
import { proofLogOf } from "./proof-log.ts";
import type { Job, Sealed } from "./purchase-ledger.ts";
import { type Purchase, type Refusal, type Store, stores, type Verification } from "./store.ts";

const text = new TextEncoder();
const aad = (p: Purchase, deadline: number) => text.encode(JSON.stringify([p.store, p.tx, p.product, deadline]));

async function seal(key: CryptoKey, purchase: Purchase, credential: string, deadline: number): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(purchase, deadline) }, key, text.encode(credential));
  return { iv: iv.buffer, ciphertext, deadline };
}

type Receipt = { store: string; credential: string };
export const validReceipt = (r: Receipt) => stores.has(r.store) && r.credential.length > 0 && r.credential.length <= 8192 && !/[\x00-\x20\x7f]/.test(r.credential);
type Result = Purchase | Refusal;
type Ledger = ReturnType<typeof proofLogOf>;

// Apply the same checks after a failed acknowledgement as on the initial
// lookup. A pending payment has no entitlement and no retry credential.
async function checked(log: Ledger, verification: Verification, product: string, previous?: Purchase): Promise<Extract<Verification, { purchase: Purchase }> | Refusal> {
  if (!("purchase" in verification)) {
    if (verification.state === "busy" || verification.state === "product_mismatch") return verification.state;
    if (previous) await log.forgetJob(previous);
    return verification.state === "pending" ? "purchase_pending" : "purchase_invalid";
  }
  const p = verification.purchase;
  if (p.product !== product) return "product_mismatch";
  if (previous && p.tx !== previous.tx) return "purchase_invalid";
  if (verification.state === "revoked") {
    await log.rememberPurchase(p, "revoked");
    return "purchase_revoked";
  }
  return verification;
}

async function confirm(log: Ledger, store: Store, credential: string, product: string, job?: Job): Promise<Result> {
  const first = await checked(log, await store.verify(credential, product, job?.deadline), product, job);
  if (typeof first === "string") return first;
  const p = first.purchase;
  if (first.state === "unacknowledged") {
    if (!store.retryKey || !store.acknowledge) return "busy";
    const proposed = Math.min(first.deadline, job?.deadline ?? Infinity);
    if (proposed <= now().getTime()) {
      await log.forgetJob(p);
      return "purchase_invalid";
    }
    const sealed = await seal(await store.retryKey(), p, credential, proposed);
    const state = await log.rememberPurchase(p, "unacknowledged", sealed);
    if (state === "revoked") return "purchase_revoked";
    if (state === "active") return p;
    const { deadline } = state;
    // One short retry in the foreground. The hourly job makes one attempt.
    for (let attempt = 0;; attempt++) {
      if (deadline <= now().getTime()) {
        await log.forgetJob(p);
        return "purchase_invalid";
      }
      const outcome = await store.acknowledge(credential, product, deadline);
      if (outcome === "ok") break;
      if (deadline <= now().getTime()) {
        await log.forgetJob(p);
        return "purchase_invalid";
      }
      const again = await checked(log, await store.verify(credential, product, deadline), product, p);
      if (typeof again === "string") return again;
      if (again.state === "active") break;
      if (outcome === "unavailable" || job || attempt > 0) return "busy";
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  return await log.rememberPurchase(p, "active") === "active" ? p : "purchase_revoked";
}

export async function register(env: Env, receipt: Receipt, product: string): Promise<Result> {
  try {
    if (env.PROOF_LOG_KIND === "test" && clearPurchasesFor(env) === env.PROOF_LOG_OBJECT_NAME) return "busy";
    const store = await stores.get(receipt.store)?.(env);
    if (!store || (store.acknowledge && !store.retryKey)) return "busy";
    if (store.limits !== "atLookup") {
      const limits = env.STARTS.getByName("purchase-checks:" + store.name);
      if (!await limits.purchase(store.limits.perMinute, store.limits.perDay)) return "busy";
    }
    return await confirm(proofLogOf(env), store, receipt.credential, product);
  } catch {
    console.error('{"event":"purchase_unavailable"}');
    return "busy";
  }
}

async function retryJob(log: Ledger, store: Store, key: CryptoKey, job: Job): Promise<void> {
  if (job.deadline <= now().getTime()) return;
  let credential: string;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: job.iv, additionalData: aad(job, job.deadline) }, key, job.ciphertext);
    credential = new TextDecoder().decode(plain);
  } catch {
    console.error('{"event":"purchase_ack_decrypt_failed"}');
    return;
  }
  if (job.deadline <= now().getTime()) return;
  try {
    const result = await confirm(log, store, credential, job.product, job);
    if (typeof result === "string" && result !== "purchase_revoked") console.error('{"event":"purchase_ack_failed"}');
  } catch {
    console.error('{"event":"purchase_ack_failed"}');
  }
}

/** Allow one authorization retry per page within 30 requests per 30 seconds. */
async function collectVoids(log: Ledger, store: Store): Promise<void> {
  if (!store.revocations) return;
  const window = await log.beginVoids(store.name);
  if (!window) return;
  let cursor = window.cursor;
  const stop = Date.now() + 10_000;
  try {
    for (let page = 0; page < 15 && Date.now() < stop; page++) {
      const { revoked, next } = await store.revocations(window, cursor);
      if (next && next === cursor) throw new Error("Repeated page");
      await log.applyVoids(store.name, window, revoked, next);
      if (!next) break;
      cursor = next;
    }
  } catch {
    // A rejected cursor must not permanently block subsequent refunds.
    await log.restartVoids(store.name, window);
    console.error('{"event":"purchase_voids_failed"}');
  }
}

async function scanOriginals(log: Ledger, store: Store): Promise<void> {
  if (!store.revoked) return;
  const stop = Date.now() + 25_000;
  let next = 0;
  for (const lookup of await log.appleLookups(await store.paused?.() ?? false)) {
    const wait = next - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    const remaining = stop - Date.now();
    if (remaining <= 0) break;
    next = Date.now() + 334;
    let result: "failed" | "active" | "revoked";
    try {
      result = await store.revoked(lookup.purchase, Math.min(5000, remaining)) ? "revoked" : "active";
    } catch {
      console.error('{"event":"purchase_apple_lookup_failed"}');
      result = "failed";
    }
    await log.finishAppleLookup(lookup, result);
    if (result === "failed" && await store.paused?.()) break;
  }
}

export async function maintainPurchases(env: Env): Promise<void> {
  // Both stores get their own budget inside the scheduler's 30 seconds.
  await Promise.all([...stores.values()].map(async make => {
    const store = await make(env);
    if (!store) return;
    const log = proofLogOf(env);
    try {
      if (store.revoked) await scanOriginals(log, store);
      else await collectVoids(log, store);
    } catch {
      console.error('{"event":"purchase_voids_failed"}');
    }
    if (!store.retryKey) return;
    const key = await store.retryKey();
    const stop = Date.now() + 10_000;
    for (let i = 0; i < 50 && Date.now() < stop; i++) {
      const job = await log.claimJob(store.name);
      if (!job) break;
      await retryJob(log, store, key, job);
    }
  }));
}
