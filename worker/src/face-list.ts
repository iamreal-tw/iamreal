// The list of faces as plain values (#687, 定了的, 6 to 9): what a face is,
// what its fields may be, where its picture and the public list file are in
// the data bucket, and what the lines of that file come to. Nothing here is
// of the Worker's runtime: the object that keeps the list and the action
// that lists a face are faces.ts, and the tests read this file without it.
import contract from "../../design/face-contract.json" with { type: "json" };
import type { BlockContrast } from "./face-check.ts";
import { type Shade, isShade, readShade } from "./face-shade.ts";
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

/** The path on this site of the thumbnail of the face whose picture has this SHA-256 (visitor.ts); drawn when it is asked for, never stored. */
export const faceThumbnailPath = (sha256: string): string => `${FACE_IMAGE_DIR}${sha256}.${THUMBNAIL_WIDTH}.png`;

/** The path on this site of the part of a face a small card shows (SMALL_PART), by the SHA-256 of its picture; drawn when it is asked for, never stored. */
export const faceSmallPath = (sha256: string, crop?: string): string =>
  `${FACE_IMAGE_DIR}${sha256}.small${crop ? "." + crop : ""}.png`;

/** The data bucket's key of a picture as it was uploaded (docs/api/card-proof.md, "Public files"). */
export const faceKey = (sha256: string): string => `faces/${sha256}.png`;
/** The key of the copy of it PAGE_COPY_WIDTH wide, which this object's code makes from it. */
export const facePageCopyKey = (sha256: string): string => `faces/${sha256}.${PAGE_COPY_WIDTH}.png`;
/** A face can be withdrawn from its hash URL. Leave time within the 14-day takedown window. */
export const FACE_CACHE = "public, max-age=86400, must-revalidate";

/** A key in the private bucket, outside the prefixes that expire. */
export const archivedFaceKey = (publicKey: string): string => `unlisted-${publicKey}`;

export const UNLIST_REASONS = ["designer_request", "curation", "technical", "account_control", "copyright", "legal", "other_content"] as const;
export type UnlistReason = typeof UNLIST_REASONS[number];

export const isUnlistReason = (reason: unknown): reason is UnlistReason => UNLIST_REASONS.some((known) => reason === known);

/** The public file the lines go in. */
export const FACES_KEY = "faces/index.jsonl";
/** Its `Cache-Control` and `Content-Type`, as the other files of lines the Worker adds to (card-proofs-switch.ts). */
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
 * A series' code (#919): `s-` and 8 lowercase letters or digits, which the
 * server makes when the series is made. A series is one designer's faces in
 * one manner; a face is in at most one series at a time.
 * A series has a name, which may be written again.
 */
const SERIES = /^s-[a-z0-9]{8}$/;
export const isSeriesCode = (v: unknown): v is string => typeof v === "string" && SERIES.test(v);
export const generatedSeriesCode = (random: Random = fromTheSystem): string => generated("s-", random);
export const SERIES_NAME_MOST = contract.nameLimits.seriesCodePoints;

/** A series: whose it is, and its name now. */
export interface Series {
  readonly code: string;
  readonly designer: string;
  readonly name: string;
}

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
 * repository's; the terms for its designer (#748); or, for a face this
 * project provides, for this service's use only (#943). A value is public
 * in the list file and is never renamed.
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
  readonly licence: Licence;
  /** Who made it (`isDesigner`). */
  readonly designer: string;
  /** The series it is in, a series of its designer's, or null for none. */
  readonly series: string | null;
}

/** A face of the list. */
export interface Face extends Omit<FaceFields, "designer"> {
  /** Who made it; null only for a face listed before designers were written down (#919). */
  readonly designer: string | null;
  /** The SHA-256 of its picture as it was uploaded, in lowercase hex. */
  readonly sha256: string;
  /** When it was last listed (UTC, to the second). */
  readonly listedAt: string;
  /** When it was unlisted, or null while it is listed. */
  readonly unlistedAt: string | null;
}

/** Which cards can choose a face now (`Faces.choosable`): any, only the one that has it, or none. */
export type FaceAvailability = "offered" | "kept" | "none";

/** Whether the face is offered in the public picker. */
export function isSelectableFace(face: Face, stopped: ReadonlySet<string>): boolean {
  return face.unlistedAt === null && !stopped.has(face.code);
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
  readonly series: readonly Series[];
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
  /** Every series, by code. */
  readonly series: readonly Series[];
  /** The codes of the faces whose offering is stopped (ADR-0043, 停止提供): still drawn on the cards that chose them, and chosen by no other. */
  readonly stopped: readonly string[];
  /** The codes of every designer's faces, each designer's in the order they set (#1698, ADR-0043): what their page lists and their faces' pages recommend. Not the project's. */
  readonly designerOrder: readonly string[];
}

/**
 * Why a face is not listed. Of the fields: `code` (not a face ID, or one
 * that is kept), `code_taken` (a face of the list has it, listed or
 * unlisted), `name`, `credit`, `credit_url`, `ink`, `shade`,
 * `licence`, `designer`, `series` (not a series, or one of
 * another designer), `categories` (none, or one that is not there),
 * `official_only` (a designer's face, in the category of the faces this
 * project provides), `picture_taken` (another face, in any state, or
 * another work's first publication already has this PNG, #1688). Of
 * the picture: `too_large`, PngRefusal's five, and `contrast`. `not_written`:
 * the bucket did not take the picture or the line, and nothing was listed.
 */
export type ListRefusal = Exclude<keyof typeof contract.listingRefusals, "unlisted"> | Extract<keyof typeof contract.uploadRefusals, "too_large"> | PngRefusal;

/** What listing a face came to. With `contrast`, what was measured (face-check.ts). */
export type Listing = { readonly listed: true; readonly face: Face } | { readonly listed: false; readonly why: ListRefusal; readonly contrasts?: readonly BlockContrast[] };

/** What making a series, or naming one again, came to: the series as it is now, or why not (`unknown`: no series of that code). */
export type SeriesMade = { readonly made: true; readonly series: Series } | { readonly made: false; readonly why: "designer" | "name" | "unknown" | "not_written" };

export interface ContrastRefusal {
  readonly why: "contrast";
  /** Absent if the measurement itself failed. */
  readonly contrasts?: readonly BlockContrast[];
}

/**
 * What unlisting or listing again came to: done, `unknown` code, `unchanged`
 * (it was that way already), `not_written` (the line was not, and nothing
 * changed), or `picture_not_moved` (a storage operation needs retrying). Of
 * unlisting only: `bad_reason`. Of listing again only: `ContrastRefusal`, `no_category` (it would be in none),
 * `unknown_category` and `official_only` of a category it was to go into.
 */
export type Relisting = "done" | "unknown" | "unchanged" | "not_written" | "bad_reason" | ContrastRefusal | "picture_not_moved" | "no_category" | "unknown_category" | "official_only";

/** What changing a setting came to: done, or what is wrong with it. */
export type Setting = "done" | "code" | "code_taken" | "name" | "unknown_face" | "unlisted_face" | "unknown_category" | "face_without_category" | "official_only";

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
  if (fields.series !== null && !isSeriesCode(fields.series)) return "series";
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

/**
 * The lines the server writes. A listing written before designers were
 * (#919) has neither `designer` nor `series`.
 */
export type FaceLine =
  | UpdateLine
  | { time: string; action: "list"; code: string; name: string; credit?: string; credit_url?: string; ink: Ink; shade: Shade; crop?: string; sha256: string; licence: Licence; designer?: string; series?: string | null }
  | { time: string; action: "designer"; designer: string; threads: string }
  | { time: string; action: "unlist"; code: string }
  | { time: string; action: "series"; code: string; designer: string; name: string };

/** The line that lists `f`. A face with no designer is listed again as it was first: with neither key. */
export const listLine = (time: string, f: Face): FaceLine => ({
  time,
  action: "list",
  code: f.code,
  name: f.name,
  ...(f.credit === "" ? {} : { credit: f.credit, credit_url: f.creditUrl }),
  ink: f.ink,
  shade: f.shade,
  ...(f.crop && { crop: f.crop }),
  sha256: f.sha256,
  licence: f.licence,
  ...(f.designer === null ? {} : { designer: f.designer, series: f.series }),
});

/** Whether two faces are one: every field but when they were listed and unlisted. */
export function sameFace(a: Face, b: Face): boolean {
  const fields = (f: Face): unknown[] => [f.code, f.name, f.credit, f.creditUrl, f.ink, f.shade, f.crop, f.licence, f.designer, f.series, f.sha256];
  return JSON.stringify(fields(a)) === JSON.stringify(fields(b));
}

type ListingLine = Extract<FaceLine, { action: "list" }>;
type ReadListingLine = Omit<ListingLine, "shade"> & { shade: Shade | boolean };
type UpdateLine = { time: string; action: "update"; code: string; name: string; series: string | null };
type SeriesLine = Extract<FaceLine, { action: "series" }>;
type DesignerLine = Extract<FaceLine, { action: "designer" }>;
type AnyLine = Exclude<FaceLine, ListingLine> | ReadListingLine | { action?: unknown };

const linesOf = (text: string): [number, AnyLine][] =>
  text
    .split("\n")
    .map((raw, i): [number, string] => [i + 1, raw])
    .filter(([, raw]) => raw !== "")
    .map(([n, raw]) => [n, JSON.parse(raw) as AnyLine]);

function recordDesigner(designers: Map<string, string>, line: DesignerLine, n: number): void {
  const { designer, threads } = line;
  if (!isDesigner(designer) || designer === OFFICIAL || !isThreadsUsername(threads)) throw new Error(`faces: line ${n} has an invalid designer record`);
  designers.set(designer, threads);
}

function recordSeries(series: Map<string, Series>, line: SeriesLine, n: number): void {
  const { code, designer, name } = line;
  if (!isSeriesCode(code) || !isDesigner(designer) || !isWords(name, SERIES_NAME_MOST)) throw new Error(`faces: line ${n} has an invalid series`);
  const before = series.get(code);
  if (before !== undefined && before.designer !== designer) throw new Error(`faces: line ${n} gives a series to another designer`);
  series.set(code, { code, designer, name });
}

function checkMembership(series: Map<string, Series>, code: string | null, designer: string | null, n: number): void {
  if (code !== null && series.get(code)?.designer !== designer) throw new Error(`faces: line ${n} names an unknown series or another designer's series`);
}

/**
 * Replay in file order, even within a second (docs/api/card-proof/public-files.md).
 * Compare relistings with the first normalized listing, before updates or
 * designer attribution. Only the listing times change on relisting.
 */
export function facesOfLines(text: string, attribution = true): Face[] {
  const originals = new Map<string, Face>();
  const faces = new Map<string, Face>();
  const series = new Map<string, Series>();
  const designers = new Map<string, string>();
  for (const [n, line] of linesOf(text)) {
    if (line.action === "designer") {
      if (attribution) recordDesigner(designers, line as DesignerLine, n);
    } else if (line.action === "series") {
      recordSeries(series, line as SeriesLine, n);
    } else if (line.action === "update") {
      const update = line as UpdateLine;
      const before = faces.get(update.code);
      if (before === undefined) throw new Error(`faces: line ${n} updates a face never listed`);
      const extra = Object.keys(update).some((key) => !["time", "action", "code", "name", "series"].includes(key));
      if (extra || typeof update.time !== "string" || !isWords(update.name, NAME_MOST)) {
        throw new Error(`faces: line ${n} has an invalid update`);
      }
      checkMembership(series, update.series, before.designer, n);
      faces.set(update.code, { ...before, name: update.name, series: update.series });
    } else if (line.action === "unlist") {
      const l = line as Extract<FaceLine, { action: "unlist" }>;
      const before = faces.get(l.code);
      if (before === undefined) throw new Error(`faces: line ${n} unlists a face never listed`);
      // Of two unlistings in a row, the later is when it was (append-line.ts: the earlier is a line whose change did not happen).
      faces.set(l.code, { ...before, unlistedAt: l.time });
    } else if (line.action === "list") {
      const l = line as ReadListingLine;
      const original = originals.get(l.code);
      if (!isWords(l.name, NAME_MOST)) throw new Error(`faces: line ${n} has an invalid name`);
      const shade = readShade(l.shade);
      if (shade === undefined) throw new Error(`faces: line ${n} has an invalid shade`);
      if (l.crop !== undefined && !validCrop(l.crop)) throw new Error(`faces: line ${n} has an invalid crop`);
      const face: Face = { ...(l.crop && { crop: l.crop }), code: l.code, name: l.name, credit: l.credit ?? "", creditUrl: l.credit_url ?? "", ink: l.ink, shade, licence: l.licence, designer: l.designer ?? null, series: l.series ?? null, sha256: l.sha256, listedAt: l.time, unlistedAt: null };
      if (original === undefined) {
        checkMembership(series, face.series, face.designer, n);
        originals.set(l.code, face);
        faces.set(l.code, face);
      } else {
        if (!sameFace(original, face)) throw new Error(`faces: line ${n} lists a face with other fields than before`);
        faces.set(l.code, { ...faces.get(l.code)!, listedAt: l.time, unlistedAt: null });
      }
    }
  }
  return [...faces.values()].map((face) => withDesignerCredit(face, designers.get(face.designer ?? ""))).sort((a, b) => (a.code < b.code ? -1 : 1));
}

/** The latest public Threads username for each designer number. */
export function designersOfLines(text: string): Map<string, string> {
  const designers = new Map<string, string>();
  for (const [n, line] of linesOf(text)) {
    if (line.action === "designer") recordDesigner(designers, line as DesignerLine, n);
  }
  return designers;
}

export const withDesignerCredit = (face: Face, threads: string | undefined): Face =>
  threads === undefined ? face : { ...face, credit: `@${threads}`, creditUrl: threadsProfileUrl(threads) };

/**
 * The series the public file comes to: a `series` line makes the series of
 * that code, its designer's, with that name, or gives a series that is there
 * its name again. A series never goes to another designer: a line that says
 * so is an error. By code.
 */
export function seriesOfLines(text: string): Series[] {
  const series = new Map<string, Series>();
  for (const [n, line] of linesOf(text)) {
    if (line.action === "series") recordSeries(series, line as SeriesLine, n);
  }
  return [...series.values()].sort((a, b) => (a.code < b.code ? -1 : 1));
}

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
 * face goes into it. A face listed before designers were written down (#919)
 * has none, and is this project's.
 */
export const OFFICIAL_CATEGORY = "official";
export const mayBeIn = (category: string, designer: string | null): boolean => category !== OFFICIAL_CATEGORY || designer === null || designer === OFFICIAL;

/** The codes of `faces` by a number each has, the largest first; of faces with the same number, the one listed last first, then by code. */
export function byNumber(faces: readonly Face[], numberOf: (code: string) => number): string[] {
  return [...faces]
    .sort((a, b) => numberOf(b.code) - numberOf(a.code) || (a.listedAt === b.listedAt ? 0 : a.listedAt < b.listedAt ? 1 : -1) || (a.code < b.code ? -1 : 1))
    .map((f) => f.code);
}
