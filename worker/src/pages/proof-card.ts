// The island proof card (design/DESIGN.md, 島民證明卡; design/copy/proof-page.md,
// section 1): four things, always in the same places, over a face that
// covers the whole card: at the top left the mark and the card's name, at
// the top right its ordinal and the day it was signed, at the bottom left
// the sentence and under it the account. The face is a parameter: the island
// in dots (ISLAND_FACE), which this file draws, or a picture of the list of
// faces (src/faces.ts); choosing one is #687. The page of a card shows it at the top, the home page
// draws it, and each card's link preview is the same card (card-image.ts).
//
// The card is laid out by the style sheet (site/pages.css, .proof-card) in
// units of its own width, so it is the same card at any size.
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { isCreditUrl } from "../face-list.ts";
import { GLYPHS } from "./card-glyphs.ts";
import { Html, html, thousands } from "./html.ts";
import { ISLAND_PATH, LOGO } from "./layout.ts";

/**
 * The coordinates a face is drawn in: the card's proportions (85.6 by 54,
 * the size of a citizen digital certificate, `--card-ratio`), ten units a
 * millimetre; and the grid of the default face's dots and their radius.
 */
export const CARD_VIEW = { width: 856, height: 540, pitch: 16, dot: 5.4 } as const;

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

/** What the page of a card writes under it of a face of the list (design/copy/proof-page.md, section 1, 署名; src/pages/proof.ts, `faceCredit`). */
export interface FaceCredit {
  /** The face's name. */
  readonly name: string;
  /** Who made it. */
  readonly by: string;
  /** Where the credit leads: an https address, or "" for nowhere. */
  readonly url: string;
}

/** A face that is a picture: one of the list of faces (src/faces.ts). */
export interface PictureFace extends FaceOfAnyKind {
  /** Its name and who made it, as listed: never changed (src/faces.ts). */
  readonly credit: FaceCredit;
  /** The SHA-256 of the picture as it was uploaded, in lowercase hex: the page shows the copy of it this site sends (`facePicturePath`). */
  readonly sha256: string;
  /** Whether the shade is laid between the picture and the words (SHADES). */
  readonly shade: boolean;
}

/** A face of the card. */
export type CardFace = DrawnFace | PictureFace;

/** Whether a face is a picture. */
export const isPicture = (face: CardFace): face is PictureFace => "sha256" in face;

/** The path, on this site, of the copy of a face's picture the page of a card shows (src/visitor.ts): the picture's SHA-256 is its name, so what is at a path never changes. */
export const facePicturePath = (sha256: string): string => `/faces/${sha256}.png`;

/**
 * The line under the card (and the amber line) that names its face and
 * credits who made it (proof-page.md, section 1, 署名): for a face of the
 * list, which has both. The credit is a link when the face has an address,
 * to that address only, in a new tab and with no referrer; an address the
 * list would not have taken (face-list.ts, `isCreditUrl`) is no link. The
 * face the Worker draws has neither: no line, and no room is left for it.
 */
export function faceCredit(face: CardFace): Html {
  if (!isPicture(face)) return new Html("");
  const { name, by, url } = face.credit;
  const who = isCreditUrl(url) ? html`<a href="${url}" target="_blank" rel="noopener noreferrer">${by}</a>` : html`${by}`;
  return html`\n<p class="face-credit">卡面：${name}　繪：${who}</p>`;
}

/**
 * The shade between a face's picture and the words, for a face that has it
 * (#687, 定了的, 13): the colour of the words' opposite, most of it under the
 * sentence and the account at the bottom left and under the two lines at the
 * top, none at the right of the middle. Two CSS gradients, of one colour
 * each (design/tokens.json, --card-shade-light and --card-shade-dark, have the same numbers; the link
 * preview draws them, card-image.ts):
 *
 *   radial-gradient(130% 105% at 0% 100%, <colour, low[0]>, <colour, low[1]> 40%, <colour, 0> 74%)
 *   linear-gradient(180deg, <colour, top>, <colour, 0> 30%)
 *
 * `light` is under white words, `dark` under ink ones.
 */
export const SHADES = {
  light: { colour: "#0C0A1C", low: [0.86, 0.62], top: 0.55 },
  dark: { colour: "#FFFFFF", low: [0.9, 0.66], top: 0.62 },
} as const;

/** Where the low shade's ellipse ends and its two stops are, and where the top one ends: the numbers of the gradients above. */
export const SHADE_SHAPE = { radiusX: 1.3, radiusY: 1.05, stops: [0.4, 0.74], topEnds: 0.3 } as const;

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
 * .card-account.size-1 to size-6): the four an account is written in by its
 * length, and two smaller ones that only an account of the widest letters
 * (thirty of m) comes to.
 */
export const ACCOUNT_SIZES = { "size-1": 10.6, "size-2": 8, "size-3": 6.1, "size-4": 4.5, "size-5": 3.6, "size-6": 2.8 } as const;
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
  const { glyphs, unitsPerEm } = GLYPHS.display;
  let width = 0;
  for (const ch of `@${account}`) width += (glyphs[ch]?.advance ?? unitsPerEm) / unitsPerEm + ACCOUNT_TRACKING;
  return width;
}

/**
 * How large the account is written: the largest of the card's words, on one
 * line, smaller the longer it is. Four sizes by its length with the @: up
 * to 10 characters, up to 16, up to 24, longer (Threads allows 30). If the
 * account is too wide for the line at its size (many of m or w), the next
 * size that it fits in: thirty of the widest letter fit in the smallest.
 */
export function accountSize(account: string): AccountSize {
  const n = [...account].length + 1;
  const sizes = Object.keys(ACCOUNT_SIZES) as AccountSize[];
  let at = n <= 10 ? 0 : n <= 16 ? 1 : n <= 24 ? 2 : 3;
  const width = accountWidth(account);
  while (at < sizes.length - 1 && width * ACCOUNT_SIZES[sizes[at]!] > ACCOUNT_LINE) at++;
  return sizes[at]!;
}

/** The whole sentence of a card with its account (GLOSSARY.md, 有自然人憑證持卡人宣告): the tab's title, the link preview's title, the heading a screen reader reads. */
export function claimSentence(account: string): string {
  return `有人用一張自然人憑證，表示 Threads 的 @${account} 是台灣人`;
}

/** The face, as the card's lowest layer: a drawing, or a picture and over it its shade. The shade comes with the words: a card with none (`cardFace`) has none (#687, 定了的, 13). A picture says nothing a screen reader is to read (`alt=""`). */
const faceLayer = (face: CardFace, words = true): Html =>
  isPicture(face)
    ? html`<img class="face" src="${facePicturePath(face.sha256)}" alt="">${face.shade && words ? html`\n<div class="shade"></div>` : new Html("")}`
    : html`<svg class="face" viewBox="0 0 ${CARD_VIEW.width} ${CARD_VIEW.height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${face.art}</svg>`;

/** The classes of a card of this face: a picture is `face-picture`, whichever it is, so that no code of the list is a class. */
const faceClasses = (face: CardFace): string => `face-${isPicture(face) ? "picture" : face.name} ink-${face.ink}`;

/**
 * The card. With `heading`, the whole sentence (`claimSentence`) is a
 * heading of that level, shown to no one but a screen reader, which then does
 * not read the card's own sentence and account again: the card splits the
 * sentence from the account (docs/design/principles.md, principle 4).
 */
export function proofCard(words: CardWords, { face = ISLAND_FACE, heading }: { face?: CardFace; heading?: "h1" | "h2" } = {}): Html {
  const { account, checkedOn, ordinal } = words;
  const hidden = heading === undefined ? new Html("") : new Html(' aria-hidden="true"');
  const title = heading === "h1" ? html`<h1 class="sr">${claimSentence(account)}</h1>\n` : heading === "h2" ? html`<h2 class="sr">${claimSentence(account)}</h2>\n` : new Html("");
  return html`<div class="proof-card ${faceClasses(face)}">
${faceLayer(face)}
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
 * comment or in a row of cards, too small for its words to be read (the home
 * page and /why are to draw these: #717, #721). A drawing only, so a screen
 * reader passes it.
 */
export function cardFace(face: CardFace = ISLAND_FACE): Html {
  return html`<div class="proof-card ${faceClasses(face)} face-only" aria-hidden="true">
${faceLayer(face, false)}
</div>`;
}
