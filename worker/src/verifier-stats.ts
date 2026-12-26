import { DurableObject } from "cloudflare:workers";
import { formatDay, startOfTaiwanDay, taiwanDay, type Day } from "iamreal-protocol/date.ts";
import type { IssuerName } from "./issuers.ts";
import type { VerifierAttempt } from "./submit-timing.ts";
import { emptyVerifierDay, MINUTE_MS, verifierMinute, VERIFIER_STATS_PREFIX, type SubmitBand, type VerifierDay } from "./verifier-stats-data.ts";

const COUNTED_THROUGH = "counted-through";
const AWAKE_THROUGH = "awake-through";
const CLOSED_BEFORE = "closed-before";
const NEXT_EXPORT_DAY = "next-export-day";
const dayKey = (day: Day): string => `day/${day}`;
type AwakeThrough = Record<IssuerName, number>;

export function verifierStatsOf(env: Env): DurableObjectStub<VerifierStats> {
  return env.VERIFIER_STATS.getByName("verifier-stats");
}

/** Give background work a minute to finish before sealing the day. */
export async function exportVerifierStats(env: Env, time: Date): Promise<void> {
  return verifierStatsOf(env).exportClosedDays(time.getTime());
}

/** Only one object per environment. No sub-day history, only two current deadlines and an accounting cursor. */
export class VerifierStats extends DurableObject<Env> {
  #exporting?: Promise<void>;

  addSubmission(day: Day, issuer: IssuerName, band: SubmitBand, cold: boolean, attempts: readonly VerifierAttempt[]): Promise<void> {
    return this.ctx.storage.transaction((txn) => this.#updateDay(txn, day, (row) => {
      row.submissions++;
      if (issuer === "G2") row.submissions_g2++;
      else row.submissions_g3++;
      row[band]++;
      if (cold) row.cold_submissions++;
      for (const { instance, stage, reason } of attempts) {
        const counts = row.unavailable ??= {};
        const key = `${instance} ${stage} ${reason}`;
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }));
  }

  observe(issuer: IssuerName, awakeThrough: number, wakeDay?: Day): Promise<void> {
    return this.ctx.storage.transaction(async (txn) => {
      const windows = await this.#countThrough(txn, verifierMinute(this.clock()));
      if (awakeThrough > windows[issuer]) {
        windows[issuer] = awakeThrough;
        await txn.put(AWAKE_THROUGH, windows);
      }
      if (wakeDay !== undefined) await this.#updateDay(txn, wakeDay, (row) => row.wakeups++);
    });
  }

  exportClosedDays(at: number): Promise<void> {
    return this.#exporting ??= this.#export(at)
      .finally(() => { this.#exporting = undefined; });
  }

  protected clock(): number {
    return Date.now();
  }

  protected get bucket(): R2Bucket {
    return this.env.CONNECTION_LOG;
  }

  /** Count boundaries under the previous deadlines before extending either window. Deadlines and the cursor are epoch minutes. */
  async #countThrough(txn: DurableObjectTransaction, through: number): Promise<AwakeThrough> {
    const windows = await txn.get<AwakeThrough>(AWAKE_THROUGH) ?? { G2: 0, G3: 0 };
    const counted = await txn.get<number>(COUNTED_THROUGH);
    if (counted !== undefined && through <= counted) return windows;
    const end = Math.min(through, Math.max(windows.G2, windows.G3));
    for (let first = (counted ?? through) + 1; first <= end;) {
      const day = taiwanDay(first * MINUTE_MS);
      const last = Math.min(end, verifierMinute(startOfTaiwanDay(day + 1)) - 1);
      const g2 = Math.max(0, Math.min(last, windows.G2) - first + 1);
      const g3 = Math.max(0, Math.min(last, windows.G3) - first + 1);
      await this.#updateDay(txn, day, (row) => {
        row.awake_g2_minutes += g2;
        row.awake_g3_minutes += g3;
        row.awake_both_minutes += Math.min(g2, g3);
      });
      first = last + 1;
    }
    await txn.put(COUNTED_THROUGH, through);
    return windows;
  }

  async #updateDay(txn: DurableObjectTransaction, day: Day, update: (row: VerifierDay) => void): Promise<void> {
    const closedBefore = await txn.get<Day>(CLOSED_BEFORE);
    if (closedBefore !== undefined && day < closedBefore) return;
    const next = await txn.get<Day>(NEXT_EXPORT_DAY);
    if (next === undefined || day < next) await txn.put(NEXT_EXPORT_DAY, day);
    const key = dayKey(day);
    const row = await txn.get<VerifierDay>(key) ?? emptyVerifierDay();
    update(row);
    await txn.put(key, row);
  }

  async #export(at: number): Promise<void> {
    const today = taiwanDay(at);
    const closedBefore = taiwanDay(at - MINUTE_MS);
    const storage = this.ctx.storage;
    const start = await storage.transaction(async (txn) => {
      await this.#countThrough(txn, verifierMinute(at));
      const next = await txn.get<Day>(NEXT_EXPORT_DAY);
      if (next === undefined) await txn.put(NEXT_EXPORT_DAY, today);
      const sealed = await txn.get<Day>(CLOSED_BEFORE);
      if (sealed === undefined || sealed < closedBefore) await txn.put(CLOSED_BEFORE, closedBefore);
      return next ?? today;
    });
    // Bound catch-up work per hourly run. The cursor moves only after each successful put.
    for (let day = start; day < Math.min(closedBefore, start + 31); day++) {
      const key = dayKey(day);
      const date = formatDay(day);
      const row = await storage.get<VerifierDay>(key) ?? emptyVerifierDay();
      await this.bucket.put(`${VERIFIER_STATS_PREFIX}${date}.json`, `${JSON.stringify({ date, ...row })}\n`, {
        httpMetadata: { contentType: "application/json" },
      });
      await storage.transaction(async (txn) => {
        await txn.delete(key);
        await txn.put(NEXT_EXPORT_DAY, day + 1);
      });
    }
  }
}
