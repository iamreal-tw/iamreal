// What the designers' studio asks the back end (for-studio.ts) and what it
// is answered (ADR-0043): listing a face, reporting review counts, and reading public face usage.
// No code of the runtime and no binding is here: the studio
// (studio/) shares the contract and the cutover check with this Worker.
import type { Violation } from "./face-hold.ts";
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
  /** The designer number of the account: never `official`. */
  readonly designer: string;
  /** Null for none; the code of one the back end made; or the name of one, which is made if its designer has none of that name. */
  readonly series: { readonly code: string } | { readonly name: string } | null;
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
export type StudioRefusal = Exclude<ListRefusal, "not_written"> | Extract<keyof typeof contract.listingRefusals, "unlisted">;

/**
 * What asking came to. Listed: the face's code, its series' code and where
 * its picture is in the public data (`faceKey`), and when it was listed, as the public file
 * writes it; the same for a work that was listed already (`Faces.addWork`). `not_written`: the bucket did not take what had to be
 * written, and the same is to be asked again. Asking again is always safe.
 */
export type StudioListing =
  | { readonly came: "listed"; readonly code: string; readonly series: string | null; readonly picture: string; readonly at: string }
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

export interface RestoreOffer {
  readonly canRestore: true;
  readonly restoreVersion: string;
  readonly credit: string;
  readonly name: string;
  readonly seriesName: string | null;
  readonly categories: readonly string[];
}

export type CurrentListing =
  | { readonly state: "listed"; readonly at: string; readonly canRestore: false; readonly canCopy?: true }
  | { readonly state: "unlisted"; readonly at: string; readonly by: "designer" | "maintainer" | "unknown"; readonly reason: "requested" | "curation" | "technical" | "review" | "unknown"; readonly restriction?: Violation | "released" } &
    ({ readonly canRestore: false } | RestoreOffer);

/**
 * Whether other card holders may choose the face (ADR-0043, 停止提供): kept by
 * the back end alone, in no public line. A stopped face is still drawn on
 * the cards that have it.
 */
export type Offering = { readonly state: "offered" } | { readonly state: "stopped"; readonly by: "designer" | "maintainer" };
/** The offering and its version: 1 before any change, one more with each. */
export interface OfferingNow {
  readonly version: number;
  readonly current: Offering;
}

/** Version counts public listing changes of this face, including same-second changes. */
export type ListingStatus =
  | { readonly result: "written"; readonly first: Omit<Extract<StudioListing, { came: "listed" }>, "came">; readonly version: number; readonly current: CurrentListing; readonly topics?: ListedTopics; readonly organize?: SeriesOffer; readonly rename?: { readonly version: number; readonly name: string }; readonly offering?: OfferingNow }
  | { readonly result: "processing"; readonly unlistVersion?: number }
  | { readonly result: "not_written" | "partial" | "unknown" | "unavailable" };

/** Only the owner and code of one currently public card face. */
export interface CopyPictureQuery {
  readonly designer: string;
  readonly code: string;
}
export type CopyPicture =
  | { readonly result: "ready"; readonly picture: Uint8Array; readonly sha256: string }
  | { readonly result: "refused" | "unavailable" };

interface FaceOperation {
  readonly designer: string;
  readonly code: string;
  readonly version: number;
  readonly operation: string;
}

/** Version counts only list and unlist lines of this face. */
export type Unlisting = FaceOperation;
/** Version counts list, unlist and update lines of this face, independent of the clock. */
export type Rename = FaceOperation & { readonly name: string };
export type RenameStatus =
  | { readonly result: "written" | "stale"; readonly version: number; readonly name: string }
  | { readonly result: "not_written" | "recover" | "refused" | "unavailable" };

export type PublicSeries = { readonly code: string; readonly name: string };
export interface SeriesOffer {
  /** Number of public series, listing, removal and update lines for this designer. */
  readonly version: number;
  readonly current: string | null;
}
export type SeriesChange =
  | { readonly kind: "create"; readonly name: string }
  | { readonly kind: "move"; readonly series: string | null }
  | { readonly kind: "rename"; readonly series: string; readonly name: string };
export type Organize = FaceOperation & { readonly change: SeriesChange };
export type SeriesResult =
  | { readonly result: "written"; readonly series: PublicSeries | null }
  | { readonly result: "duplicate" | "refused" | "not_written" | "recover" | "unavailable" };

export function seriesOperation(id: string, { designer, code, version, change }: Omit<Organize, "operation">): Promise<string> {
  return operationHash(["series", id, designer, code, version, change.kind,
    "series" in change ? change.series : null, "name" in change ? change.name : null]);
}

async function operationHash(parts: readonly (string | number | null)[]): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify(parts));
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}

export function renameOperation(id: string, designer: string, code: string, version: number, name: string): Promise<string> {
  return operationHash(["rename", id, designer, code, version, name]);
}

/** Same across tabs and after a lost reply. The work ID stays out of the public file. */
export function unlistOperation(id: string, designer: string, code: string, version: number): Promise<string> {
  return operationHash(["unlist", id, designer, code, version]);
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
export type OfferingChanged = "done" | "unchanged" | "unknown";

export type UnlistStatus =
  | { readonly result: "written" | "not_written" | "stale"; readonly version: number; readonly current: CurrentListing }
  | { readonly result: "refused" | "unavailable" | "recover" | "cleanup" };

/** The opaque version binds the work, removal and latest restriction decision. */
export type RelistQuery = Unlisting & { readonly restoreVersion: string };
export type RelistGrant = RelistQuery & Pick<Publication, "terms" | "rights" | "agree" | "categories">;
/** Settle an expired grant without authorizing a new write. */
export type RelistRequest = RelistGrant | (RelistQuery & { readonly cancel: true });
export type RelistStatus =
  | { readonly result: "written"; readonly at: string; readonly version: number; readonly current: CurrentListing }
  | { readonly result: "not_written" | "recover" | "refused" | "unavailable" };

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

/** What the entrypoint of the back end has (for-studio.ts, `ForStudio`), and nothing more. */
export interface AskedByStudio {
  hasValidThreadsProof(username: string): Promise<boolean>;
  changeDesignerThreads(designer: string, threads: string): Promise<DesignerThreadsChange>;
  list(work: StudioWork): Promise<StudioListing>;
  publish(work: Publication | (PublicationQuery & { readonly cancel: true })): Promise<StudioListing>;
  publicationStatus(query: PublicationQuery): Promise<PublicationStatus>;
  seriesNames(designer: string, codes: string[]): Promise<PublicSeries[] | null>;
  organize(query: Organize): Promise<SeriesResult>;
  organizeStatus(query: Organize): Promise<SeriesResult>;
  rename(query: Rename): Promise<RenameStatus>;
  renameStatus(query: Rename): Promise<RenameStatus>;
  unlist(query: Unlisting): Promise<UnlistStatus>;
  unlistStatus(query: Unlisting): Promise<UnlistStatus>;
  relist(grant: RelistRequest): Promise<RelistStatus>;
  relistStatus(query: RelistQuery): Promise<RelistStatus>;
  listingStatus(query: ListingQuery): Promise<ListingStatus>;
  offer(query: OfferingChange): Promise<OfferingStatus>;
  offeringStatus(query: OfferingChange): Promise<OfferingStatus>;
  copyPicture(query: CopyPictureQuery): Promise<CopyPicture>;
  topics(): Promise<readonly Topic[]>;
  changeTopics(query: TopicChange): Promise<TopicResult>;
  reportReviewCounts(counts: ReviewCounts): Promise<boolean>;
  /** The current public list. The status option keeps the older Worker reply readable during rollout. */
  proofsUsingFace(code: string, withStatus?: true): Promise<FaceUsage | readonly FaceProof[] | null>;
}
