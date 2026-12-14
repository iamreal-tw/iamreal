// A designer's work as the studio sees it (#769, #770): a face that is not
// listed yet. accounts.ts keeps them, work-pages.ts shows them. This file holds no
// code of the Worker's runtime, so that the pages and the tests read it on
// their own.
import { SHADE_ORDER } from "../../worker/src/face-shade.ts";
import contract from "../../design/face-contract.json" with { type: "json" };
import { type BlockContrast, CONTRAST_LEAST, completeCheck, tooFaint } from "../../worker/src/face-check.ts";
import type { Shade } from "../../worker/src/face-shade.ts";
import type { AskedByStudio, ListedTopics, ListingStatus, StudioRefusal, Topic } from "../../worker/src/studio-listing.ts";
import { CATEGORY_NAME_MOST, isCode, isDescription, isWords } from "../../worker/src/face-list.ts";
import type { Ink } from "../../worker/src/face-list.ts";
import { TERMS_SHA256 } from "./terms.ts";

export { completeCheck };

/** The most works that are not listed yet one account has at a time (#764, 定了的, 3). */
export const WORKS_MOST = 10;

/**
 * The most works the studio keeps in all. They are in the accounts' object
 * (accounts.ts), which holds 10 GB; a work's pictures are 10.8 MB at the very
 * most (README.md, "作品"), so these fill about half of it. A studio whose
 * storage was full could not log anyone in either.
 */
export const WORKS_MOST_ALL = 500;

/** The most pictures one account uploads in a day (Taiwan's), the ones that are not taken too. */
export const UPLOADS_PER_DAY = 30;

/** A saved return reason independent of the guideline IDs. */
export const CURATION_DIRECTION = "curation-direction";

/** Null means no reliable answer, including during a staggered rollout. */
export type Topics = readonly Topic[] | null;

export async function readTopics(binding: unknown): Promise<Topics> {
  try {
    return topicsOf(await (binding as AskedByStudio).topics());
  } catch {
    return null;
  }
}

/** A back end from before descriptions (#1696) sends none: its topics have no description, and stay choices. */
function topicsOf(value: unknown): Topic[] | null {
  if (!Array.isArray(value)) return null;
  const topics = value.map(t => t && { ...t, description: t.description ?? "" } as Topic);
  return topics.every(t => t && isCode(t.code) && isWords(t.name, CATEGORY_NAME_MOST) && Number.isSafeInteger(t.position) &&
      isDescription(t.description))
    && new Set(topics.map(t => t.code)).size === topics.length ? topics : null;
}

/** The choices, selection and version have to come from one owner-checked reply. */
export function listedTopics(listing?: ListingStatus): ListedTopics | null {
  if (listing?.result !== "written" || listing.current.state !== "listed") return null;
  const topics = listing.topics;
  const choices = topicsOf(topics?.choices);
  return topics && typeof topics.version === "string" && /^[0-9a-f]{64}$/.test(topics.version) && choices
    && Array.isArray(topics.selected) && allowedSubjects(topics.selected, choices) ? { ...topics, choices } : null;
}

export function allowedSubjects(subjects: readonly string[], topics: Topics): boolean {
  return topics !== null && new Set(subjects).size === subjects.length && subjects.every(code => topics.some(t => t.code === code));
}

/** How the words are drawn on a work. */
export interface WordsOn {
  /** The colour of the words: `light` is white, `dark` is ink. */
  readonly ink: Ink;
  /** The saved level, drawn under white words only. */
  readonly shade: Shade;
}

export type Appearance = Shade | "ink";
export const APPEARANCES: readonly Appearance[] = [...SHADE_ORDER, "ink"];
export const appearanceOf = ({ ink, shade }: WordsOn): Appearance => ink === "dark" ? "ink" : shade;
export function wordsForAppearance(appearance: Appearance): WordsOn {
  return appearance === "ink" ? { ink: "dark", shade: "none" } : { ink: "light", shade: appearance };
}

export const isAppearance = (value: string): value is Appearance => APPEARANCES.some((appearance) => appearance === value);
export type AppearanceContrasts = Readonly<Record<Appearance, readonly BlockContrast[]>>;

export function completeAppearances(measurements: Partial<AppearanceContrasts> | undefined): measurements is AppearanceContrasts {
  return measurements != null && APPEARANCES.every(key => completeCheck(measurements[key]));
}

/** Prefer no shade, then the lightest passing shade. On ties keep the earlier choice. */
export function firstAppearance(measurements: AppearanceContrasts): Appearance | null {
  if (!completeAppearances(measurements)) return null;
  const minimum = (appearance: Appearance) => Math.min(...measurements[appearance].map(({ contrast }) => contrast));
  const white = minimum("none");
  const ink = minimum("ink");
  let best: Appearance = ink > white ? "ink" : "none";
  let highest = Math.max(white, ink);
  if (highest >= CONTRAST_LEAST) return best;
  for (const shade of SHADE_ORDER) {
    if (shade === "none") continue;
    const ratio = minimum(shade);
    if (ratio >= CONTRAST_LEAST) return shade;
    if (ratio > highest) {
      best = shade;
      highest = ratio;
    }
  }
  return best;
}

/** What its designer says of a work. */
export interface WorkFields extends WordsOn {
  /** Its name, or "" while it has none. */
  readonly name: string;
  readonly subjects: readonly string[];
}

/**
 * Where a work is on its way to the list of faces (#764): a draft, until its
 * designer submits it; in review, until a maintainer approves or returns
 * it. A returned one is changed and submitted again. An approved one is
 * being listed by the back end (listing.ts): it is listed then, or back
 * in review if the back end refuses it; it stays approved while the
 * back end does not answer, until a maintainer asks again (#771).
 */
export type WorkState = "draft" | "in_review" | "returned" | "approved" | "publishing" | "listed";

/** A series of a designer's (worker/README.md, 設計師和系列), as the studio has it: made when a work is saved into it. */
export interface Series {
  /** 16 hexadecimal digits, made at random. Not the code the back end gives a series. */
  readonly id: string;
  readonly name: string;
  readonly label?: string;
}

/** The series selected for a work: one there is (`id`), a new one, or none. */
export type SeriesChoice = { readonly kind: "none" } | { readonly kind: "one"; readonly id: string } | { readonly kind: "new"; readonly name: string };

/** A work, its pictures apart, as its designer sees it. The code is public once the face is listed. */
export interface Work extends WorkFields {
  /** 32 hexadecimal digits, made at random: the only thing its addresses are made of. */
  readonly id: string;
  /** The contrast of every block of words, with each account it is measured with (worker/src/face-check.ts, `contrastsOf`). Measured of this picture and this `ink` and `shade`. */
  readonly contrasts: readonly BlockContrast[];
  /** Measurements of the current picture, absent on works saved before comparison. */
  readonly appearanceContrasts?: AppearanceContrasts;
  /** Raised with every change: a change that was made of an earlier one is not taken (accounts.ts). */
  readonly revision: number;
  /** Changes only when the original picture is replaced. */
  readonly pictureVersion: number;
  readonly state: WorkState;
  /** The series it was last saved into; null for none. */
  readonly series: Series | null;
  /** When it was last submitted, in milliseconds; null before. */
  readonly submitted: number | null;
  /** The SHA-256 of the terms agreed to when it was last submitted (terms.ts, `TERMS_SHA256`); null before. Read from storage, absent elsewhere. */
  readonly terms?: string | null;
  /** Why it was returned; null in any other state. */
  readonly reason: string | null;
  /** Stable IDs selected on return, including the curation reason. Empty for text-only returns. */
  readonly reasonRules: readonly string[];
  /** Public listing time for which the maintainer was notified of a takedown request. */
  readonly takedownFor?: string;
  /** When the back end listed it, in milliseconds, and what identifies its page and picture; null before. */
  readonly listed: { readonly at: number; readonly code: string; readonly picture: string } | null;
}

/** Whether its designer may change a work: not once it is submitted, until it is returned. */
export const mayChange = (work: Pick<Work, "state">): boolean => work.state === "draft" || work.state === "returned";

/** A submission must be withdrawn before its designer can delete it. */
export const mayDelete = mayChange;

/** What a work has to have before it is submitted. */
export type Missing = "name" | "subjects" | "contrast";
export const missingOf = (work: Pick<Work, "name" | "subjects" | "contrasts">): Missing[] => [
  ...(work.name === "" ? (["name"] as const) : []),
  ...(work.subjects.length === 0 ? (["subjects"] as const) : []),
  ...(!completeCheck(work.contrasts) || tooFaint(work.contrasts).length > 0 ? (["contrast"] as const) : []),
];

/** The most characters of why a work is returned. */
export const REASON_MOST = 1000;

/** A work in review, or one that is approved and not listed yet, as the review pages show it: with whose it is. */
export interface InReview {
  readonly work: Work;
  readonly email: string;
  readonly credit: string;
  readonly link: string | null;
}

/** A contrast refusal without readings means the back end could not measure the picture. */
export type ReviewRefusal = StudioRefusal | "measurement";

/** Whether the designer submitted it under terms other than the studio's now: it goes back to them to agree again before it can be approved. */
export const earlierTerms = (work: Pick<Work, "terms">): boolean => work.terms !== undefined && work.terms !== TERMS_SHA256;

/** The approval form and its handler require a complete reading, available topics and the current terms. */
export const mayApprove = (work: Work, topics: Topics): boolean =>
  topics !== null && topics.length > 0 && completeCheck(work.contrasts) && !earlierTerms(work);

/** What a maintainer says of a work that is approved. The back end is asked to list it with this, and with the same again if it did not answer. */
export interface Approval {
  readonly subjects: readonly string[];
  /** The face's code, if the maintainer gave one; null for one the back end makes when the face is listed (#786). */
  readonly code: string | null;
}

/**
 * The pictures kept of a work, each a PNG this Worker wrote (picture.ts):
 * the picture whole, the copy of it a card is drawn from, and a thumbnail.
 */
export interface Pictures {
  readonly whole: Uint8Array;
  readonly copy: Uint8Array;
  readonly thumbnail: Uint8Array;
}
export type PictureKind = keyof Pictures;

/** Why a picture may not be uploaded now: the account has WORKS_MOST works, the studio has WORKS_MOST_ALL, or the account uploaded UPLOADS_PER_DAY today. */
export type UploadRefusal = Exclude<keyof typeof contract.uploadRefusals, "no_file" | "too_large" | "busy">;
