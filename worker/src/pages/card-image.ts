// The mark drawn here is the project's mark: Apache License 2.0 section 6 grants no permission to use it as a trademark (README.md, the licence section).
// The link preview's image of the page of a card (design/copy/proof-page.md,
// section 7, 預覽圖; #694): the island proof card as the page shows it at
// its top (proof-card.ts) and nothing else, but the amber line under it when
// the last card proof is more than three months old, on a white 1200 by 630
// image. It is drawn when it is asked for (visitor.ts), with this
// repository's own rasterizer (raster.ts) and the outlines of the characters
// it draws (card-glyphs.ts), so no other code is loaded, on the page or in
// the Worker.
//
// The card is laid out as the style sheet lays it out (site/pages.css,
// .proof-card), in hundredths of its own width, at the size the image gives
// it. What the style sheet gives in pixels (the card's two shadows) is that
// length on a card 600 wide, the widest a page shows it, scaled.
//
// The image's address carries a version (`cardImageVersion`): the hash of
// everything drawn on it. Whatever changes on the image changes the
// address, so a platform that keeps link previews by the image's address
// fetches the new one; nothing changed, the same address.
import contract from "../../../design/face-contract.json" with { type: "json" };
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { GLYPHS, type Typeface } from "./card-glyphs.ts";
import { LOGO_DRAWING } from "./layout.ts";
import { SHADE_LEVELS, SHADE_SHAPE } from "../face-shade.ts";
import { ACCOUNT_LINE, ACCOUNT_SIZES, ACCOUNT_TRACKING, CARD_NAME, CARD_SAY, CARD_SIGNED, CARD_VIEW, type CardFace, type CardWords, type PictureFace, ISLAND_FACE, accountSize, claimSentence, isPicture, islandDots, islandOutline, ordinalWords, shadeUnderWords, signedWords } from "./proof-card.ts";
import { Canvas, type Colour, type Outline, type Pixels, type Point, circle, colour, outward, pathOutlines, png, roundLine, roundedRect } from "../raster.ts";

/** The size of every link preview's image (og:image:width, og:image:height). */
export const IMAGE_WIDTH = contract.linkPreview.widthPx;
export const IMAGE_HEIGHT = contract.linkPreview.heightPx;

/**
 * The revision of the drawing: part of the version, so that a change of how
 * the image is drawn changes every image's address. Raise it with any change
 * that changes a pixel (test/card-image.test.ts keeps the pixels of two
 * cards and says so).
 */
// Revision 7 moves previews off addresses previously served with a year of freshness.
export const DRAWING = 7;

/**
 * The colours, as design/tokens.json has them (test/card-image.test.ts
 * holds them to it).
 */
export const TOKENS = {
  "--bg": "#FFFFFF",
  "--ink": "#1A1A1A",
  "--proof": "#1D6B78",
  "--proof-soft": "#EEF5F6",
  "--you": "#BF2150",
  "--dot": "#CDD2D6",
  "--stale": "#8A5A00",
} as const;

/**
 * How long ago the last card proof is, as the image says it: not at all,
 * or more than the three months recommended (the page's amber line,
 * proof.ts, RECENT_DAYS). The page counts the days; the image does not, as
 * a platform keeps it for long.
 */
export type Over = "none" | "three-months";

/** What the image of a card draws: the card's words, its face, and how long ago its last card proof is. */
export interface CardImage {
  readonly words: CardWords;
  readonly face: CardFace;
  readonly over: Over;
  /**
   * The picture of a face that is one (proof-card.ts, `isPicture`), in the
   * card's proportions at any size: whoever draws the image reads it
   * (src/visitor.ts). Not part of the version: the face's name is, and the
   * picture of a face of the list never changes (src/faces.ts).
   */
  readonly picture?: Pixels;
}

/** The amber line under the card on the image (proof-page.md, section 7, 預覽圖): a time gone by since the day, not how many days ago nor the last one, so that it stays true however long a platform keeps it, a later card proof too. */
export function overLine(checkedOn: Day): string {
  return `${formatDay(checkedOn)} 用自然人憑證簽署後，超過建議的三個月沒有再簽署`;
}

/** The image's alt text (og:image:alt; proof-page.md, section 7, 預覽圖): the card's words, the sentence whole, and the amber line if there is one. */
export function cardImageAlt({ words, over }: CardImage): string {
  const lines = [`島民證明卡：${claimSentence(words.account)}`, ordinalWords(words.ordinal), signedWords(words.checkedOn)];
  if (over !== "none") lines.push(overLine(words.checkedOn));
  return `${lines.join("。")}。`;
}

/**
 * The version in the image's address: the first 12 hex digits of the
 * SHA-256 of these lines, each ending in a line feed (README.md, "每一張
 * 島民證明的預覽圖"):
 *
 *   iamreal card image <DRAWING>
 *   face <the face's name>
 *   account <the account, without the @>
 *   checked <the day of the last card proof, YYYY-MM-DD>
 *   ordinal <the ordinal, in decimal>
 *   over <none or three-months>
 */
export async function cardImageVersion({ words, face, over }: CardImage): Promise<string> {
  const lines = [`iamreal card image ${DRAWING}`, `face ${face.name}`, `account ${words.account}`, `checked ${formatDay(words.checkedOn)}`, `ordinal ${words.ordinal}`, `over ${over}`];
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(lines.map((l) => `${l}\n`).join(""))));
  return [...digest.slice(0, 6)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The path of the image of the card of a short ID, with its version. */
export const cardImagePath = (shortId: string, version: string): string => `/p/${shortId}/card.png?v=${version}`;

/** What the image draws in each typeface: the script that reads the outlines (scripts/card-glyphs.ts) reads these, and the printable ASCII in each. */
export const GLYPH_TEXT = {
  /** The headings' typeface (design/fonts/): the account, ASCII only. */
  display: "",
  /** The bold of the system's sans-serif: the card's name, the amber line. */
  bold: `${CARD_NAME}${overLine(0)}`,
  /** The medium of the system's sans-serif: the ordinal, the day it was signed, the sentence. */
  medium: `${ordinalWords(0)}${CARD_SIGNED}${CARD_SAY.join("")}`,
} as const;

export function glyph(face: Typeface, ch: string): { readonly advance: number; readonly path: string } {
  const g = face.glyphs[ch];
  if (g === undefined) throw new Error(`card image: no outline of ${JSON.stringify(ch)}: run scripts/card-glyphs.ts`);
  return g;
}

/** The width of `text` at `size` pixels, each character followed by `tracking` ems (CSS letter-spacing). */
function measure(face: Typeface, text: string, size: number, tracking = 0): number {
  let w = 0;
  for (const ch of text) w += glyph(face, ch).advance / face.unitsPerEm + tracking;
  return w * size;
}

/** Where a line box's baseline is, from its top: the typeface's ascent and descent centred in the line's height, as CSS places them. */
function baseline(face: Typeface, size: number, lineHeight: number): number {
  const ascent = (face.ascender * size) / face.unitsPerEm;
  const descent = (-face.descender * size) / face.unitsPerEm;
  return (size * lineHeight - (ascent + descent)) / 2 + ascent;
}

/** The outlines of `text`, its baseline starting at (x, y), each character followed by `tracking` ems. */
function textOutlines(face: Typeface, text: string, x: number, y: number, size: number, tracking = 0): Outline[] {
  const scale = size / face.unitsPerEm;
  const out: Outline[] = [];
  let pen = x;
  for (const ch of text) {
    const g = glyph(face, ch);
    const left = pen;
    out.push(...pathOutlines(g.path, (gx, gy) => ({ x: left + gx * scale, y: y - gy * scale })));
    pen += g.advance * scale + tracking * size;
  }
  return out;
}

/** The top and bottom margin around what is drawn, in pixels. */
const MARGIN = contract.linkPreview.verticalInsetPx;

/**
 * The card's lengths, in hundredths of its width (pages.css, .proof-card):
 * its corners; the margin of its words from its sides and from its top and
 * bottom; the name and the mark before it; the two small lines at the top
 * right; the sentence; the account's line height and the space above it.
 */
export const CARD = {
  radius: contract.card.cornerRadiusWidthPercent,
  side: 5.6,
  edge: 5,
  name: { size: 3.7, lineHeight: 1.5, tracking: 0.04, logo: 5.4, gap: 1.5 },
  meta: { size: 2.9, lineHeight: 1.55, tracking: 0.03 },
  say: { size: 3.7, lineHeight: 1.55 },
  account: { lineHeight: 1.08, above: 1.4 },
} as const;

/**
 * The card's two shadows on a card 600 wide (pages.css, --shadow-card): how
 * far down, the blur radius, how much smaller than the card on each side,
 * how dark.
 */
const SHADOWS = [
  { down: 18, blur: 34, inset: 14, opacity: 0.38 },
  { down: 1, blur: 2, inset: 0, opacity: 0.18 },
] as const;

/** The amber line under the card, on a card 600 wide: the space above it, its size, its line height. In bold, in the middle of the image. */
const OVER_LINE = { gap: 16, size: 20, lineHeight: 1.5 } as const;

/**
 * The mark's colours on a face with white words (#687, 定了的, 14; design/DESIGN.md,
 * 島民證明卡): a lighter card, a dark chip, a light solid island; the line
 * around the island is the chip's colour, as the design's drawing has it.
 */
export const REVERSED_MARK = { card: "#D94A72", chip: "#1B1B1F", island: "#F4F1EA", around: "#1B1B1F" } as const;

/** The colours of the mark (logo.ts, LOGO): its red card and the chip on it, the island and the line around it. */
export interface MarkColours {
  readonly card: Colour;
  readonly chip: Colour;
  readonly island: Colour;
  readonly around: Colour;
}

/** The shapes of the mark in a box `size` wide at (x, y) (logo.ts, LOGO), in the order they are laid on: the red card with its chip, turned; the island, with a line around it. */
export function markShapes(x: number, y: number, size: number, colours: MarkColours): { outlines: Outline[]; colour: Colour }[] {
  const { view, turn, card, chip, island } = LOGO_DRAWING;
  const u = size / view;
  const [cos, sin] = [Math.cos((turn.degrees * Math.PI) / 180), Math.sin((turn.degrees * Math.PI) / 180)];
  const turned = (p: Point): Point => ({ x: x + (turn.x + (p.x - turn.x) * cos - (p.y - turn.y) * sin) * u, y: y + (turn.y + (p.x - turn.x) * sin + (p.y - turn.y) * cos) * u });
  const rect = (r: { x: number; y: number; width: number; height: number; radius: number }): Outline[] => [outward(roundedRect(r.x * u, r.y * u, r.width * u, r.height * u, r.radius * u).map((p) => turned({ x: p.x / u, y: p.y / u })))];
  const outline = islandOutline().map((p) => ({ x: x + (island.x + p.x * island.scale) * u, y: y + (island.y + p.y * island.scale) * u }));
  return [
    { outlines: rect(card), colour: colours.card },
    { outlines: rect(chip), colour: colours.chip },
    { outlines: roundLine([...outline, outline[0]!], island.stroke * island.scale * u), colour: colours.around },
    { outlines: [outward(outline)], colour: colours.island },
  ];
}

/**
 * What is drawn in one block of the card's words: for whoever measures the
 * words against the face (src/face-check.ts). `mark` is the island of the
 * mark; the others are the lines of the name, of the two lines at the top
 * right, of the sentence and of the account.
 */
export type WordBlock = "mark" | "name" | "ordinal" | "signed" | "say" | "account";

/** A line of the card's words, placed: which block it is of, its typeface, its baseline's start, its size in pixels, the space after each character in ems. */
export interface PlacedLine {
  readonly block: Exclude<WordBlock, "mark">;
  readonly typeface: Typeface;
  readonly text: string;
  readonly x: number;
  readonly baseline: number;
  readonly size: number;
  readonly tracking: number;
}

/** Where the card's mark and words are on a card `W` pixels wide with its top left at (x0, y0): the box of the mark, and each line of words. */
export interface CardWordsLayout {
  readonly mark: { readonly x: number; readonly y: number; readonly size: number };
  readonly lines: readonly PlacedLine[];
}

/**
 * Lays the card's words out as the style sheet does (pages.css,
 * .proof-card), in hundredths of the card's width: what the link preview
 * draws, and what the template for a face's artist marks
 * (scripts/face-template.ts).
 */
export function layCardWords(words: CardWords, x0: number, y0: number, W: number): CardWordsLayout {
  const s = W / 100;
  const H = W * (CARD_VIEW.height / CARD_VIEW.width);
  const lines: PlacedLine[] = [];
  const place = (block: PlacedLine["block"], typeface: Typeface, text: string, x: number, top: number, size: number, lineHeight: number, tracking = 0): void => {
    lines.push({ block, typeface, text, x, baseline: top + baseline(typeface, size, lineHeight), size, tracking });
  };
  const left = x0 + CARD.side * s;
  const right = x0 + W - CARD.side * s;
  const top = y0 + CARD.edge * s;
  const bottom = y0 + H - CARD.edge * s;

  // Top left: the mark, then the name, the two centred on one line (pages.css, .card-name).
  const name = CARD.name;
  const nameLine = Math.max(name.logo, name.size * name.lineHeight) * s;
  const mark = { x: left, y: top + (nameLine - name.logo * s) / 2, size: name.logo * s };
  place("name", GLYPHS.bold, CARD_NAME, left + (name.logo + name.gap) * s, top + (nameLine - name.size * name.lineHeight * s) / 2, name.size * s, name.lineHeight, name.tracking);

  // Top right: the ordinal, and under it the day the card was last signed on, their right ends on one line (pages.css, .card-meta).
  const meta = CARD.meta;
  [ordinalWords(words.ordinal), signedWords(words.checkedOn)].forEach((line, i) => {
    place(i === 0 ? "ordinal" : "signed", GLYPHS.medium, line, right - measure(GLYPHS.medium, line, meta.size * s, meta.tracking), top + i * meta.size * meta.lineHeight * s, meta.size * s, meta.lineHeight, meta.tracking);
  });

  // Bottom left, from the bottom up: the account on one line, the sentence's two lines above it (pages.css, .card-claim).
  const accountPx = ACCOUNT_SIZES[accountSize(words.account)] * s;
  const account = `@${words.account}`;
  if (measure(GLYPHS.display, account, accountPx, ACCOUNT_TRACKING) > ACCOUNT_LINE * s) throw new Error(`card image: ${account} is wider than the card's line`);
  const accountTop = bottom - accountPx * CARD.account.lineHeight;
  place("account", GLYPHS.display, account, left, accountTop, accountPx, CARD.account.lineHeight, ACCOUNT_TRACKING);
  const say = CARD.say;
  const sayTop = accountTop - CARD.account.above * s - CARD_SAY.length * say.size * say.lineHeight * s;
  CARD_SAY.forEach((line, i) => place("say", GLYPHS.medium, line, left, sayTop + i * say.size * say.lineHeight * s, say.size * s, say.lineHeight));
  return { mark, lines };
}

/** The outlines of a placed line of words. */
export const lineOutlines = (l: PlacedLine): Outline[] => textOutlines(l.typeface, l.text, l.x, l.baseline, l.size, l.tracking);

/** The outlines of a placed line, a character at a time, each where the line writes it. */
function characterOutlines(l: PlacedLine): Outline[][] {
  const out: Outline[][] = [];
  let pen = l.x;
  for (const ch of l.text) {
    out.push(textOutlines(l.typeface, ch, pen, l.baseline, l.size, l.tracking));
    pen += measure(l.typeface, ch, l.size, l.tracking);
  }
  return out;
}

/** Where the card is on the image: its top left corner and its width, in pixels; smaller with the amber line under it. */
export function cardBox(over: Over): { x0: number; y0: number; W: number } {
  const ratio = CARD_VIEW.height / CARD_VIEW.width;
  // Of the card's width: the card, and with the amber line the line and the space above it (in units of a card 600 wide).
  const overHeight = over === "none" ? 0 : (OVER_LINE.gap + OVER_LINE.size * OVER_LINE.lineHeight) / 600;
  const W = (IMAGE_HEIGHT - 2 * MARGIN) / (ratio + overHeight);
  return { x0: (IMAGE_WIDTH - W) / 2, y0: (IMAGE_HEIGHT - W * (ratio + overHeight)) / 2, W };
}

/** Draw the common background and shadows before laying the face over them. */
function cardBackdrop(over: Over): Canvas {
  const canvas = new Canvas(IMAGE_WIDTH, IMAGE_HEIGHT, colour(TOKENS["--bg"]));
  const { x0, y0, W } = cardBox(over);
  const H = W * (CARD_VIEW.height / CARD_VIEW.width);
  const k = W / 600;
  const radius = CARD.radius * (W / 100);
  for (const { down, blur, inset, opacity } of SHADOWS) {
    canvas.shadow(x0 + inset * k, y0 + (down + inset) * k, W - 2 * inset * k, H - 2 * inset * k, Math.max(0, radius - inset * k), (blur / 2) * k, opacity);
  }
  return canvas;
}

/** Reuse the resized picture and the shadows when drawing several shades of one picture. */
export function pictureBackgrounds(picture: Pixels, over: Over): (face: PictureFace) => Canvas {
  const bg = colour(TOKENS["--bg"]);
  const backdrop = cardBackdrop(over);
  const { x0, y0, W } = cardBox(over);
  const H = W * (CARD_VIEW.height / CARD_VIEW.width);
  const corners = [roundedRect(x0, y0, W, H, CARD.radius * (W / 100))];
  const pictureLayer = new Canvas(IMAGE_WIDTH, IMAGE_HEIGHT, bg);
  pictureLayer.picture(picture, x0, y0, W, H);

  return (face) => {
    let layer = pictureLayer;
    const shade = shadeUnderWords(face);
    if (shade !== "none") {
      layer = new Canvas(IMAGE_WIDTH, IMAGE_HEIGHT, bg);
      layer.rgb.set(pictureLayer.rgb);
      const { low: { first, middle }, top } = SHADE_LEVELS[shade];
      const { colour: hex, radiusX, radiusY, midStop: mid, endStop: end, topEnds } = SHADE_SHAPE;
      // Two passes keep the same compositing and rounding as the link preview.
      layer.shade(x0, y0, W, H, colour(hex), (across, down) => {
        const t = Math.hypot(across / radiusX, (1 - down) / radiusY);
        return t < mid ? first + ((middle - first) * t) / mid : t < end ? (middle * (end - t)) / (end - mid) : 0;
      });
      layer.shade(x0, y0, W, H, colour(hex), (_, down) => (down < topEnds ? top * (1 - down / topEnds) : 0));
    }
    const canvas = new Canvas(IMAGE_WIDTH, IMAGE_HEIGHT, bg);
    canvas.rgb.set(backdrop.rgb);
    canvas.fillFrom(corners, layer);
    return canvas;
  };
}

type DrawnWord = (block: WordBlock, outlines: readonly Outline[]) => void;

/** The outlines that the link preview draws or the contrast check measures. */
export function drawCardWords(words: CardWords, face: CardFace, over: Over, canvas?: Canvas, drawn?: DrawnWord): void {
  const c = (name: keyof typeof TOKENS): Colour => colour(TOKENS[name]);
  const ink = c(face.ink === "dark" ? "--ink" : "--bg");
  const { x0, y0, W } = cardBox(over);
  // The mark and the words (layCardWords): the page's mark on a face of ink words, the reversed one on a face of white words.
  const layout = layCardWords(words, x0, y0, W);
  const markColours = face.ink === "dark" ? { card: c("--you"), chip: c("--bg"), island: c("--ink"), around: c("--bg") } : { card: colour(REVERSED_MARK.card), chip: colour(REVERSED_MARK.chip), island: colour(REVERSED_MARK.island), around: colour(REVERSED_MARK.around) };
  const mark = markShapes(layout.mark.x, layout.mark.y, layout.mark.size, markColours);
  // The island is the last of the mark's shapes.
  drawn?.("mark", mark[mark.length - 1]!.outlines);
  if (canvas !== undefined) for (const shape of mark) canvas.fill(shape.outlines, shape.colour);
  for (const line of layout.lines) {
    canvas?.fill(lineOutlines(line), ink);
    if (drawn !== undefined) for (const character of characterOutlines(line)) drawn(line.block, character);
  }

}

/** The link preview, with the same background and outlines used for contrast. */
export function drawCardImage({ words, face, over, picture }: CardImage, { words: written = true, drawn }: { words?: boolean; drawn?: DrawnWord } = {}): Canvas {
  const { x0, y0, W } = cardBox(over);
  const H = W * (CARD_VIEW.height / CARD_VIEW.width);
  const k = W / 600;
  let canvas: Canvas;
  if (isPicture(face)) {
    if (picture === undefined) throw new Error(`card image: the picture of the face ${face.name} was not read`);
    canvas = pictureBackgrounds(picture, over)(face);
  } else {
    if (face !== ISLAND_FACE) throw new Error(`card image: the face ${face.name} is not drawn here`);
    canvas = cardBackdrop(over);
    canvas.fill([roundedRect(x0, y0, W, H, CARD.radius * (W / 100))], colour(TOKENS["--proof-soft"]));
    const unit = W / CARD_VIEW.width;
    canvas.fill(islandDots().map((d) => circle(x0 + d.x * unit, y0 + d.y * unit, CARD_VIEW.dot * unit)), colour(TOKENS["--proof"]));
  }
  drawCardWords(words, face, over, written ? canvas : undefined, drawn);

  if (over !== "none" && written) {
    // The amber line right under the card: bold amber words with no field, in the middle of the image.
    const size = OVER_LINE.size * k;
    const line = overLine(words.checkedOn);
    const typeface = GLYPHS.bold;
    canvas.fill(textOutlines(typeface, line, (IMAGE_WIDTH - measure(typeface, line, size)) / 2, y0 + H + OVER_LINE.gap * k + baseline(typeface, size, OVER_LINE.lineHeight), size), colour(TOKENS["--stale"]));
  }
  return canvas;
}

/** The image, as a PNG. */
export async function cardImagePng(image: CardImage): Promise<Uint8Array> {
  return png(drawCardImage(image));
}
