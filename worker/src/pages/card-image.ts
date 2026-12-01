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
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { GLYPHS, type Typeface } from "./card-glyphs.ts";
import { LOGO_DRAWING } from "./layout.ts";
import { ACCOUNT_LINE, ACCOUNT_SIZES, ACCOUNT_TRACKING, CARD_NAME, CARD_SAY, CARD_SIGNED, CARD_VIEW, type CardFace, type CardWords, ISLAND_FACE, LIGHT_MARK, SHADES, SHADE_SHAPE, accountSize, claimSentence, isPicture, islandDots, islandOutline, ordinalWords, signedWords } from "./proof-card.ts";
import { Canvas, type Colour, type Outline, type Pixels, type Point, circle, colour, outward, pathOutlines, png, roundLine, roundedRect } from "../raster.ts";

/** The size of every link preview's image (og:image:width, og:image:height). */
export const IMAGE_WIDTH = 1200;
export const IMAGE_HEIGHT = 630;

/**
 * The revision of the drawing: part of the version, so that a change of how
 * the image is drawn changes every image's address. Raise it with any change
 * that changes a pixel (test/card-image.test.ts keeps the pixels of two
 * cards and says so).
 */
export const DRAWING = 4;

/**
 * What is drawn in one block of the card's words: for whoever measures the
 * words against the face (src/face-check.ts). `mark` is the island of the
 * mark; the others are the characters of the name, of the two lines at the
 * top right, of the sentence and of the account.
 */
export type WordBlock = "mark" | "name" | "ordinal" | "signed" | "say" | "account";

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
  return `${formatDay(checkedOn)} 用自然人憑證確認後，超過建議的三個月沒有再確認`;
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

function glyph(face: Typeface, ch: string): { readonly advance: number; readonly path: string } {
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
const MARGIN = 36;

/**
 * The card's lengths, in hundredths of its width (pages.css, .proof-card):
 * its corners; the margin of its words from its sides and from its top and
 * bottom; the name and the mark before it; the two small lines at the top
 * right; the sentence; the account's line height and the space above it.
 */
const CARD = {
  radius: 4.2,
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

/** The mark in a box `size` wide at (x, y) (layout.ts, LOGO): the card with its chip, turned; the island, with a line around it. On no canvas, nothing is drawn; `island` is told the island's shape either way. */
function drawMark(canvas: Canvas | null, x: number, y: number, size: number, colours: { card: Colour; chip: Colour; island: Colour; around: Colour }, tellIsland?: (outlines: readonly Outline[]) => void): void {
  const { view, turn, card, chip, island } = LOGO_DRAWING;
  const u = size / view;
  const [cos, sin] = [Math.cos((turn.degrees * Math.PI) / 180), Math.sin((turn.degrees * Math.PI) / 180)];
  const turned = (p: Point): Point => ({ x: x + (turn.x + (p.x - turn.x) * cos - (p.y - turn.y) * sin) * u, y: y + (turn.y + (p.x - turn.x) * sin + (p.y - turn.y) * cos) * u });
  const rect = (r: { x: number; y: number; width: number; height: number; radius: number }): Outline[] => [outward(roundedRect(r.x * u, r.y * u, r.width * u, r.height * u, r.radius * u).map((p) => turned({ x: p.x / u, y: p.y / u })))];
  const outline = islandOutline().map((p) => ({ x: x + (island.x + p.x * island.scale) * u, y: y + (island.y + p.y * island.scale) * u }));
  tellIsland?.([outward(outline)]);
  if (canvas === null) return;
  canvas.fill(rect(card), colours.card);
  canvas.fill(rect(chip), colours.chip);
  canvas.fill(roundLine([...outline, outline[0]!], island.stroke * island.scale * u), colours.around);
  canvas.fill([outward(outline)], colours.island);
}

/**
 * The image, drawn: the card, and under it the amber line if there is one,
 * in the middle of the image. With `words` false the card has its face (and
 * the face's shade) and nothing on it; `drawn`, if it is given, is told the
 * shape of everything that would be written, block by block, whether it is
 * written or not: how the words are measured against a face
 * (src/face-check.ts).
 */
export function drawCardImage({ words, face, over, picture }: CardImage, { words: written = true, drawn }: { words?: boolean; drawn?: (block: WordBlock, outlines: readonly Outline[]) => void } = {}): Canvas {
  const c = (name: keyof typeof TOKENS): Colour => colour(TOKENS[name]);
  const ink = c(face.ink === "dark" ? "--ink" : "--bg");
  const canvas = new Canvas(IMAGE_WIDTH, IMAGE_HEIGHT, c("--bg"));
  const ratio = CARD_VIEW.height / CARD_VIEW.width;
  // Of the card's width: the card, and with the amber line the line and the space above it (in units of a card 600 wide).
  const overHeight = over === "none" ? 0 : (OVER_LINE.gap + OVER_LINE.size * OVER_LINE.lineHeight) / 600;
  const W = (IMAGE_HEIGHT - 2 * MARGIN) / (ratio + overHeight);
  const H = W * ratio;
  const k = W / 600;
  const s = W / 100;
  const x0 = (IMAGE_WIDTH - W) / 2;
  const y0 = (IMAGE_HEIGHT - W * (ratio + overHeight)) / 2;
  const radius = CARD.radius * s;

  // The two shadows under the card, the spread one first.
  for (const { down, blur, inset, opacity } of SHADOWS) {
    canvas.shadow(x0 + inset * k, y0 + (down + inset) * k, W - 2 * inset * k, H - 2 * inset * k, Math.max(0, radius - inset * k), (blur / 2) * k, opacity);
  }

  if (isPicture(face)) {
    // A picture (proof-card.ts, PictureFace): drawn with its shade on a canvas of its own, then laid through the card's rounded corners.
    if (picture === undefined) throw new Error(`card image: the picture of the face ${face.name} was not read`);
    const layer = new Canvas(IMAGE_WIDTH, IMAGE_HEIGHT, c("--bg"));
    layer.picture(picture, x0, y0, W, H);
    if (face.shade) {
      const { colour: hex, low, top } = SHADES[face.ink];
      const { radiusX, radiusY, stops, topEnds } = SHADE_SHAPE;
      // The ellipse about the card's bottom left corner: the first stop at its centre, the second part of the way out, none from the third on.
      layer.shade(x0, y0, W, H, colour(hex), (across, down) => {
        const t = Math.hypot(across / radiusX, (1 - down) / radiusY);
        return t < stops[0] ? low[0] + ((low[1] - low[0]) * t) / stops[0] : t < stops[1] ? (low[1] * (stops[1] - t)) / (stops[1] - stops[0]) : 0;
      });
      // From the card's top edge down.
      layer.shade(x0, y0, W, H, colour(hex), (_, down) => (down < topEnds ? top * (1 - down / topEnds) : 0));
    }
    canvas.fillFrom([roundedRect(x0, y0, W, H, radius)], layer);
  } else {
    // The default face (proof-card.ts, ISLAND_FACE): the field in the card's rounded corners, the island's dots.
    if (face !== ISLAND_FACE) throw new Error(`card image: the face ${face.name} is not drawn here`);
    canvas.fill([roundedRect(x0, y0, W, H, radius)], c("--proof-soft"));
    const unit = W / CARD_VIEW.width;
    canvas.fill(islandDots().map((d) => circle(x0 + d.x * unit, y0 + d.y * unit, CARD_VIEW.dot * unit)), c("--proof"));
  }

  const write = (block: WordBlock, typeface: Typeface, text: string, x: number, top: number, size: number, lineHeight: number, tracking = 0): void => {
    const base = top + baseline(typeface, size, lineHeight);
    // Written as one shape. Told a character at a time: each is measured by itself.
    if (written) canvas.fill(textOutlines(typeface, text, x, base, size, tracking), ink);
    if (drawn === undefined) return;
    let pen = x;
    for (const ch of text) {
      drawn(block, textOutlines(typeface, ch, pen, base, size, tracking));
      pen += measure(typeface, ch, size, tracking);
    }
  };
  const left = x0 + CARD.side * s;
  const right = x0 + W - CARD.side * s;
  const top = y0 + CARD.edge * s;
  const bottom = y0 + H - CARD.edge * s;

  // Top left: the mark, then the name, the two centred on one line (pages.css, .card-name).
  const name = CARD.name;
  const nameLine = Math.max(name.logo, name.size * name.lineHeight) * s;
  const mark = face.ink === "dark" ? { card: c("--you"), chip: c("--bg"), island: c("--ink"), around: c("--bg") } : { card: colour(LIGHT_MARK.card), chip: colour(LIGHT_MARK.chip), island: colour(LIGHT_MARK.island), around: colour(LIGHT_MARK.around) };
  drawMark(written ? canvas : null, left, top + (nameLine - name.logo * s) / 2, name.logo * s, mark, (outlines) => drawn?.("mark", outlines));
  write("name", GLYPHS.bold, CARD_NAME, left + (name.logo + name.gap) * s, top + (nameLine - name.size * name.lineHeight * s) / 2, name.size * s, name.lineHeight, name.tracking);

  // Top right: the ordinal, and under it the day the card was last signed on, their right ends on one line (pages.css, .card-meta).
  const meta = CARD.meta;
  [ordinalWords(words.ordinal), signedWords(words.checkedOn)].forEach((line, i) => {
    write(i === 0 ? "ordinal" : "signed", GLYPHS.medium, line, right - measure(GLYPHS.medium, line, meta.size * s, meta.tracking), top + i * meta.size * meta.lineHeight * s, meta.size * s, meta.lineHeight, meta.tracking);
  });

  // Bottom left, from the bottom up: the account on one line, the sentence's two lines above it (pages.css, .card-claim).
  const accountPx = ACCOUNT_SIZES[accountSize(words.account)] * s;
  const account = `@${words.account}`;
  if (measure(GLYPHS.display, account, accountPx, ACCOUNT_TRACKING) > ACCOUNT_LINE * s) throw new Error(`card image: ${account} is wider than the card's line`);
  const accountTop = bottom - accountPx * CARD.account.lineHeight;
  write("account", GLYPHS.display, account, left, accountTop, accountPx, CARD.account.lineHeight, ACCOUNT_TRACKING);
  const say = CARD.say;
  const sayTop = accountTop - CARD.account.above * s - CARD_SAY.length * say.size * say.lineHeight * s;
  CARD_SAY.forEach((line, i) => write("say", GLYPHS.medium, line, left, sayTop + i * say.size * say.lineHeight * s, say.size * s, say.lineHeight));

  if (over !== "none" && written) {
    // The amber line right under the card: bold amber words with no field, in the middle of the image.
    const size = OVER_LINE.size * k;
    const line = overLine(words.checkedOn);
    canvas.fill(textOutlines(GLYPHS.bold, line, (IMAGE_WIDTH - measure(GLYPHS.bold, line, size)) / 2, y0 + H + OVER_LINE.gap * k + baseline(GLYPHS.bold, size, OVER_LINE.lineHeight), size, 0), c("--stale"));
  }
  return canvas;
}

/** The image, as a PNG. */
export async function cardImagePng(image: CardImage): Promise<Uint8Array> {
  return png(drawCardImage(image));
}
