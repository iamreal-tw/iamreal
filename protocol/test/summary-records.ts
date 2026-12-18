// The records of a case of spec/vectors/record-rules.json as the declaration
// summary reads them (spec/declaration-summary.md, "Input"): the first
// `count` events, only the valid ones, each with the case's result for it.
// The results are the vectors', not computed again here.
import { parseDay } from "../src/date.ts";
import type { SummaryRecord } from "../src/declaration-summary.ts";
import type { Kind } from "../src/record-rules.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

export function summaryRecordsOf(c: Json, count: number, redacted = false): SummaryRecord[] {
  if (count > c.events.length) throw new Error(`${c.name}: a count beyond its events`);
  const records: SummaryRecord[] = [];
  for (let i = 0; i < count; i++) {
    const e = c.events[i];
    const r = c.results[i];
    if (r.seq !== e.seq) throw new Error(`${c.name}: a result of another event`);
    if (!r.valid) continue;
    records.push({
      scopedId: e.scoped_id,
      date: parseDay(e.date)!,
      changes: r.kinds.map((k: { platform: string; kind: Kind }) => ({
        platform: k.platform,
        kind: k.kind,
        ...(redacted && k.kind !== "withdraw" && { redacted: true as const }),
        username: redacted ? null : (e.accounts as { platform: string; username: string }[]).find((a) => a.platform === k.platform)?.username ?? null,
      })),
    });
  }
  return records;
}
