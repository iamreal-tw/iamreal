// The last report from ForStudio, in the private bucket. No review records or
// identifiers cross the binding (ADR-0043).
import { now } from "#target";
import { inTime } from "../append-line.ts";
import type { ReviewCounts } from "../studio-listing.ts";

const KEY = "admin/review-counts.json";

export interface ReceivedReviewCounts extends ReviewCounts {
  readonly receivedAt: string;
}

function isReviewCounts(value: unknown): value is ReviewCounts {
  if (typeof value !== "object" || value === null) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes("registrations") || !keys.includes("works")) return false;
  const { registrations, works } = value as Partial<ReviewCounts>;
  return [registrations, works].every((count) => typeof count === "number" && Number.isSafeInteger(count) && count >= 0);
}

export async function keepReviewCounts(bucket: R2Bucket, counts: unknown): Promise<boolean> {
  if (!isReviewCounts(counts)) return false;
  const report: ReceivedReviewCounts = { registrations: counts.registrations, works: counts.works, receivedAt: now().toISOString() };
  const body = JSON.stringify(report);
  // Concurrent requests can reach R2 out of order. Replace only the snapshot
  // read in this attempt, and keep a report received after this one.
  for (let attempt = 0; attempt < 3; attempt++) {
    const prior = await inTime(bucket.get(KEY));
    if (prior !== null && (await prior.json<ReceivedReviewCounts>()).receivedAt > report.receivedAt) return true;
    const onlyIf = prior === null ? new Headers({ "If-None-Match": "*" }) : { etagMatches: prior.etag };
    if ((await inTime(bucket.put(KEY, body, { onlyIf }))) !== null) return true;
  }
  return false;
}

export async function readReviewCounts(bucket: R2Bucket): Promise<ReceivedReviewCounts | undefined> {
  const object = await inTime(bucket.get(KEY));
  if (object === null) return undefined;
  const { receivedAt, ...counts } = await object.json<ReceivedReviewCounts>();
  if (!isReviewCounts(counts) || typeof receivedAt !== "string" || new Date(receivedAt).toISOString() !== receivedAt) {
    throw new Error("invalid review counts");
  }
  return { ...counts, receivedAt };
}
