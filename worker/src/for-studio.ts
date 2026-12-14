// What the designers' studio (studio/, another Worker) may ask the back end
// (ADR-0043): a named entrypoint of this Worker.
// The studio has a service binding to it and to nothing else of the
// back end (studio/wrangler.jsonc).
//
// - It has no `fetch`, and no domain leads to it: a request from outside
//   always goes to the default export (index.ts).
// - It checks public declarations, reads public uses of a listed designer
//   face, appends designer and face listings, and accepts work review totals.
import { WorkerEntrypoint } from "cloudflare:workers";
import { displayStopsOf } from "./display-stops.ts";
import { keepReviewCounts } from "./admin/review-counts.ts";
import { isCode, isWords, NAME_MOST, SERIES_NAME_MOST, isSeriesCode, isFaceCode, isThreadsUsername } from "./face-list.ts";
import { isDesigner, OFFICIAL } from "./generated-id.ts";
import { facesOf, listStudioWork } from "./faces.ts";
import { proofLogOf } from "./proof-log.ts";
import { publicationEdition, REVIEW_TERMS_SHA256 } from "./studio-listing.ts";
import type { CopyPicture, CopyPictureQuery } from "./studio-listing.ts";
import type { OfferingChange, OfferingStatus } from "./studio-listing.ts";
import type { AskedByStudio, Organize, SeriesResult, TopicChange, TopicResult, Rename, RenameStatus, RelistRequest, RelistQuery, RelistStatus, Unlisting, UnlistStatus, DesignerThreadsChange, FaceProof, FaceUsage, ListingQuery, ListingStatus, Publication, PublicationQuery, PublicationStatus, ReviewCounts, StudioListing, StudioWork, Topic } from "./studio-listing.ts";

function validOperation(query: PublicationQuery): boolean {
  const id = (value: unknown) => typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
  return !!query && isDesigner(query.designer) && query.designer !== OFFICIAL && id(query.id) && id(query.operation)
    && Number.isSafeInteger(query.revision) && query.revision > 0;
}

function validOperationOnFace(query: Organize | Rename | Unlisting, extra: string[] = []): boolean {
  return !!query && isDesigner(query.designer) && query.designer !== OFFICIAL && isFaceCode(query.code)
    && Number.isSafeInteger(query.version) && query.version > 0
    && typeof query.operation === "string" && /^[0-9a-f]{64}$/.test(query.operation)
    && Object.keys(query).every(key => ["designer", "code", "operation", "version", ...extra].includes(key));
}

function validOfferingChange(query: OfferingChange): boolean {
  return validOperationOnFace(query, ["action"]) && (query.action === "stop" || query.action === "resume");
}

function validSeriesEdit(query: Organize): boolean {
  if (!validOperationOnFace(query, ["change"])) return false;
  const { change } = query;
  if (!change || typeof change !== "object") return false;
  const keys = Object.keys(change).sort().join(",");
  if (change.kind === "move") return keys === "kind,series" && (change.series === null || isSeriesCode(change.series));
  if (!isWords(change.name, SERIES_NAME_MOST)) return false;
  return change.kind === "create" ? keys === "kind,name"
    : change.kind === "rename" && keys === "kind,name,series" && isSeriesCode(change.series);
}

function validRename(query: Rename): boolean {
  return validOperationOnFace(query, ["name"]) && isWords(query.name, NAME_MOST);
}

function validRelist(query: RelistQuery, extra: string[] = []): boolean {
  return !!query && isDesigner(query.designer) && query.designer !== OFFICIAL && isFaceCode(query.code)
    && Number.isSafeInteger(query.version) && query.version > 0
    && typeof query.operation === "string" && /^[0-9a-f]{32}$/.test(query.operation)
    && typeof query.restoreVersion === "string" && /^[0-9a-f]{64}$/.test(query.restoreVersion)
    && Object.keys(query).every(key => ["designer", "code", "operation", "version", "restoreVersion", ...extra].includes(key));
}

export class ForStudio extends WorkerEntrypoint<Env> implements AskedByStudio {
  /** Whether a valid record currently declares this Threads account. */
  async hasValidThreadsProof(username: string): Promise<boolean> {
    if (!isThreadsUsername(username)) return false;
    return proofLogOf(this.env).hasCurrentAccount("threads", username);
  }

  /** Writes the designer’s new attribution. Returns only its outcome. */
  async changeDesignerThreads(designer: string, threads: string): Promise<DesignerThreadsChange> {
    if (!isDesigner(designer) || designer === OFFICIAL || !isThreadsUsername(threads)) return "not_written";
    return facesOf(this.env).changeDesignerThreads(designer, threads);
  }

  /** Lists a work a maintainer approved. Asked again for the same one, it gives the face that is there. */
  list(work: StudioWork): Promise<StudioListing> {
    // Only a work its designer submitted under the review edition's terms, as the studio
    // says it was: a studio built before it sent them, or one under other terms, is
    // refused, so the two deploy together. A staged edition cannot strand approvals
    // that the studio still issues under review terms.
    if ("operation" in work || "rights" in work || "agree" in work || work.terms !== REVIEW_TERMS_SHA256) return Promise.resolve({ came: "refused", why: "licence" });
    return facesOf(this.env).whileListing(work.designer, work.id, () => listStudioWork(this.env, work));
  }

  /** Separate RPC so a previous build cannot interpret a publication as approval. */
  async publish(work: Publication | (PublicationQuery & { readonly cancel: true })): Promise<StudioListing> {
    if (!validOperation(work)) return { came: "refused", why: "licence" };
    const faces = facesOf(this.env);
    const { designer, id, operation, revision } = work;
    if ("cancel" in work) {
      if (work.cancel === true && Object.keys(work).sort().join(",") === "cancel,designer,id,operation,revision") {
        await faces.finishRefusal({ designer, id, operation, revision });
      }
      return { came: "refused", why: "series" };
    }
    const edition = publicationEdition(this.env);
    if (!edition || work.terms !== edition || work.rights !== true || work.agree !== true) {
      await faces.finishRefusal({ designer, id, operation, revision });
      return { came: "refused", why: "licence" };
    }
    if (Object.keys(work).some(key => !["designer", "id", "threads", "name", "series", "categories", "ink", "shade",
      "picture", "operation", "revision", "terms", "rights", "agree"].includes(key))) return { came: "refused", why: "code_taken" };
    return faces.whileListing(designer, id, async () => {
      const result = await listStudioWork(this.env, work);
      if (result.came === "refused") await faces.finishRefusal({ designer, id, operation, revision });
      return result;
    });
  }

  async publicationStatus(query: PublicationQuery): Promise<PublicationStatus> {
    if (!validOperation(query)) return { result: "unknown" };
    try {
      return await facesOf(this.env).publicationStatus(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  /** Only look up series codes already held by this designer's studio. */
  async seriesNames(designer: string, codes: string[]) {
    if (!publicationEdition(this.env) || !isDesigner(designer) || designer === OFFICIAL ||
        !Array.isArray(codes) || !codes.length || !codes.every(code => isSeriesCode(code))) return null;
    return facesOf(this.env).seriesNames(designer, codes);
  }

  async organize(query: Organize): Promise<SeriesResult> {
    if (!publicationEdition(this.env) || !validSeriesEdit(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).organize(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  async organizeStatus(query: Organize): Promise<SeriesResult> {
    if (!validSeriesEdit(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).organizeStatus(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  async rename(query: Rename): Promise<RenameStatus> {
    if (!publicationEdition(this.env) || !validRename(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).renameByDesigner(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  async renameStatus(query: Rename): Promise<RenameStatus> {
    if (!validRename(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).renameStatus(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  /** Not behind the self-publishing edition: a designer stops and resumes in the review flow too (ADR-0043). */
  async offer(query: OfferingChange): Promise<OfferingStatus> {
    if (!validOfferingChange(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).offerByDesigner(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  async offeringStatus(query: OfferingChange): Promise<OfferingStatus> {
    if (!validOfferingChange(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).offeringStatus(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  async unlist(query: Unlisting): Promise<UnlistStatus> {
    if (!publicationEdition(this.env) || !validOperationOnFace(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).unlistByDesigner(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  async unlistStatus(query: Unlisting): Promise<UnlistStatus> {
    if (!validOperationOnFace(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).unlistStatus(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  async relist(grant: RelistRequest): Promise<RelistStatus> {
    const fields = grant && typeof grant === "object" && "cancel" in grant ? ["cancel"] : ["terms", "rights", "agree", "categories"];
    if (!validRelist(grant, fields)) return { result: "refused" };
    if (!publicationEdition(this.env)) return { result: "unavailable" };
    try {
      return await facesOf(this.env).relistByDesigner(grant);
    } catch {
      return { result: "unavailable" };
    }
  }

  async relistStatus(query: RelistQuery): Promise<RelistStatus> {
    if (!validRelist(query)) return { result: "refused" };
    try {
      return await facesOf(this.env).relistStatus(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  /** Read only. Never fall back to a public code or replay a listing. */
  async listingStatus(query: ListingQuery): Promise<ListingStatus> {
    if (!query || !isDesigner(query.designer) || query.designer === OFFICIAL ||
        typeof query.id !== "string" || !/^[0-9a-f]{32}$/.test(query.id) ||
        typeof query.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(query.sha256) ||
        (query.code !== null && !isFaceCode(query.code)) ||
        (query.at !== null && (query.code === null || typeof query.at !== "string" || !Number.isFinite(Date.parse(query.at))))) {
      return { result: "unknown" };
    }
    try {
      return await facesOf(this.env).listingStatus(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  topics(): Promise<readonly Topic[]> {
    return facesOf(this.env).topics();
  }

  async changeTopics(query: TopicChange): Promise<TopicResult> {
    if (!publicationEdition(this.env) || !query || !isDesigner(query.designer) || query.designer === OFFICIAL ||
        !isFaceCode(query.code) || typeof query.version !== "string" || !/^[0-9a-f]{64}$/.test(query.version) ||
        typeof query.operation !== "string" || !/^[0-9a-f]{64}$/.test(query.operation) ||
        !Array.isArray(query.subjects) || !query.subjects.length || !query.subjects.every(isCode) ||
        new Set(query.subjects).size !== query.subjects.length ||
        Object.keys(query).some(k => !["designer", "code", "version", "subjects", "operation"].includes(k))) return "refused";
    try {
      return await facesOf(this.env).changeTopics(query);
    } catch {
      return "unavailable";
    }
  }

  async copyPicture(query: CopyPictureQuery): Promise<CopyPicture> {
    if (!publicationEdition(this.env) || !query || !isDesigner(query.designer) || query.designer === OFFICIAL ||
        !isFaceCode(query.code) || Object.keys(query).some(key => key !== "designer" && key !== "code")) return { result: "refused" };
    try {
      return await facesOf(this.env).copyPublicPicture(query);
    } catch {
      return { result: "unavailable" };
    }
  }

  reportReviewCounts(counts: ReviewCounts): Promise<boolean> {
    return keepReviewCounts(this.env.CONNECTION_LOG, counts);
  }

  async proofsUsingFace(code: string, withStatus?: true): Promise<FaceUsage | readonly FaceProof[] | null> {
    const listedAt = isFaceCode(code) ? await facesOf(this.env).listedDesignerFaceAt(code) : null;
    const proofs = listedAt === null ? [] : await this.#publicUses(code);
    return withStatus ? { listedAt, proofs } : proofs;
  }

  async #publicUses(code: string): Promise<readonly FaceProof[] | null> {
    const proofs = await proofLogOf(this.env).proofsUsingFace(code);
    if (!proofs?.length) return proofs;
    const stops = await displayStopsOf(this.env).decisions(proofs.map(({ scopedId, username }) => ({ scopedId, username })));
    return proofs.flatMap(({ shortId, username }, i) => stops[i] === null ? [{ shortId, username }] : []);
  }
}
