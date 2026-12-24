// The list of faces as plain values (#687, 定了的, 6 to 9): what a face is,
// what its fields may be, where its picture and the public list file are in
// the data bucket, and how its snapshot is serialized. Nothing here is
// of the Worker's runtime: the object that keeps the list and the action
// that lists a face are faces.ts, and the tests read this file without it.
import contract from "../../design/face-contract.json" with { type: "json" };
import type { BlockContrast } from "./face-check.ts";
import { type Shade, isShade } from "./face-shade.ts";
import { OFFICIAL, type Random, fromTheSystem, generated, isDesigner } from "./generated-id.ts";
import { platformsOf } from "iamreal-protocol/platforms.ts";
import { isFaceId } from "iamreal-protocol/face-id.ts";
import type { PngRefusal } from "./png-read.ts";

export const threadsFormat = platformsOf("production").find((row) => row.platform === "threads")!.format;

export const isThreadsUsername = (value: unknown): value is string => typeof value === "string" && threadsFormat.accepts(value);
export const threadsProfileUrl = (account: string): string => `https://www.threads.com/@${account}`;

/** The size of a face's picture, in pixels: the card at 600 dots an inch (#724). */
export const FACE_WIDTH = contract.submission.widthPx;
export const FACE_HEIGHT = contract.submission.heightPx;

/**
 * The largest picture taken, in bytes: 12 MiB. The first ten, drawn at 1712
 * by 1080, are 2.7 to 3.3 MB each; at 2022 by 1276 a picture of the same
 * kind is about 1.4 times that, and one with more grain more again. Far
 * under what one request to the Worker may carry (100 MB) and what a call to
 * the object may (32 MiB).
 */
export const FACE_MOST_BYTES = contract.submission.maxBytes;

/** The width of the copy the pages show and the link preview is drawn from: twice the widest a page shows the card (600). */
export const PAGE_COPY_WIDTH = contract.pageCopyWidthPx;
export const PAGE_COPY_HEIGHT = Math.round((PAGE_COPY_WIDTH * FACE_HEIGHT) / FACE_WIDTH);

/**
 * The width of a face's thumbnail in the list of faces (api.ts, `GET
 * /api/v1/faces`): a client shows three or four in a row on a phone, so
 * about 120 points wide, at three pixels to a point.
 */
export const THUMBNAIL_WIDTH = contract.thumbnailWidthPx;
export const THUMBNAIL_HEIGHT = Math.round((THUMBNAIL_WIDTH * FACE_HEIGHT) / FACE_WIDTH);

/** A part of a face, in the units a face is drawn in (pages/proof-card.ts, CARD_VIEW: 856 by 540). */
export interface FacePart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The part of a face a small card with no words is drawn with
 * (design/DESIGN.md, 沒有字的小卡): where a face has room for its subject,
 * under the two lines at the top right and above the line a long account is
 * written on. In the card's proportions, so a small card is one too.
 *
 * Its pictures are cached (FACE_CACHE): with another
 * part, or another SMALL_WIDTH, change their path too (`faceSmallPath` and
 * visitor.ts, FACE_SMALL).
 */
export const SMALL_PART: FacePart = contract.smallCard.cropUnits;

/** Top left in card units and zoom as a percentage of the original right-hand crop. */
export function smallPart(crop?: string): FacePart {
  if (crop === undefined) return SMALL_PART;
  const [x, y, zoom] = crop.split("-").map(Number) as [number, number, number];
  return { x, y, width: SMALL_PART.width * 100 / zoom, height: SMALL_PART.height * 100 / zoom };
}

export function validCrop(crop: unknown): crop is string {
  if (typeof crop !== "string" || !/^(0|[1-9][0-9]{0,2})-(0|[1-9][0-9]{0,2})-[1-9][0-9]{1,2}$/.test(crop)) return false;
  const { min, max } = contract.smallCard.zoomPercent;
  const zoom = Number(crop.split("-")[2]);
  const part = smallPart(crop);
  return zoom >= min && zoom <= max && part.x + part.width <= contract.card.widthUnits &&
    part.y + part.height <= contract.card.heightUnits;
}

/** The width of the picture of that part: twice the widest a page shows a small card (220, the row at the end of the home page). */
export const SMALL_WIDTH = contract.smallCard.widthPx;
export const SMALL_HEIGHT = Math.round((SMALL_WIDTH * SMALL_PART.height) / SMALL_PART.width);

/**
 * Where on this site the Worker sends a face's picture, its thumbnail and
 * the part of it a small card shows (visitor.ts). Not `/faces/`, the data domain's directory of the pictures:
 * the zone's rate limiting rule matches paths and not hosts, and it leaves
 * the data domain's directories out (README.md, "維護者的說明"), so a path
 * of the site under one of them would run the Worker without being counted.
 */
export const FACE_IMAGE_DIR = "/face-img/";

/** The path on this site of the thumbnail of the face whose picture has this SHA-256 (visitor.ts). */
export const faceThumbnailPath = (sha256: string): string => `${FACE_IMAGE_DIR}${sha256}.${THUMBNAIL_WIDTH}.png`;

/** The path on this site of the part of a face a small card shows (SMALL_PART), by the SHA-256 of its picture; drawn when it is asked for, never stored. */
export const faceSmallPath = (sha256: string, crop?: string): string =>
  `${FACE_IMAGE_DIR}${sha256}.small${crop ? "." + crop : ""}.png`;

/** The data bucket's key of a picture as it was uploaded (docs/api/card-proof.md, "Public files"). */
export const faceKey = (sha256: string): string => `faces/${sha256}.png`;
/** The key of the copy of it PAGE_COPY_WIDTH wide, which this object's code makes from it. */
export const facePageCopyKey = (sha256: string): string => `faces/${sha256}.${PAGE_COPY_WIDTH}.png`;
/** The thumbnail made from the page copy, under the same original hash. */
export const faceThumbnailKey = (sha256: string): string => `faces/${sha256}.${THUMBNAIL_WIDTH}.png`;
/** A face can be withdrawn from its hash URL. Leave time within the 14-day takedown window. */
export const FACE_CACHE = "public, max-age=86400, must-revalidate";

/** A key in the private bucket, outside the prefixes that expire. */
export const archivedFaceKey = (publicKey: string): string => `unlisted-${publicKey}`;

export const UNLIST_REASONS = ["designer_request", "curation", "technical", "account_control", "copyright", "legal", "other_content"] as const;
export type UnlistReason = typeof UNLIST_REASONS[number];

export const isUnlistReason = (reason: unknown): reason is UnlistReason => UNLIST_REASONS.some((known) => reason === known);

/** Stopping new choices does not change the face drawn on a card. */
export function shownFace<T>(chosen: string | null, fallback: string | null, listed: (code: string) => T | null): T | null {
  const face = chosen === null ? null : listed(chosen);
  return face ?? (fallback === null ? null : listed(fallback));
}

/** A complete snapshot of all listed faces. */
export const FACES_KEY = "faces/index.jsonl";
export const FACES_CACHE = "public, max-age=60";
export const FACES_TYPE = "application/x-ndjson";

/** A category's code: 1 to 40 lowercase letters, digits and hyphens, a letter or a digit at both ends. A face's code is in that form too, so a path of the admin with a face's code in it is read by this. */
const CODE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const isCode = (code: unknown): code is string => typeof code === "string" && CODE.test(code);

/** The code no face of the list has: the name of the face the Worker draws (pages/proof-card.ts, ISLAND_FACE), which the version of a link preview tells faces apart by. */
const KEPT_CODES: readonly string[] = ["island"];
/** The most characters of a face ID, for the pages that say so (studio/ has no other way to the protocol). */
export { MAX_FACE_ID_LENGTH } from "iamreal-protocol/face-id.ts";

/**
 * A code a face may be listed with: a face ID, whose format is written in
 * spec/scope.md, "Face ID", and nowhere else, and not one that is kept.
 */
export const isFaceCode = (code: unknown): code is string => typeof code === "string" && isFaceId(code) && !KEPT_CODES.includes(code);

/**
 * A code for a face that is listed with none (#786): `d-` and 8 lowercase
 * letters or digits, picked at random; a face ID, 10 characters.
 */
export function generatedCode(random: Random = fromTheSystem): string {
  return generated("d-", random);
}

/** A code the server makes that is not `taken`: made again until it is not. */
export function unusedCode(taken: (code: string) => boolean, make: () => string = generatedCode): string {
  for (;;) {
    const code = make();
    if (!taken(code)) return code;
  }
}

/** The most characters (Unicode code points) of a face's name, of its credit, of a category's name; the most bytes of a credit's link. */
export const NAME_MOST = contract.nameLimits.workCodePoints;
export const CREDIT_MOST = 60;
export const CREDIT_URL_MOST = 200;
export const CATEGORY_NAME_MOST = 20;
/** The most characters of a topic's description: one line of what it takes, for designers choosing it. */
export const CATEGORY_DESCRIPTION_MOST = 40;
/** A topic's description: none, or one line of words. */
export const isDescription = (v: unknown): v is string => v === "" || isWords(v, CATEGORY_DESCRIPTION_MOST);
/** The descriptions the seven launch topics start with (design/copy/studio-topics.md「題材的說明」); the maintainer changes them in the admin afterwards. */
export const STARTING_DESCRIPTIONS: Readonly<Record<string, string>> = {
  taiwan: "台灣島形、地圖、具有代表性的台灣意象",
  plants: "花卉、樹木及其他植物",
  animals: "野生動物、寵物、海洋生物",
  food: "料理、小吃、飲料、甜點",
  nature: "山林、海洋、天空、自然景觀",
  culture: "建築、街景、交通、節慶、生活文化",
  other: "抽象、幾何、幻想及其他創作",
};

/** A line of words: `most` characters at the most, at least one that is not white space, none a control character, no white space at either end. */
export const isWords = (v: unknown, most: number): v is string => typeof v === "string" && v.trim() === v && v !== "" && [...v].length <= most && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(v);

/**
 * Which licence a face's picture is under (design/face-terms.md): the
 * repository's, which every face this project provides is under (#2030); or
 * the terms for its designer (#748). `iamreal-only` was for some of the
 * project's faces before #2030: the schedule turns it into `repository`
 * (faces.ts, `maintainPictures`). A value is public in the list file and is
 * never renamed.
 */
export const LICENCES = ["repository", "face-terms", "iamreal-only"] as const;
export type Licence = (typeof LICENCES)[number];

/** The colour of the words on a face: `dark` is ink, `light` is white (pages/proof-card.ts). */
export type Ink = "dark" | "light";

/** The fields of a face as they come from outside, before `wrongField` has looked at them. */
export type TypedFields = { readonly [K in keyof FaceFields]?: unknown };

/** The fields given when listing a face. */
export interface FaceFields {
  /** Its code, a face ID (`isFaceCode`): the maintainer's, or the one the server made when none was given (`generatedCode`). No other face ever has it. */
  readonly code: string;
  readonly name: string;
  /** Who made it, as the page of a card writes it. */
  readonly credit: string;
  /** Where the credit leads: an https address, or "" for none. */
  readonly creditUrl: string;
  /** The colour of the words on it: ink on a light face, white on a dark one. */
  readonly ink: Ink;
  /** The setting of the shade between it and the words; it is laid under white words only (pages/proof-card.ts, `shadeUnderWords`). */
  readonly shade: Shade;
  readonly crop?: string;
  readonly maxOrdinal?: number;
  readonly licence: Licence;
  /** Who made it (`isDesigner`). */
  readonly designer: string;
}

/** A face of the list. */
export interface Face extends FaceFields {
  /** The SHA-256 of its picture as it was uploaded, in lowercase hex. */
  readonly sha256: string;
  /** When it was last listed (UTC, to the second). */
  readonly listedAt: string;
  /** When it was unlisted, or null while it is listed. */
  readonly unlistedAt: string | null;
}

/** Offering state and optional ordinal limit, read together by `FaceCatalog.choosable`. */
export type FaceAvailability = "none" | { state: "offered" | "kept"; maxOrdinal?: number };

export function eligibleForFace(maxOrdinal: number, ordinal: number | undefined): boolean {
  return ordinal !== undefined && ordinal <= maxOrdinal;
}

/** A category: its faces in the order they are shown. */
export interface Category {
  readonly code: string;
  readonly name: string;
  /** What it takes, in a line, for designers choosing it as a topic; empty for none. Not in the public answer. */
  readonly description: string;
  /** Its place among the categories: they are shown by this number, the least first, then by code. */
  readonly position: number;
  readonly faces: readonly string[];
}

/** A public portfolio with at least one listed face. Only the official portfolio has no Threads account. */
export interface DesignerWorks {
  readonly threads: string | null;
  readonly faces: readonly Face[];
}

/** Everything the object keeps. */
export interface FacesNow {
  /** Every face that was ever listed, by code. */
  readonly faces: readonly Face[];
  /** The categories, in the order they are shown. */
  readonly categories: readonly Category[];
  /** The faces of the row under "你的島民證明", in order. */
  readonly row: readonly string[];
  /** The default face's code, or null: then the default is the one the Worker draws (pages/proof-card.ts, ISLAND_FACE). */
  readonly defaultFace: string | null;
  /** The codes of the faces whose offering is stopped (ADR-0043, 停止提供): still drawn on the cards that chose them, and chosen by no other. */
  readonly stopped: readonly string[];
  /** The codes of every designer's faces, each designer's in the order they set (#1698, ADR-0043): what their page lists and their faces' pages recommend. Not the project's. */
  readonly designerOrder: readonly string[];
}

/**
 * Why a face is not listed. Of the fields: `code` (not a face ID, or one
 * that is kept), `code_taken` (a face of the list has it, listed or
 * unlisted), `name`, `credit`, `credit_url`, `ink`, `shade`,
 * `licence`, `designer`, `categories` (none, or one that is not there),
 * `official_only` (a designer's face, in the category of the faces this
 * project provides), `picture_taken` (another face, in any state, or
 * another work's first publication already has this PNG, #1688). Of
 * the picture: `too_large`, PngRefusal's five, and `contrast`. `not_written`:
 * the bucket did not take the picture or snapshot, and nothing was listed.
 */
export type ListRefusal = Exclude<keyof typeof contract.listingRefusals, "unlisted"> | Extract<keyof typeof contract.uploadRefusals, "too_large"> | PngRefusal;

/** What listing a face came to. With `contrast`, what was measured (face-check.ts). */
export type Listing = { readonly listed: true; readonly face: Face } | { readonly listed: false; readonly why: ListRefusal; readonly contrasts?: readonly BlockContrast[] };

export interface ContrastRefusal {
  readonly why: "contrast";
  /** Absent if the measurement itself failed. */
  readonly contrasts?: readonly BlockContrast[];
}

/**
 * What unlisting or listing again came to: done, `unknown` code, `unchanged`
 * (it was that way already), `not_written` (the snapshot was not written, and nothing
 * changed), or `picture_not_moved` (a storage operation needs retrying). Of
 * unlisting only: `bad_reason`. Of listing again only: `ContrastRefusal`, `no_category` (it would be in none),
 * `unknown_category` and `official_only` of a category it was to go into.
 */
export type Relisting = "done" | "unknown" | "unchanged" | "not_written" | "bad_reason" | ContrastRefusal | "picture_not_moved" | "no_category" | "unknown_category" | "official_only";

/** What changing a setting came to: done, or what is wrong with it. */
export type Setting = "done" | "code" | "code_taken" | "name" | "unknown_face" | "unlisted_face" | "limited_face" | "unknown_category" | "face_without_category" | "official_only";

/** One step of an order: up, to just before the one above it, or down, to just after the one below it. It names that one, so that a step sent twice is one step. */
export type Step = { readonly before: string } | { readonly after: string };
/** `order` with `one` and the one `step` names in each other's place, if that one is the next that way of those that count (`counts`); as it is, if it is not. */
export function moved(order: readonly string[], one: string, step: Step, counts: (other: string) => boolean = () => true): string[] {
  const out = [...order];
  const [past, by] = "before" in step ? [step.before, -1] : [step.after, 1];
  const from = order.indexOf(one);
  let to = from + by;
  while (from >= 0 && to >= 0 && to < order.length && !counts(order[to]!)) to += by;
  if (from < 0 || order[to] !== past) return out;
  [out[from], out[to]] = [past, one];
  return out;
}

/** The field of `fields` that is not in its form, or null. Every one must be there: a face with no licence or no designer is not listed. */
export function wrongField(fields: TypedFields): ListRefusal | null {
  if (!isFaceCode(fields.code)) return "code";
  if (!isWords(fields.name, NAME_MOST)) return "name";
  if (!isWords(fields.credit, CREDIT_MOST)) return "credit";
  if (fields.creditUrl !== "" && !isCreditUrl(fields.creditUrl)) return "credit_url";
  if (fields.ink !== "dark" && fields.ink !== "light") return "ink";
  if (!isShade(fields.shade)) return "shade";
  if (!LICENCES.includes(fields.licence as Licence)) return "licence";
  if (!isDesigner(fields.designer)) return "designer";
  return null;
}

/** An https address, in the one spelling `URL` gives it, with no credentials in it. */
export function isCreditUrl(v: unknown): v is string {
  if (typeof v !== "string" || new TextEncoder().encode(v).length > CREDIT_URL_MOST) return false;
  try {
    const url = new URL(v);
    return url.protocol === "https:" && url.username === "" && url.password === "" && url.href === v;
  } catch {
    return false;
  }
}

/** Publish only these fields. Stable ordering makes a lost PUT verifiable byte for byte. */
export function faceSnapshot(faces: readonly Face[]): string {
  return faces.filter(f => f.unlistedAt === null).sort((a, b) => a.code < b.code ? -1 : 1)
    .map(({ code, name, credit, creditUrl, designer, ink, shade, crop, sha256, licence, maxOrdinal }) =>
      JSON.stringify({ code, name, credit, credit_url: creditUrl, designer, ink, shade, crop, sha256, licence, max_ordinal: maxOrdinal }) + "\n")
    .join("");
}
export const withDesignerCredit = (face: Face, threads: string | undefined): Face =>
  threads === undefined ? face : { ...face, credit: `@${threads}`, creditUrl: threadsProfileUrl(threads) };

/**
 * The category the server makes and not the maintainer (#899;
 * design/copy/faces.md): "熱門", by how many cards are drawn with a face by
 * their own choice now (proof-log.ts, `faceUses`). It is the first, and no
 * category of the maintainer's has its code (faces.ts, `makeCategory`).
 */
export const POPULAR = { code: "popular", name: "熱門" } as const;
/** Recent listings, shown after POPULAR (#1051; design/copy/faces.md). */
export const NEW_LISTINGS = { code: "new-listings", name: "新上架" } as const;
export const isServerCategory = (code: string): boolean => code === POPULAR.code || code === NEW_LISTINGS.code;

/**
 * The code of the category of the faces this project provides (the official faces;
 * ADR-0043): the maintainer's as any other, its name too, but no designer's
 * face goes into it.
 */
export const OFFICIAL_CATEGORY = "official";
export const mayBeIn = (category: string, designer: string): boolean => category !== OFFICIAL_CATEGORY || designer === OFFICIAL;

/** The codes of `faces` by a number each has, the largest first; of faces with the same number, the one listed last first, then by code. */
export function byNumber(faces: readonly Face[], numberOf: (code: string) => number): string[] {
  return [...faces]
    .sort((a, b) => numberOf(b.code) - numberOf(a.code) || (a.listedAt === b.listedAt ? 0 : a.listedAt < b.listedAt ? 1 : -1) || (a.code < b.code ? -1 : 1))
    .map((f) => f.code);
}
