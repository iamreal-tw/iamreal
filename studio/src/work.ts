// A designer's work as the studio sees it (#769): a face that is not listed
// yet. accounts.ts keeps them, work-pages.ts shows them. This file holds no
// code of the Worker's runtime, so that the pages and the tests read it on
// their own.
import type { BlockContrast } from "../../worker/src/face-check.ts";
import type { Ink } from "../../worker/src/face-list.ts";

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

/** What a face shows (#764): the codes of the back end's categories (worker/README.md) and their names, but the one of the faces this project provides, which no designer's face is in. */
export const SUBJECTS = { taiwan: "台灣", plants: "植物", animals: "動物", food: "食物", nature: "自然風景", culture: "人文", other: "其他" } as const;
export type Subject = keyof typeof SUBJECTS;
export const isSubject = (v: string): v is Subject => Object.hasOwn(SUBJECTS, v);

/** How the words are drawn on a work. */
export interface WordsOn {
  /** The colour of the words: `light` is white, `dark` is ink. */
  readonly ink: Ink;
  /** Whether the shade is laid under them; under white words only (worker/src/pages/proof-card.ts, `shaded`). */
  readonly shade: boolean;
}

/** How a new work starts: white words with their shade, as faces do unless they say otherwise (design/DESIGN.md, 字後面的漸層). */
export const FIRST_WORDS: WordsOn = { ink: "light", shade: true };

/** What its designer says of a work. */
export interface WorkFields extends WordsOn {
  /** Its name, or "" while it has none. */
  readonly name: string;
  readonly subjects: readonly Subject[];
}

/** A work, its pictures apart. */
export interface Work extends WorkFields {
  /** 32 hexadecimal digits, made at random: the only thing its addresses are made of. */
  readonly id: string;
  /** The contrast of every block of words, with each account it is measured with (worker/src/face-check.ts, `contrastsOf`). Measured of this picture and this `ink` and `shade`. */
  readonly contrasts: readonly BlockContrast[];
  /** Raised with every change: a change that was made of an earlier one is not taken (accounts.ts). */
  readonly revision: number;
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
export type UploadRefusal = "works" | "studio_full" | "uploads";
