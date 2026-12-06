// What the designers' studio (studio/, another Worker) may ask the back end
// (ADR-0043): a named entrypoint of this Worker.
// The studio has a service binding to it and to nothing else of the
// back end (studio/wrangler.jsonc).
//
// - It has no `fetch`, and no domain leads to it: a request from outside
//   always goes to the default export (index.ts).
// - It checks a public declaration, appends designer and face listings,
//   and accepts the totals for work review. It cannot unlist or edit faces.
import { WorkerEntrypoint } from "cloudflare:workers";
import { keepReviewCounts } from "./admin/review-counts.ts";
import { isThreadsUsername } from "./face-list.ts";
import { proofLogOf } from "./proof-log.ts";
import { listStudioWork } from "./faces.ts";
import type { AskedByStudio, ReviewCounts, StudioListing, StudioWork } from "./studio-listing.ts";

export class ForStudio extends WorkerEntrypoint<Env> implements AskedByStudio {
  /** Whether a valid record currently declares this Threads account. */
  async hasValidThreadsProof(username: string): Promise<boolean> {
    if (!isThreadsUsername(username)) return false;
    return proofLogOf(this.env).hasCurrentAccount("threads", username);
  }

  /** Lists a work a maintainer approved. Asked again for the same one, it gives the face that is there. */
  list(work: StudioWork): Promise<StudioListing> {
    return listStudioWork(this.env, work);
  }

  reportReviewCounts(counts: ReviewCounts): Promise<boolean> {
    return keepReviewCounts(this.env.CONNECTION_LOG, counts);
  }
}
