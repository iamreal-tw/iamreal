// The list of faces as plain values (#687, 定了的, 6 to 9): what a face is,
// what its fields may be, where its picture and the public list file are in
// the data bucket, and what the lines of that file come to. Nothing here is
// of the Worker's runtime: the object that keeps the list and the action
// that lists a face are faces.ts, and the tests read this file without it.
import type { BlockContrast } from "./face-check.ts";
import { isFaceId } from "iamreal-protocol/like-scope.ts";
import type { PngRefusal } from "./png-read.ts";

/** The size of a face's picture, in pixels: the card at 600 dots an inch (#724). */
export const FACE_WIDTH = 2022;
export const FACE_HEIGHT = 1276;

/**
 * The largest picture taken, in bytes: 12 MiB. The first ten, drawn at 1712
 * by 1080, are 2.7 to 3.3 MB each; at 2022 by 1276 a picture of the same
 * kind is about 1.4 times that, and one with more grain more again. Far
 * under what one request to the Worker may carry (100 MB) and what a call to
 * the object may (32 MiB).
 */
export const FACE_MOST_BYTES = 12 * 1024 * 1024;

/** The width of the copy the pages show and the link preview is drawn from: twice the widest a page shows the card (600). */
export const PAGE_COPY_WIDTH = 1200;
export const PAGE_COPY_HEIGHT = Math.round((PAGE_COPY_WIDTH * FACE_HEIGHT) / FACE_WIDTH);

/**
 * The width of a face's thumbnail in the list of faces (api.ts, `GET
 * /api/v1/faces`): a client shows three or four in a row on a phone, so
 * about 120 points wide, at three pixels to a point.
 */
export const THUMBNAIL_WIDTH = 360;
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
 * Its pictures are kept by browsers for a year (FACE_CACHE): with another
 * part, or another SMALL_WIDTH, change their path too (`faceSmallPath` and
 * visitor.ts, FACE_SMALL).
 */
export const SMALL_PART: FacePart = { x: 365, y: 126, width: 491, height: 310 };

/** The width of the picture of that part: twice the widest a page shows a small card (220, the row at the end of the home page). */
export const SMALL_WIDTH = 440;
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
export const faceSmallPath = (sha256: string): string => `${FACE_IMAGE_DIR}${sha256}.small.png`;

/** The data bucket's key of a picture as it was uploaded (docs/api/card-proof.md, "Public files"). */
export const faceKey = (sha256: string): string => `faces/${sha256}.png`;
/** The key of the copy of it PAGE_COPY_WIDTH wide, which this object's code makes from it. */
export const facePageCopyKey = (sha256: string): string => `faces/${sha256}.${PAGE_COPY_WIDTH}.png`;
/** A picture is kept for as long as a cache will: what is at its key never changes. */
export const FACE_CACHE = "public, max-age=31536000, immutable";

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
/**
 * A code a face may be listed with: a face ID, whose format is written in
 * spec/scope.md, "Face ID", and nowhere else (the code is in the face's
 * like scope string, ADR-0042), and not one that is kept.
 */
export const isFaceCode = (code: unknown): code is string => typeof code === "string" && isFaceId(code) && !KEPT_CODES.includes(code);

/** The letters and digits of a code the server makes, and how many of them follow its `d-`. */
const GENERATED_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const GENERATED_LENGTH = 8;
/** The largest number of whole runs of GENERATED_ALPHABET in a byte's 256 values, times its length: a byte from there on is not used, so that every character is as likely as another. */
const EVEN_BELOW = Math.floor(256 / GENERATED_ALPHABET.length) * GENERATED_ALPHABET.length;

/** `prefix` and GENERATED_LENGTH letters or digits picked at random. `random` gives that many random bytes. */
function generated(prefix: string, random: (bytes: number) => Uint8Array): string {
  let made = "";
  while (made.length < GENERATED_LENGTH) {
    for (const byte of random(2 * GENERATED_LENGTH)) {
      if (byte < EVEN_BELOW && made.length < GENERATED_LENGTH) made += GENERATED_ALPHABET[byte % GENERATED_ALPHABET.length];
    }
  }
  return `${prefix}${made}`;
}

const fromTheSystem = (bytes: number): Uint8Array => crypto.getRandomValues(new Uint8Array(bytes));

/**
 * Who made a face (#919), as the list and its public file say it:
 * OFFICIAL_AUTHOR for the faces that are this project's own, or the public
 * number of a designer's account, which the designers' back end makes when
 * the account is made (`generatedAuthor`): `a-` and 8 lowercase letters or
 * digits, picked at random. Not made from the account's email, and not a
 * count: nothing of the account can be worked out from it, nor how many
 * accounts there are. Every face of one account has the same one, whatever
 * its credit says.
 */
export const OFFICIAL_AUTHOR = "official";
const AUTHOR = /^a-[a-z0-9]{8}$/;
export const isAuthor = (v: unknown): v is string => v === OFFICIAL_AUTHOR || (typeof v === "string" && AUTHOR.test(v));
export const generatedAuthor = (random: (bytes: number) => Uint8Array = fromTheSystem): string => generated("a-", random);

/**
 * A series' code (#919): `s-` and 8 lowercase letters or digits, which the
 * server makes when the series is made. A series is one author's faces in
 * one manner; a face is in one series or in none, and that never changes.
 * A series has a name, which may be written again.
 */
const SERIES = /^s-[a-z0-9]{8}$/;
export const isSeriesCode = (v: unknown): v is string => typeof v === "string" && SERIES.test(v);
export const generatedSeriesCode = (random: (bytes: number) => Uint8Array = fromTheSystem): string => generated("s-", random);
export const SERIES_NAME_MOST = 40;

/** A series: whose it is, and its name now. */
export interface Series {
  readonly code: string;
  readonly author: string;
  readonly name: string;
}

/**
 * A code for a face that is listed with none (#786): `d-` and 8 lowercase
 * letters or digits, picked at random; a face ID, 10 characters. `random`
 * gives that many random bytes.
 */
export function generatedCode(random: (bytes: number) => Uint8Array = fromTheSystem): string {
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
export const NAME_MOST = 40;
export const CREDIT_MOST = 60;
export const CREDIT_URL_MOST = 200;
export const CATEGORY_NAME_MOST = 20;

/** A line of words: `most` characters at the most, at least one that is not white space, none a control character, no white space at either end. */
export const isWords = (v: unknown, most: number): v is string => typeof v === "string" && v.trim() === v && v !== "" && [...v].length <= most && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(v);

/** Which licence a face's picture is under: the repository's, or the terms for its author (design/face-terms.md, #748). */
export const LICENCES = ["repository", "face-terms"] as const;
export type Licence = (typeof LICENCES)[number];

/** The colour of the words on a face: `dark` is ink, `light` is white (pages/proof-card.ts). */
export type Ink = "dark" | "light";

/** The fields of a face as they come from outside, before `wrongField` has looked at them. */
export type TypedFields = { readonly [K in keyof FaceFields]?: unknown };

/** What a maintainer says of a face when listing it. None of it changes afterwards. */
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
  /** The setting of the shade between it and the words; it is laid under white words only (pages/proof-card.ts, SHADE, `shaded`). */
  readonly shade: boolean;
  readonly licence: Licence;
  /** Whether it is a political one: such a face is chosen only with a permit issued in the last 30 minutes (#900; proof-log.ts, `chooseFace`). */
  readonly political: boolean;
  /** Who made it (`isAuthor`); null only for a face listed before authors were written down. */
  readonly author: string | null;
  /** The series it is in, a series of its author's, or null for none. */
  readonly series: string | null;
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

/** A category: its faces in the order they are shown. */
export interface Category {
  readonly code: string;
  readonly name: string;
  /** Its place among the categories: they are shown by this number, the least first, then by code. */
  readonly position: number;
  readonly faces: readonly string[];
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
}

/**
 * Why a face is not listed. Of the fields: `code` (not a face ID, or one
 * that is kept), `code_taken` (a face of the list has it, listed or
 * unlisted), `name`, `credit`, `credit_url`, `ink`, `shade`,
 * `licence`, `political`, `author`, `series` (not a series, or one of
 * another author), `categories` (none, or one that is not there). Of
 * the picture: `too_large`, PngRefusal's five, and `contrast`. `not_written`:
 * the bucket did not take the picture or the line, and nothing was listed.
 */
export type ListRefusal = "code" | "code_taken" | "name" | "credit" | "credit_url" | "ink" | "shade" | "licence" | "political" | "author" | "series" | "categories" | "too_large" | PngRefusal | "contrast" | "not_written";

/** What listing a face came to. With `contrast`, what was measured (face-check.ts). */
export type Listing = { readonly listed: true; readonly face: Face } | { readonly listed: false; readonly why: ListRefusal; readonly contrasts?: readonly BlockContrast[] };

/** What making a series, or naming one again, came to: the series as it is now, or why not (`unknown`: no series of that code). */
export type SeriesMade = { readonly made: true; readonly series: Series } | { readonly made: false; readonly why: "author" | "name" | "unknown" | "not_written" };

/** What unlisting or listing again came to: done, `unknown` code, `unchanged` (it was that way already), `not_written` (the line was not, and nothing changed). */
export type Relisting = "done" | "unknown" | "unchanged" | "not_written";

/** What changing a setting came to: done, or what is wrong with it. */
export type Setting = "done" | "code" | "name" | "unknown_face" | "unknown_category" | "face_without_category";

/** The field of `fields` that is not in its form, or null. Every one must be there: a face with no licence, no word on whether it is political or no author is not listed. */
export function wrongField(fields: TypedFields): ListRefusal | null {
  if (!isFaceCode(fields.code)) return "code";
  if (!isWords(fields.name, NAME_MOST)) return "name";
  if (!isWords(fields.credit, CREDIT_MOST)) return "credit";
  if (fields.creditUrl !== "" && !isCreditUrl(fields.creditUrl)) return "credit_url";
  if (fields.ink !== "dark" && fields.ink !== "light") return "ink";
  if (typeof fields.shade !== "boolean") return "shade";
  if (!LICENCES.includes(fields.licence as Licence)) return "licence";
  if (typeof fields.political !== "boolean") return "political";
  if (!isAuthor(fields.author)) return "author";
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
 * A line of the public file: a listing with the face's public fields, an
 * unlisting, or a series' name. A listing written before authors were
 * (#919) has neither `author` nor `series`.
 */
export type FaceLine =
  | { time: string; action: "list"; code: string; name: string; credit: string; credit_url: string; ink: Ink; shade: boolean; sha256: string; licence: Licence; political: boolean; author?: string; series?: string | null }
  | { time: string; action: "unlist"; code: string }
  | { time: string; action: "series"; code: string; author: string; name: string };

/** The line that lists `f`. A face with no author is listed again as it was first: with neither key. */
export const listLine = (time: string, f: Face): FaceLine => ({
  time,
  action: "list",
  code: f.code,
  name: f.name,
  credit: f.credit,
  credit_url: f.creditUrl,
  ink: f.ink,
  shade: f.shade,
  sha256: f.sha256,
  licence: f.licence,
  political: f.political,
  ...(f.author === null ? {} : { author: f.author, series: f.series }),
});

/** Whether two faces are one: every field but when they were listed and unlisted. */
export function sameFace(a: Face, b: Face): boolean {
  const fields = (f: Face): unknown[] => [f.code, f.name, f.credit, f.creditUrl, f.ink, f.shade, f.licence, f.political, f.author, f.series, f.sha256];
  return JSON.stringify(fields(a)) === JSON.stringify(fields(b));
}

type AnyLine = FaceLine | { action?: unknown };

const linesOf = (text: string): [number, AnyLine][] =>
  text
    .split("\n")
    .map((raw, i): [number, string] => [i + 1, raw])
    .filter(([, raw]) => raw !== "")
    .map(([n, raw]) => [n, JSON.parse(raw) as AnyLine]);

/**
 * The list the public file comes to (docs/api/card-proof.md, "Public
 * files"), its lines read from the first: `list` lists the face of that
 * code with the fields the line gives, at the line's time; `unlist` unlists
 * it, at the line's time (the later, of two in a row). A `list` of a code that was listed before gives
 * the same fields again: a face is never changed, so one whose fields
 * differ is an error, as is an `unlist` of a code never listed. A `list`
 * with no `author` is of a face listed before authors were written down:
 * it has none, and no series. A line of another action is not about the
 * faces and is passed over. By code.
 */
export function facesOfLines(text: string): Face[] {
  const faces = new Map<string, Face>();
  for (const [n, line] of linesOf(text)) {
    if (line.action === "unlist") {
      const l = line as Extract<FaceLine, { action: "unlist" }>;
      const before = faces.get(l.code);
      if (before === undefined) throw new Error(`faces: line ${n} unlists a face never listed`);
      // Of two unlistings in a row, the later is when it was (append-line.ts: the earlier is a line whose change did not happen).
      faces.set(l.code, { ...before, unlistedAt: l.time });
    } else if (line.action === "list") {
      const l = line as Extract<FaceLine, { action: "list" }>;
      const before = faces.get(l.code);
      const face: Face = { code: l.code, name: l.name, credit: l.credit, creditUrl: l.credit_url, ink: l.ink, shade: l.shade, licence: l.licence, political: l.political, author: l.author ?? null, series: l.series ?? null, sha256: l.sha256, listedAt: l.time, unlistedAt: null };
      if (before !== undefined && !sameFace(before, face)) throw new Error(`faces: line ${n} lists a face with other fields than before`);
      faces.set(l.code, face);
    }
  }
  return [...faces.values()].sort((a, b) => (a.code < b.code ? -1 : 1));
}

/**
 * The series the public file comes to: a `series` line makes the series of
 * that code, its author's, with that name, or gives a series that is there
 * its name again. A series never goes to another author: a line that says
 * so is an error. By code.
 */
export function seriesOfLines(text: string): Series[] {
  const series = new Map<string, Series>();
  for (const [n, line] of linesOf(text)) {
    if (line.action !== "series") continue;
    const l = line as Extract<FaceLine, { action: "series" }>;
    const before = series.get(l.code);
    if (before !== undefined && before.author !== l.author) throw new Error(`faces: line ${n} gives a series to another author`);
    series.set(l.code, { code: l.code, author: l.author, name: l.name });
  }
  return [...series.values()].sort((a, b) => (a.code < b.code ? -1 : 1));
}

/**
 * The category the server makes and not the maintainer (#899;
 * design/copy/faces.md): "熱門", by how many cards are drawn with a face by
 * their own choice now (proof-log.ts, `faceUses`). It is the first, and no
 * category of the maintainer's has its code (faces.ts, `setCategory`).
 */
export const POPULAR = { code: "popular", name: "熱門" } as const;
export const isServerCategory = (code: string): boolean => code === POPULAR.code;

/** The codes of `faces` by a number each has, the largest first; of faces with the same number, the one listed last first, then by code. */
export function byNumber(faces: readonly Face[], numberOf: (code: string) => number): string[] {
  return [...faces]
    .sort((a, b) => numberOf(b.code) - numberOf(a.code) || (a.listedAt === b.listedAt ? 0 : a.listedAt < b.listedAt ? 1 : -1) || (a.code < b.code ? -1 : 1))
    .map((f) => f.code);
}
