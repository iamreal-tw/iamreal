// Report a snapshot after a review-queue change. A report is best effort and
// cannot change the result of the action that queued it.
import { now } from "#target";
import type { AskedByStudio } from "../../worker/src/studio-listing.ts";
import { accountsOf } from "./accounts.ts";

export function reportReviewCounts(env: Env, ctx: Pick<ExecutionContext, "waitUntil">): void {
  ctx.waitUntil(report(env));
}

async function report(env: Env): Promise<void> {
  try {
    const counts = await accountsOf(env).reviewCounts(now().getTime());
    if (!(await (env.BACK_END as unknown as AskedByStudio).reportReviewCounts(counts))) {
      console.error(JSON.stringify({ event: "review_counts_not_reported" }));
    }
  } catch {
    console.error(JSON.stringify({ event: "review_counts_not_reported" }));
  }
}
