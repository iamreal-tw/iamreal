// The island proof card (design/DESIGN.md, 島民證明卡 and 記號;
// design/copy/proof-page.md, section 1): the card's five words, always in the
// same places, over a face that covers the whole card. The face is a
// parameter: the first version has the default one, the island in dots
// (ISLAND_FACE); choosing another is #687. The page of a card shows it at the
// top; the home page's first screen and each card's link preview are to show
// the same card (#688).
//
// The card is laid out by the style sheet (site/pages.css, .proof-card) in
// units of its own width, so it is the same card at any size: the words in
// the left two thirds, the face's subject in the right third, the ordinal in
// the bottom right corner.
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { Html, html, thousands } from "./html.ts";
import { ISLAND_PATH } from "./layout.ts";

/**
 * The coordinates a face is drawn in: the card's proportions (85.6 by 54,
 * the size of a citizen digital certificate, `--card-ratio`), ten units a
 * millimetre; and the grid of the default face's dots.
 */
export const CARD_VIEW = { width: 856, height: 540, pitch: 18 } as const;

/** A face of the card (design/DESIGN.md, 島民證明卡, 卡面的規格). */
export interface CardFace {
  /** Its name, in the class `face-<name>`: letters, digits and hyphens. */
  readonly name: string;
  /** The colour of every word, check mark and cobweb on it: ink on a light face, white on a dark one. */
  readonly ink: "dark" | "light";
  /**
   * What covers the card, drawn in CARD_VIEW: SVG elements, made with `html`
   * (html.ts), never from a visitor's or the proof log's value. A card made
   * taller than its proportions by a long account (pages.css) is covered by
   * the art scaled up, its right edge kept, so the subject stays in view.
   */
  readonly art: Html;
}

/** The island's outline, in its own coordinates: the corners of ISLAND_PATH (moves and lines only). */
function islandOutline(): { x: number; y: number }[] {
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
 * of the mark, which is drawn 80% of the card's height high, its right edge
 * 56 units in from the card's, so that it stays in the right third and ends
 * above the ordinal's corner (design/DESIGN.md, 島民證明卡).
 */
export function islandDots(): { x: number; y: number }[] {
  const outline = islandOutline();
  const width = Math.max(...outline.map((p) => p.x));
  const height = Math.max(...outline.map((p) => p.y));
  const scale = (CARD_VIEW.height * 0.8) / height;
  const left = CARD_VIEW.width - 56 - width * scale;
  // From 32 units down, so that the island's tail ends at 464, above the ordinal's line (its top at about 470).
  const top = 32;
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
export const ISLAND_FACE: CardFace = {
  name: "island",
  ink: "dark",
  art: html`<rect class="face-field" width="${CARD_VIEW.width}" height="${CARD_VIEW.height}"></rect>${islandDots().map((d) => html`<circle class="dot" cx="${d.x}" cy="${d.y}" r="6"></circle>`)}`,
};

/** The check mark's drawing, in a 16 by 16 box with the stroke of the style sheet (pages.css, .proof-card .tick): TICK, and the link preview of a card (card-image.ts). */
export const TICK_DRAWING = { box: { x: 1, y: 3.5, size: 11.5, radius: 2.5 }, tick: [{ x: 4, y: 9.2 }, { x: 7.1, y: 12.2 }, { x: 14.8, y: 1.6 }], view: 16, stroke: 1.6 } as const;

/**
 * The check mark (design/DESIGN.md, 記號): a line drawing of a box with
 * rounded corners and a tick whose upper end leaves the box; in the colour of
 * the face's words, never filled.
 */
const TICK = new Html(
  '<svg class="tick" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="1" y="3.5" width="11.5" height="11.5" rx="2.5"></rect><path d="M4 9.2 L7.1 12.2 L14.8 1.6"></path></svg>',
);

/**
 * How large the account is written: the largest of the card's words, smaller
 * the longer it is, so that it stays on one line in the left two thirds up to
 * 13 characters after the @ (size-1 to size-3); a longer one is written in
 * size-4, on up to two lines.
 */
export function accountSize(account: string): "size-1" | "size-2" | "size-3" | "size-4" {
  const n = [...account].length;
  return n <= 6 ? "size-1" : n <= 9 ? "size-2" : n <= 13 ? "size-3" : "size-4";
}

/** The card's name, at its top (proof-page.md, section 1). */
export const CARD_NAME = "島民證明";

/** The card's sentence, in its two lines: broken after the comma (docs/design/principles.md, principle 4). */
export const CARD_SAY = ["有人用一張自然人憑證，", "表示這個 Threads 帳號是台灣人"] as const;

/** The two checked facts, each after its day (design/DESIGN.md, 記號). */
export const CARD_CHECKS = ["本國國民的自然人憑證，有效", "在 Threads 只對應這個帳號"] as const;

/** The card's ordinal as it writes it, in its bottom right corner. */
export const ordinalWords = (ordinal: number): string => `第 ${thousands(ordinal)} 張`;

/** What a card says: the account its holder gave the place on Threads to, the day it was last checked, its ordinal. */
export interface CardWords {
  /** A Threads username, without the @. */
  readonly account: string;
  /** The day of the last card proof: the day both facts were checked. */
  readonly checkedOn: Day;
  /** The card's ordinal (spec/record-rules.md, "The ordinal"). */
  readonly ordinal: number;
}

/** The whole sentence of a card with its account (GLOSSARY.md, 有自然人憑證持卡人宣告): the tab's title, the link preview's title, the heading a screen reader reads. */
export function claimSentence(account: string): string {
  return `有人用一張自然人憑證，表示 Threads 的 @${account} 是台灣人`;
}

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
  const day = formatDay(checkedOn);
  return html`<div class="proof-card face-${face.name} ink-${face.ink}">
<svg class="face" viewBox="0 0 ${CARD_VIEW.width} ${CARD_VIEW.height}" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">${face.art}</svg>
${title}<p class="card-name">${CARD_NAME}</p>
<p class="card-say"${hidden}>${CARD_SAY[0]}<br>${CARD_SAY[1]}</p>
<p class="card-account ${accountSize(account)}"${hidden}>@${account}</p>
<ul class="card-checks">
${CARD_CHECKS.map((check) => html`<li>${TICK}<time>${day}</time>　${check}</li>`)}
</ul>
<p class="card-ordinal">${ordinalWords(ordinal)}</p>
</div>`;
}
