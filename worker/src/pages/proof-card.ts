// The island proof card (design/DESIGN.md, 島民證明卡; design/copy/proof-page.md,
// section 1): four things, always in the same places, over a face that
// covers the whole card: at the top left the mark and the card's name, at
// the top right its ordinal and the day it was signed, at the bottom left
// the sentence and under it the account. The face is a parameter: the island
// in dots (ISLAND_FACE), which this file draws, or a picture of the list of
// faces (src/faces.ts). The page of a card shows it at the top, the home page
// draws it with faces of the list (example-faces.ts), and each card's link
// preview is the same card (card-image.ts).
//
// The card is laid out by the style sheet (site/pages.css, .proof-card) in
// units of its own width, so it is the same card at any size.
import contract from "../../../design/face-contract.json" with { type: "json" };
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { type Face, type FacePart, FACE_IMAGE_DIR, SMALL_PART, faceSmallPath, faceThumbnailPath } from "../face-list.ts";
import type { Shade } from "../face-shade.ts";
import { GLYPHS } from "./card-glyphs.ts";
import { Html, html, thousands } from "./html.ts";
import { ISLAND_PATH, LOGO } from "./layout.ts";

/**
 * The coordinates a face is drawn in: the card's proportions (85.6 by 54,
 * the size of a citizen digital certificate, `--card-ratio`), ten units a
 * millimetre; and the grid of the default face's dots and their radius.
 */
export const CARD_VIEW = { width: contract.card.widthUnits, height: contract.card.heightUnits, pitch: 16, dot: 5.4 } as const;

/** What every face of the card says of itself (design/DESIGN.md, 島民證明卡, 卡面的規格). */
interface FaceOfAnyKind {
  /** Its name, in the class `face-<name>`: letters, digits and hyphens. A face of the list has its code here (src/faces.ts). */
  readonly name: string;
  /** The colour of every word on it: ink on a light face, white on a dark one. */
  readonly ink: "dark" | "light";
}

/** A face this file draws: the default one, until a face of the list is made the default. */
export interface DrawnFace extends FaceOfAnyKind {
  /**
   * What covers the card, drawn in CARD_VIEW: SVG elements, made with `html`
   * (html.ts), never from a visitor's or the proof log's value.
   */
  readonly art: Html;
}

/** A face that is a picture: one of the list of faces (src/faces.ts). */
export interface PictureFace extends FaceOfAnyKind {
  /** Its name, current attribution and designer number (src/faces.ts), shown under the card (face-credit.tsx). */
  readonly listed: Pick<Face, "name" | "credit" | "maxOrdinal"> & { readonly designer: string | null };
  /** The SHA-256 of the picture as it was uploaded, in lowercase hex: the page shows the copy of it this site sends (`facePicturePath`). */
  readonly sha256: string;
  readonly crop?: string;
  /** The face's own shade level, regardless of the colour of the words. */
  readonly shade: Shade;
}

/** A face of the list as a card is drawn with it. */
export const pictureFaceOf = (f: Pick<Face, "code" | "name" | "credit" | "designer" | "ink" | "shade" | "crop" | "maxOrdinal"> & { readonly sha256: string }): PictureFace => ({ name: f.code, ...(f.crop && { crop: f.crop }), ink: f.ink, sha256: f.sha256, shade: f.shade, listed: { ...(f.maxOrdinal !== undefined && { maxOrdinal: f.maxOrdinal }), name: f.name, credit: f.credit, designer: f.designer } });

/** A face of the card. */
export type CardFace = DrawnFace | PictureFace;

/** Whether a face is a picture. */
export const isPicture = (face: CardFace): face is PictureFace => "sha256" in face;

/** The path, on this site, of the copy of a face's picture the page of a card shows (src/visitor.ts): the picture's SHA-256 is its name, so what is at a path never changes. */
export const facePicturePath = (sha256: string): string => `${FACE_IMAGE_DIR}${sha256}.png`;

/** The shade laid under the words. Ink words always have none (#881). */
export const shadeUnderWords = (face: Pick<PictureFace, "ink" | "shade">): Shade => face.ink === "light" ? face.shade : "none";

/** The island's outline, in its own coordinates: the corners of ISLAND_PATH (moves and lines only). */
export function islandOutline(): { x: number; y: number }[] {
  return [...ISLAND_PATH.matchAll(/[ML]\s*([\d.]+)\s+([\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
}

/** Whether a point is inside a polygon: the number of its edges a ray to the right crosses is odd. */
function inside(p: { x: number; y: number }, polygon: readonly { x: number; y: number }[]): boolean {
  let odd = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}

/**
 * The default face's dots, in CARD_VIEW: the grid points inside the island
 * of the mark, drawn in the right of the card between the words: under the
 * ordinal and the day at the top right, above the line a long account is
 * written on along the bottom (pages.css, .card-meta, .card-account).
 */
export function islandDots(): { x: number; y: number }[] {
  const outline = islandOutline();
  const width = Math.max(...outline.map((p) => p.x));
  const height = Math.max(...outline.map((p) => p.y));
  // From 126 units down (the top right words end at 120) to 436 (a long account begins at 441).
  const top = 126;
  const scale = (436 - top) / height;
  const left = CARD_VIEW.width - 64 - width * scale;
  const { pitch } = CARD_VIEW;
  const dots: { x: number; y: number }[] = [];
  for (let y = pitch / 2; y < CARD_VIEW.height; y += pitch) {
    for (let x = pitch / 2; x < CARD_VIEW.width; x += pitch) {
      if (inside({ x: (x - left) / scale, y: (y - top) / scale }, outline)) dots.push({ x, y });
    }
  }
  return dots;
}

/** The default face (design/DESIGN.md, 島民證明卡): a light teal field, the island in teal dots on the right, dark words. */
export const ISLAND_FACE: DrawnFace = {
  name: "island",
  ink: "dark",
  art: html`<rect class="face-field" width="${CARD_VIEW.width}" height="${CARD_VIEW.height}"></rect>${islandDots().map((d) => html`<circle class="dot" cx="${d.x}" cy="${d.y}" r="${CARD_VIEW.dot}"></circle>`)}`,
};

/** The card's name, at its top left, after the mark (proof-page.md, section 1). */
export const CARD_NAME = "島民證明";

/** The card's sentence, in its two lines: broken after the comma (docs/design/principles.md, principle 4). */
export const CARD_SAY = ["有人用一張自然人憑證，", "表示這個 Threads 帳號是台灣人"] as const;

/** What follows the day at the top right: the day is the one the card was last signed on. */
export const CARD_SIGNED = "簽署";

/** The card's ordinal as it writes it, at its top right. */
export const ordinalWords = (ordinal: number): string => `第 ${thousands(ordinal)} 張`;

/** The day the card was last signed on, as it writes it under its ordinal. */
export const signedWords = (checkedOn: Day): string => `${formatDay(checkedOn)} ${CARD_SIGNED}`;

/** What a card says: the account its holder gave the place on Threads to, the day it was last checked, its ordinal. */
export interface CardWords {
  /** A Threads username, without the @. */
  readonly account: string;
  /** The day of the last card proof: the day the card writes, once. */
  readonly checkedOn: Day;
  /** The card's ordinal (spec/record-rules.md, "The ordinal"). */
  readonly ordinal: number;
}

/**
 * The account's sizes, in hundredths of the card's width (pages.css,
 * .card-account.account-size-1 to account-size-6): the four an account is written in by its
 * length, and two smaller ones that only an account of the widest letters
 * (thirty of m) comes to.
 */
export const ACCOUNT_SIZES = { "account-size-1": 10.6, "account-size-2": 8, "account-size-3": 6.1, "account-size-4": 4.5, "account-size-5": 3.6, "account-size-6": 2.8 } as const;
export type AccountSize = keyof typeof ACCOUNT_SIZES;

/** The width of the account's line, in hundredths of the card's width: the card less its margin on both sides (pages.css, .card-claim). */
export const ACCOUNT_LINE = 88.8;

/** The space the account's letters are set apart by, in ems (pages.css, .card-account). */
export const ACCOUNT_TRACKING = 0.005;

/**
 * The width of the account with its @, in ems of the headings' typeface the
 * card writes it in (card-glyphs.ts has its advances, the printable ASCII: a
 * Threads username has no other character; one that is not there counts a
 * whole em).
 */
export function accountWidth(account: string): number {
  let width = 0;
  for (const ch of `@${account}`) width += accountCharacterWidth(ch);
  return width;
}

/** One character's contribution to the account's width, including tracking. */
export function accountCharacterWidth(ch: string): number {
  const { glyphs, unitsPerEm } = GLYPHS.display;
  return (glyphs[ch]?.advance ?? unitsPerEm) / unitsPerEm + ACCOUNT_TRACKING;
}

const ACCOUNT_SIZE_NAMES = Object.keys(ACCOUNT_SIZES) as AccountSize[];

/** The sizes to try, largest first, for a given length without the @. */
export function accountSizesForLength(length: number): readonly AccountSize[] {
  const n = length + 1;
  const first = n <= 10 ? 0 : n <= 16 ? 1 : n <= 24 ? 2 : 3;
  return ACCOUNT_SIZE_NAMES.slice(first);
}

/**
 * How large the account is written: the largest of the card's words, on one
 * line, smaller the longer it is. Four sizes by its length with the @: up
 * to 10 characters, up to 16, up to 24, longer (Threads allows 30). If the
 * account is too wide for the line at its size (many of m or w), the next
 * size that it fits in: thirty of the widest letter fit in the smallest.
 */
export function accountSize(account: string): AccountSize {
  const sizes = accountSizesForLength([...account].length);
  const width = accountWidth(account);
  return sizes.find((size) => width * ACCOUNT_SIZES[size] <= ACCOUNT_LINE) ?? sizes.at(-1)!;
}

/** The whole sentence of a card with its account (GLOSSARY.md, 有自然人憑證持卡人宣告): the tab's title, the link preview's title, the heading a screen reader reads. */
export function claimSentence(account: string): string {
  return `有人用一張自然人憑證，表示 Threads 的 @${account} 是台灣人`;
}

/** A face's picture. It says nothing a screen reader is to read (`alt=""`). With `lazy` a browser asks for it when it is about to be seen; with `priority`, before the page's other pictures. */
const facePicture = (path: string, lazy: boolean, priority = false): Html =>
  html`<img class="face"${new Html(lazy ? ' loading="lazy"' : priority ? ' fetchpriority="high"' : "")} src="${path}" alt="">`;

/** A face that is a drawing, or the part of it from (x, y). */
const faceDrawing = (face: DrawnFace, { x, y, width, height }: FacePart): Html =>
  html`<svg class="face" viewBox="${x} ${y} ${width} ${height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${face.art}</svg>`;

/** The face, as the lowest layer of a card with words: a drawing, or a picture and over it its shade. */
const faceLayer = (face: CardFace, lazy: boolean, picturePath: string | undefined): Html => {
  if (!isPicture(face)) return faceDrawing(face, { x: 0, y: 0, ...CARD_VIEW });
  const shade = shadeUnderWords(face);
  const picture = facePicture(picturePath ?? facePicturePath(face.sha256), lazy);
  if (shade === "none") return picture;
  const css = shade === "standard" ? "shade" : `shade shade-${shade}`;
  return html`${picture}
<div class="${css}"></div>`;
};

type FrameFace = DrawnFace | Pick<PictureFace, "ink">;

/** The classes of a card of this face: a picture is `face-picture`, whichever it is, so that no code of the list is a class. */
const faceClasses = (face: FrameFace): string => `face-${"art" in face ? face.name : "picture"} ink-${face.ink}`;

/**
 * The card. With `heading`, the whole sentence (`claimSentence`) is a
 * heading of that level, shown to no one but a screen reader, which then does
 * not read the card's own sentence and account again: the card splits the
 * sentence from the account (docs/design/principles.md, principle 4). With
 * `lazy`, for a card far down a page, the face's picture is asked for when
 * the card is about to be seen.
 */
export function proofCard(words: CardWords, { face = ISLAND_FACE, heading, lazy = false, picturePath }: { face?: CardFace; heading?: "h1" | "h2"; lazy?: boolean; picturePath?: string } = {}): Html {
  const { account, checkedOn, ordinal } = words;
  const hidden = heading === undefined ? new Html("") : new Html(' aria-hidden="true"');
  const title = heading === "h1" ? html`<h1 class="sr">${claimSentence(account)}</h1>\n` : heading === "h2" ? html`<h2 class="sr">${claimSentence(account)}</h2>\n` : new Html("");
  return html`<div class="proof-card ${faceClasses(face)}">
${faceLayer(face, lazy, picturePath)}
${title}<p class="card-name">${LOGO}${CARD_NAME}</p>
<div class="card-meta">
<p class="card-ordinal">${ordinalWords(ordinal)}</p>
<p class="card-signed"><time>${formatDay(checkedOn)}</time> ${CARD_SIGNED}</p>
</div>
<div class="card-claim">
<p class="card-say"${hidden}>${CARD_SAY[0]}<br>${CARD_SAY[1]}</p>
<p class="card-account ${accountSize(account)}"${hidden}>@${account}</p>
</div>
</div>`;
}

/**
 * The face alone, with no words and no mark: for a small card beside a
 * comment or in a row of cards (the home page, /why), too small for its
 * words to be read. Beside a comment, not the whole face but the part where
 * its subject is (face-list.ts, SMALL_PART): the whole one so small cannot be
 * told from another (#850). With `whole`, for the row at the end of the home
 * page, whose cards are large enough: the whole face, a picture's from the
 * list's thumbnail of it (#851). The shade comes with the words, so there is none (#687,
 * 定了的, 13). Every one is far down its page, so a picture is asked for
 * when it is about to be seen. A drawing only, so a screen reader passes it.
 */
export function cardFace(face: CardFace = ISLAND_FACE, { whole = false }: { whole?: boolean } = {}): Html {
  if (isPicture(face)) return pictureFrame(whole ? faceThumbnailPath(face.sha256) : faceSmallPath(face.sha256, face.crop), face.ink, true);
  return faceFrame(face, faceDrawing(face, whole ? { x: 0, y: 0, ...CARD_VIEW } : SMALL_PART));
}

/** The copy of the picture the pages show (PAGE_COPY_WIDTH wide), in the same card frame as the small previews. With `priority`, a browser asks for it before the page's other pictures. */
export function fullCardFace(face: PictureFace, { priority = false }: { priority?: boolean } = {}): Html {
  return faceFrame(face, facePicture(facePicturePath(face.sha256), false, priority));
}

/**
 * The same large picture for a card far enough down that a browser asks for
 * it when it is about to be seen, and on a phone, where the card is half as
 * wide, the list's thumbnail in its place: a large one is over a megabyte.
 */
export function fullCardFaceOnDesktop(face: PictureFace): Html {
  return faceFrame(face, html`<picture><source media="(width < 760px)" srcset="${faceThumbnailPath(face.sha256)}">${facePicture(facePicturePath(face.sha256), true)}</picture>`);
}

/** A wordless card from a picture on the site or embedded in the shared preview. */
export function pictureFrame(path: string, ink: PictureFace["ink"], lazy = false): Html {
  return faceFrame({ ink }, facePicture(path, lazy));
}

function faceFrame(face: FrameFace, art: Html): Html {
  return html`<div class="proof-card ${faceClasses(face)} face-only" aria-hidden="true">
${art}
</div>`;
}
