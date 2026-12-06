// What the designers' studio (studio/, another Worker) may ask the back end
// (ADR-0043): a named entrypoint of this Worker.
// The studio has a service binding to it and to nothing else of the
// back end (studio/wrangler.jsonc).
//
// - It has no `fetch`, and no domain leads to it: a request from outside
//   always goes to the default export (index.ts).
// - Its only change to the face list is to add a face. Nothing here unlists one, changes one, or sets a
//   category or the default face: whoever holds the studio can add faces,
//   and cannot change one a card is drawn with.
// - It takes a designer's face only: the designer is a designer number,
//   never `official`, the licence is the terms the designer agreed to
//   (`face-terms`), and there is no link of the credit.
// - It believes nothing the studio checked: `listStudioWork` (faces.ts) looks at
//   every field and at the picture itself.
import { WorkerEntrypoint } from "cloudflare:workers";
import { keepReviewCounts } from "./admin/review-counts.ts";
import { listStudioWork } from "./faces.ts";
import type { AskedByStudio, ReviewCounts, StudioListing, StudioWork } from "./studio-listing.ts";

export class ForStudio extends WorkerEntrypoint<Env> implements AskedByStudio {
  /** Lists a work a maintainer approved. Asked again for the same one, it gives the face that is there. */
  list(work: StudioWork): Promise<StudioListing> {
    return listStudioWork(this.env, work);
  }

  reportReviewCounts(counts: ReviewCounts): Promise<boolean> {
    return keepReviewCounts(this.env.CONNECTION_LOG, counts);
  }
}
