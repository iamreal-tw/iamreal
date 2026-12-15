// What the designers' studio asks the back end (for-studio.ts) and what it
// is answered (ADR-0043): listing a face, reporting review counts, and reading public face usage.
// No code of the runtime and no binding is here: the studio
// (studio/) shares the contract and the cutover check with this Worker.
import type contract from "../../design/face-contract.json";
import type { BlockContrast } from "./face-check.ts";
import type { Ink, ListRefusal } from "./face-list.ts";
import type { Shade } from "./face-shade.ts";

/** Both Workers must reject grants under the manual review edition. */
export const REVIEW_TERMS_SHA256 = "a3ccfef56ae42514b7c4f1075d7eae528001dd8abc8516e210d3a632ea40ba4a";

export function publicationEdition(settings: object): string | null {
  const { SELF_PUBLISH_TERMS_SHA256: hash } = settings as { SELF_PUBLISH_TERMS_SHA256?: string };
  return typeof hash === "string" && hash !== REVIEW_TERMS_SHA256 && /^[0-9a-f]{64}$/.test(hash) ? hash : null;
}

/** A work a maintainer approved on the studio's review pages, as the studio asks for it to be listed. */
export interface StudioWork {
  /** The studio's own ID of the work, 32 hexadecimal digits made at random: asked again with the same one, the back end gives the face it listed. Kept by the back end, and in nothing public. */
  readonly id: string;
  /** The face's code, if the maintainer gave one; null for one the server makes. */
  readonly code: string | null;
  readonly name: string;
  /** The designer’s confirmed Threads username. */
  readonly threads: string;
  readonly ink: Ink;
  readonly shade: Shade | boolean;
  readonly crop?: string;
  /** The designer number of the account: never `official`. */
  readonly designer: string;
  readonly categories: readonly string[];
  /** The SHA-256 of the terms the designer agreed to when they submitted it (studio/src/terms.ts): the review edition's. The back end keeps it with the face, as what it is licensed under after the studio deletes the account. */
  readonly terms: string;
  /** The picture, a PNG. */
  readonly picture: Uint8Array;
}

/**
 * Why a work is not listed, and nothing was: what `ListRefusal` says, or
 * `unlisted`: the face of this work was listed before and is
 * unlisted now. A retry cannot restore it. Not in it: `not_written`.
 */
export type StudioRefusal = "crop" | Exclude<ListRefusal, "not_written"> | Extract<keyof typeof contract.listingRefusals, "unlisted">;

/**
 * What asking came to. Listed: the face's code, where
 * its picture is in the public data (`faceKey`), and when it was listed, as the public file
 * writes it; the same for a work that was listed already (`Faces.addWork`). `not_written`: the bucket did not take what had to be
 * written, and the same is to be asked again. Asking again is always safe.
 */
export type StudioListing =
  | { readonly came: "listed"; readonly code: string; readonly picture: string; readonly at: string }
  | { readonly came: "refused"; readonly why: StudioRefusal; readonly contrasts?: readonly BlockContrast[] }
  | { readonly came: "not_written" };

/** Legacy first listing used the random work ID itself as the operation ID.
 * The approved picture's digest disambiguates a line left without a row.
 * A known receipt must match too. No draft, email or picture bytes. */
export interface ListingQuery {
  readonly id: string;
  readonly designer: string;
  readonly code: string | null;
  readonly sha256: string;
  readonly at: string | null;
}

/**
 * Whether a face is listed now: listed; banned by a maintainer (ADR-0043,
 * 禁止使用), with the reason for its designer, which only its designer's
 * status gets; or taken down before bans, as recorded then.
 */
export type CurrentListing =
  | { readonly state: "listed"; readonly at: string }
  | { readonly state: "banned"; readonly at: string; readonly reason: string | null }
  | { readonly state: "unlisted"; readonly at: string; readonly by: "maintainer" | "unknown"; readonly reason: "requested" | "curation" | "technical" | "review" | "unknown" };

/**
 * Whether other card holders may choose the face (ADR-0043, 停止提供): kept by
 * the back end alone, in no public line. A stopped face is still drawn on
 * the cards that have it. `account`: its designer's account was deleted or
 * disabled (#1691), and nobody resumes it.
 */
export type Offering = { readonly state: "offered" } | { readonly state: "stopped"; readonly by: "designer" | "maintainer" | "account" };
/** The offering and its version: 1 before any change, one more with each. */
export interface OfferingNow {
  readonly version: number;
  readonly current: Offering;
}

/** Version counts public listing changes of this face, including same-second changes. */
export type ListingStatus =
  | { readonly result: "written"; readonly first: Omit<Extract<StudioListing, { came: "listed" }>, "came">; readonly version: number; readonly current: CurrentListing; readonly topics?: ListedTopics; readonly offering?: OfferingNow }
  | { readonly result: "processing" }
  | { readonly result: "not_written" | "partial" | "unknown" | "unavailable" };

interface FaceOperation {
  readonly designer: string;
  readonly code: string;
  readonly version: number;
  readonly operation: string;
}

async function operationHash(parts: readonly (string | number | null)[]): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify(parts));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

/** Stopping or resuming the offering of one's own face, at the offering's version (`OfferingNow`). */
export type OfferingChange = FaceOperation & { readonly action: "stop" | "resume" };

/** Same across tabs and after a lost reply. The work ID stays in the back end. */
export function offeringOperation(id: string, { designer, code, version, action }: Omit<OfferingChange, "operation">): Promise<string> {
  return operationHash(["offering", id, designer, code, version, action]);
}

/**
 * `written`: this change was made, now or before; the offering is as it is
 * now. `not_written`: it was not, and may be. `stale`: it was not, and the
 * version moved on. `refused`: it may not be made (not the owner's face, a
 * resume of a stop that is not the designer's, a stop of a stopped face).
 */
export type OfferingStatus =
  | { readonly result: "written" | "not_written" | "stale"; readonly version: number; readonly offering: Offering }
  | { readonly result: "refused" | "unavailable" };

/** What a maintainer's stop or resume came to. */
export type OfferingChanged = "done" | "unchanged" | "unknown" | "stale";

/** Identifies exactly one confirmed edition. No client-selected code or digest. */
export type PublicationQuery = Pick<StudioWork, "id" | "designer"> & {
  readonly operation: string;
  readonly revision: number;
};
export type Publication = Omit<StudioWork, "code" | "shade"> & PublicationQuery & {
  readonly shade: Shade;
  readonly terms: string;
  readonly rights: true;
  readonly agree: true;
};

export type PublicationStatus = ListingStatus | { readonly result: "reserved" } | { readonly result: "refused" };

/** The two totals that may cross from the studio to the back end. */
export interface ReviewCounts {
  readonly registrations: number;
  readonly works: number;
}

/** The two public fields of a proof shown to the designer of its chosen face. */
export type FaceProof = {
  readonly username: string;
  readonly shortId: string;
};

/** A listed work's status and its current public uses, if those could be read. */
export type FaceUsage = { readonly listedAt: string | null; readonly proofs: readonly FaceProof[] | null };

/** Only the result of the attribution change crosses back to the studio. */
export type DesignerThreadsChange = "saved" | "no_proof" | "not_written";

/** Only categories open to submissions, in display order. No membership or settings. */
export interface Topic {
  readonly code: string;
  readonly name: string;
  /** The maintainer's line of what the topic takes; empty for none. It helps the choice and is no rule of review. */
  readonly description: string;
  readonly position: number;
}

/** Only the current designer's editable memberships, with the choices from the same read. */
export interface ListedTopics {
  readonly version: string;
  readonly choices: readonly Topic[];
  readonly selected: readonly string[];
}

export function topicOperation(id: string, { designer, code, version, subjects }: Omit<TopicChange, "operation">): Promise<string> {
  return operationHash(["topics", id, designer, code, version, ...[...subjects].sort()]);
}

export interface TopicChange {
  readonly operation: string;
  readonly designer: string;
  readonly code: string;
  readonly version: string;
  readonly subjects: readonly string[];
}
export type TopicResult = "saved" | "stale" | "refused" | "unavailable";

/**
 * A designer's own faces, each one ever listed, in the order the designer set
 * (#1698, ADR-0043). `shown`: their page lists it now (listed, and offered);
 * one not shown keeps its place. The order is kept by the back end alone, in
 * no public line.
 */
export type DesignerOrder = readonly { readonly code: string; readonly shown: boolean }[];

/**
 * A new order of every face of one's own: `faces`, made of `previous`, the
 * order as it was read. Taken only while the order is still `previous`.
 */
export interface OrderChange {
  readonly designer: string;
  readonly previous: readonly string[];
  readonly faces: readonly string[];
}
/** `saved`: the order is `faces` now, by this change or one before it. `stale`: it was not `previous` any more, and nothing was saved. `refused`: not an order of one's own faces. */
export type OrderResult = "saved" | "stale" | "refused" | "unavailable";

/** What the entrypoint of the back end has (for-studio.ts, `ForStudio`), and nothing more. */
export interface AskedByStudio {
  hasValidThreadsProof(username: string): Promise<boolean>;
  changeDesignerThreads(designer: string, threads: string): Promise<DesignerThreadsChange>;
  list(work: StudioWork): Promise<StudioListing>;
  publish(work: Publication | (PublicationQuery & { readonly cancel: true })): Promise<StudioListing>;
  publicationStatus(query: PublicationQuery): Promise<PublicationStatus>;
  listingStatus(query: ListingQuery): Promise<ListingStatus>;
  offer(query: OfferingChange): Promise<OfferingStatus>;
  offeringStatus(query: OfferingChange): Promise<OfferingStatus>;
  /** Stops every face of this designer number, before the studio deletes its account (#1691). `refused`: not a designer's number. */
  closeDesigner(designer: string): Promise<"done" | "refused">;
  /** Null: not a designer's number, or one that is closed. */
  designerOrder(designer: string): Promise<DesignerOrder | null>;
  changeOrder(change: OrderChange): Promise<OrderResult>;
  topics(): Promise<readonly Topic[]>;
  changeTopics(query: TopicChange): Promise<TopicResult>;
  reportReviewCounts(counts: ReviewCounts): Promise<boolean>;
  /** The current public list. The status option keeps the older Worker reply readable during rollout. */
  proofsUsingFace(code: string, withStatus?: true): Promise<FaceUsage | readonly FaceProof[] | null>;
}
