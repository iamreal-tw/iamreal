// Private tables of ProofLog, outside the rebuild and every public file.
// Only purchase_use relates a transaction to a card. No history of moves.
import type { Purchase } from "./store.ts";

export const PURCHASE_TABLES = [
  `CREATE TABLE IF NOT EXISTS purchases (
    store TEXT NOT NULL, tx TEXT NOT NULL, product TEXT NOT NULL, status TEXT NOT NULL,
    PRIMARY KEY (store,tx)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS purchase_use (
    store TEXT NOT NULL, tx TEXT NOT NULL, scope_string TEXT NOT NULL, scoped_id TEXT NOT NULL,
    PRIMARY KEY (store,tx), UNIQUE(scope_string,scoped_id)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS ack_jobs (
    store TEXT NOT NULL, tx TEXT NOT NULL, iv BLOB NOT NULL, ciphertext BLOB NOT NULL,
    deadline INTEGER NOT NULL, retry INTEGER NOT NULL, warn_ms INTEGER, PRIMARY KEY(store,tx)
  ) WITHOUT ROWID`,
  "CREATE INDEX IF NOT EXISTS ack_deadline ON ack_jobs(deadline)",
  "CREATE INDEX IF NOT EXISTS ack_warning ON ack_jobs(warn_ms)",
  "CREATE INDEX IF NOT EXISTS ack_retry ON ack_jobs(retry)",
];

export type Sealed = { iv: ArrayBuffer; ciphertext: ArrayBuffer; deadline: number };
export type Job = Purchase & Sealed;
export type Status = "active" | "revoked" | "unacknowledged";
export type Remembered = "active" | "revoked" | { deadline: number };

export function statusOf(sql: SqlStorage, { store, tx, product }: Purchase): Status | null {
  return sql.exec<{ status: Status }>("SELECT status FROM purchases WHERE store=? AND tx=? AND (product=? OR status='revoked')", store, tx, product).toArray()[0]?.status ?? null;
}

// Called only inside the same transaction as the new selection or revocation.
function detach(sql: SqlStorage, store: string, tx: string): void {
  sql.exec("DELETE FROM card_faces WHERE (scope_string,scoped_id) IN (SELECT scope_string,scoped_id FROM purchase_use WHERE store=? AND tx=?)", store, tx);
  sql.exec("DELETE FROM purchase_use WHERE store=? AND tx=?", store, tx);
}

export function revoke(sql: SqlStorage, store: string, tx: string): void {
  // A void can arrive before the very first lookup returns. No product is
  // known in that case. Empty is never a valid product in the catalog.
  sql.exec(`INSERT INTO purchases(store,tx,product,status) VALUES (?,?,'','revoked')
            ON CONFLICT(store,tx) DO UPDATE SET status='revoked'`, store, tx);
  sql.exec("DELETE FROM ack_jobs WHERE store=? AND tx=?", store, tx);
  detach(sql, store, tx);
}

export function choose(sql: SqlStorage, scope: string, id: string, face: string, purchase?: Purchase): void {
  sql.exec("DELETE FROM purchase_use WHERE scope_string=? AND scoped_id=?", scope, id);
  if (purchase) {
    detach(sql, purchase.store, purchase.tx);
    sql.exec("INSERT INTO purchase_use VALUES (?,?,?,?)", purchase.store, purchase.tx, scope, id);
  }
  sql.exec("INSERT OR REPLACE INTO card_faces (scope_string,scoped_id,face) VALUES (?,?,?)", scope, id, face);
}

// A late reply cannot undo a revocation or replace a confirmed purchase with a job.
export function remember(sql: SqlStorage, p: Purchase, state: Status, time: number, job?: Sealed): Remembered {
  const { store, tx, product } = p;
  sql.exec("INSERT OR IGNORE INTO purchases VALUES (?,?,?,?)", store, tx, product, state);
  const old = statusOf(sql, p);
  if (old === null) throw new Error("Product conflict");
  if (old === "revoked" || state === "revoked") {
    revoke(sql, store, tx);
    return "revoked";
  }
  if (state === "active" || old === "active") {
    sql.exec("UPDATE purchases SET status='active' WHERE store=? AND tx=?", store, tx);
    sql.exec("DELETE FROM ack_jobs WHERE store=? AND tx=?", store, tx);
    return "active";
  }
  if (!job || job.deadline <= time) throw new Error("Expired acknowledgement");
  // This transaction chooses a complete sealed job. Its deadline is part of
  // the authenticated data and cannot be changed independently of its bytes.
  const previous = sql.exec<{ deadline: number }>("SELECT deadline FROM ack_jobs WHERE store=? AND tx=?", store, tx).toArray()[0];
  if (previous && previous.deadline < job.deadline) return { deadline: previous.deadline };
  // An earlier deadline can advance a warning, never rearm one that fired.
  const warning = Math.max(time, job.deadline - (job.deadline - time <= 180_000 ? 60_000 : 6 * 3_600_000));
  sql.exec(
    `INSERT INTO ack_jobs(store,tx,iv,ciphertext,deadline,retry,warn_ms) VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(store,tx) DO UPDATE SET iv=excluded.iv,ciphertext=excluded.ciphertext,deadline=excluded.deadline,
       retry=excluded.retry,warn_ms=MIN(ack_jobs.warn_ms,excluded.warn_ms)`,
    store, tx, job.iv, job.ciphertext, job.deadline, time + 60_000, warning,
  );
  return { deadline: job.deadline };
}

// Run only on the current test object before changing its name or schema.
// Mark it closed in the same transaction so an in-flight reply cannot refill it.
export function retirePurchases(storage: DurableObjectStorage): void {
  const { sql, kv } = storage;
  storage.transactionSync(() => {
    sql.exec("DELETE FROM card_faces WHERE (scope_string,scoped_id) IN (SELECT scope_string,scoped_id FROM purchase_use)");
    sql.exec("DELETE FROM purchase_use");
    sql.exec("DELETE FROM ack_jobs");
    sql.exec("DELETE FROM purchases");
    for (const [key] of [...kv.list({ prefix: "voids:" })]) kv.delete(key);
    if (sql.exec("SELECT 1 FROM purchases UNION ALL SELECT 1 FROM purchase_use UNION ALL SELECT 1 FROM ack_jobs LIMIT 1").toArray().length ||
        [...kv.list({ prefix: "voids:", limit: 1 })].length) throw new Error("Purchase cleanup incomplete");
    kv.put("purchases_closed", true);
  });
}

// A single-store scan is independent of Play's time windows. It advances
// by primary key, never by offset (a revocation removes a row from the scan).
const scanKey = "voids:apple";
const retryPrefix = scanKey + ":retry:";
const day = 86_400_000;
const scanLimit = 60;
type Scan = { lease: number; start: number; through: string; after: string; retryCursor?: string };
export type Lookup = { purchase: Purchase; retry: boolean; lease: number };

function warnIfOverdue(scan: Scan, time: number): void {
  if (scan.through && time - scan.start > 7 * day) console.error('{"event":"purchase_apple_scan_overdue"}');
}

export function appleBatch({ kv, sql }: DurableObjectStorage, time: number, paused: boolean): Lookup[] {
  const scan = kv.get<Scan>(scanKey) ?? { start: 0, through: "", after: "", lease: 0 };
  const hour = (ms: number) => Math.floor(ms / 3_600_000);
  if (hour(scan.lease) === hour(time) || time - scan.lease < 60_000) return [];
  warnIfOverdue(scan, time);
  if (paused) return [];
  if (!scan.through && time - scan.start >= day) {
    scan.through = sql.exec<{ tx: string }>(
      "SELECT tx FROM purchases WHERE store='apple' AND status='active' ORDER BY tx DESC LIMIT 1",
    ).toArray()[0]?.tx ?? "";
    scan.after = "";
    if (scan.through) scan.start = time;
  }
  const rows = sql.exec<Purchase>(
    "SELECT store,tx,product FROM purchases WHERE store='apple' AND status='active' AND tx>? AND tx<=? ORDER BY tx LIMIT ?",
    scan.after, scan.through, scanLimit,
  ).toArray();
  if (!rows.length) scan.through = "";
  scan.lease = time;

  // Alternate outstanding failures and new keys so even a slow failure
  // cannot starve the remainder. Don't retry a key also on this page.
  const retries = [...kv.list<Purchase>({ prefix: retryPrefix, startAfter: scan.retryCursor, limit: scanLimit })];
  if (scan.retryCursor && retries.length < scanLimit) {
    // Wrap immediately. A single persistently failing key gets a turn every hour.
    const remaining = scanLimit - retries.length;
    for (const entry of kv.list<Purchase>({ prefix: retryPrefix, limit: remaining })) {
      if (entry[0] > scan.retryCursor) break;
      retries.push(entry);
    }
  }
  const batch: Lookup[] = [];
  for (let i = 0; i < Math.max(rows.length, retries.length); i++) {
    const row = rows[i];
    if (row) batch.push({ purchase: row, retry: false, lease: time });
    const entry = retries[i];
    if (!entry) continue;
    const [key, purchase] = entry;
    if (statusOf(sql, purchase) !== "active") kv.delete(key);
    else if (!rows.some(r => r.tx === purchase.tx)) batch.push({ purchase, retry: true, lease: time });
  }
  kv.put(scanKey, scan);
  return batch.slice(0, scanLimit);
}

export function finishAppleLookup(storage: DurableObjectStorage, time: number, lookup: Lookup, result: "failed" | "revoked" | "active"): void {
  const { kv, sql } = storage;
  const { purchase, retry, lease } = lookup;
  const scan = kv.get<Scan>(scanKey);
  if (!scan || scan.lease !== lease) return;
  storage.transactionSync(() => {
    if (result === "revoked") revoke(sql, purchase.store, purchase.tx);
    const key = retryPrefix + purchase.tx;
    if (result === "failed" && statusOf(sql, purchase) === "active") kv.put(key, purchase);
    else kv.delete(key);
    if (retry) scan.retryCursor = key;
    else {
      scan.after = purchase.tx;
      if (scan.after === scan.through) {
        if (lease - scan.start <= 7 * day) warnIfOverdue(scan, time);
        scan.through = "";
      }
    }
    kv.put(scanKey, scan);
  });
}
