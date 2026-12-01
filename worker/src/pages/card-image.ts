// The link preview's image of the page of a card (design/copy/proof-page.md,
// section 7, 預覽圖; #694): the island proof card as the page shows it at
// its top (proof-card.ts), with the amber line under it when the last card
// proof is more than three months old, on a white 1200 by 630 image. It is
// drawn when it is asked for (visitor.ts), with this repository's own
// rasterizer (raster.ts) and the outlines of the characters it draws
// (card-glyphs.ts), so no other code is loaded, on the page or in the Worker.
//
// The card is laid out as the style sheet lays it out (site/pages.css,
// .proof-card), in units of its own width, at the size the image gives it:
// a page shows it at most 600 wide, and every length the style sheet gives
// in pixels (the frame, the corners, the amber line) is that length on a
// card 600 wide, scaled.
//
// The image's address carries a version (`cardImageVersion`): the hash of
// everything drawn on it. Whatever changes on the image changes the
// address, so a platform that keeps link previews by the image's address
// fetches the new one; nothing changed, the same address.
import { type Day, formatDay } from "iamreal-protocol/date.ts";
import { GLYPHS, type Typeface } from "./card-glyphs.ts";
import { CARD_CHECKS, CARD_NAME, CARD_SAY, CARD_VIEW, type CardFace, type CardWords, ISLAND_FACE, TICK_DRAWING, accountSize, claimSentence, islandDots, ordinalWords } from "./proof-card.ts";
import { Canvas, type Colour, type Outline, circle, colour, pathOutlines, png, roundLine, roundedRect, roundedRectBorder } from "../raster.ts";

/** The size of every link preview's image (og:image:width, og:image:height). */
export const IMAGE_WIDTH = 1200;
export const IMAGE_HEIGHT = 630;

/**
 * The revision of the drawing: part of the version, so that a change of how
 * the image is drawn changes every image's address. Raise it with any change
 * that changes a pixel (test/card-image.test.ts keeps the pixels of two
 * cards and says so).
 */
export const DRAWING = 2;

/**
 * The colours, as design/tokens.json has them (test/card-image.test.ts
 * holds them to it).
 */
export const TOKENS = {
  "--bg": "#FFFFFF",
  "--ink": "#141414",
  "--proof": "#1D6B78",
  "--proof-soft": "#EEF5F6",
  "--stale": "#8A4B00",
  "--stale-soft": "#FFF1D6",
  "--stale-line": "#E0A93B",
} as const;

/**
 * How long ago the last card proof is, as the image says it: not at all,
 * or more than the three months recommended (the page's amber line,
 * proof.ts, RECENT_DAYS). The page counts the days; the image does not, as
 * a platform keeps it for long. The cobweb's other two (six months, a year)
 * are to come with it (design/DESIGN.md, 記號).
 */
export type Over = "none" | "three-months";

/** What the image of a card draws: the card's words, its face, and how long ago its last card proof is. */
export interface CardImage {
  readonly words: CardWords;
  readonly face: CardFace;
  readonly over: Over;
}

/** The amber line under the card on the image (proof-page.md, section 7, 預覽圖): the page's amber line with the day instead of how many days ago, which a platform keeping the image for long would leave wrong. A later card proof changes the day and so the version: a platform that reads the page again fetches the new image. */
export function overLine(checkedOn: Day): string {
  return `上次用自然人憑證確認是 ${formatDay(checkedOn)}，超過建議的三個月`;
}

/** The image's alt text (og:image:alt; proof-page.md, section 7, 預覽圖): the card's words, the sentence whole, and the amber line if there is one. */
export function cardImageAlt({ words, over }: CardImage): string {
  const day = formatDay(words.checkedOn);
  const lines = [`島民證明卡：${claimSentence(words.account)}`, ...CARD_CHECKS.map((check) => `${day}　${check}`), ordinalWords(words.ordinal)];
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
  /** The headings' typeface (design/fonts/): the card's name and its ordinal, digits and comma among the ASCII. */
  display: `${CARD_NAME}${ordinalWords(0)}`,
  /** The bold of the system's sans-serif: the account, ASCII only. */
  heavy: "",
  /** The regular of the system's sans-serif: the sentence, the checked facts with their days, the amber line. */
  regular: `${CARD_SAY.join("")}${CARD_CHECKS.join("")}　${overLine(0)}`,
} as const;

/** The width of `text` at `size` pixels. */
function measure(face: Typeface, text: string, size: number): number {
  let w = 0;
  for (const ch of text) w += glyph(face, ch).advance;
  return (w * size) / face.unitsPerEm;
}

function glyph(face: Typeface, ch: string): { readonly advance: number; readonly path: string } {
  const g = face.glyphs[ch];
  if (g === undefined) throw new Error(`card image: no outline of ${JSON.stringify(ch)}: run scripts/card-glyphs.ts`);
  return g;
}

/** Where a line box's baseline is, from its top: the typeface's ascent and descent centred in the line's height, as CSS places them. */
function baseline(face: Typeface, size: number, lineHeight: number): number {
  const ascent = (face.ascender * size) / face.unitsPerEm;
  const descent = (-face.descender * size) / face.unitsPerEm;
  return (size * lineHeight - (ascent + descent)) / 2 + ascent;
}

/** The outlines of `text`, its baseline starting at (x, y). */
function textOutlines(face: Typeface, text: string, x: number, y: number, size: number): Outline[] {
  const scale = size / face.unitsPerEm;
  const out: Outline[] = [];
  let pen = x;
  for (const ch of text) {
    const g = glyph(face, ch);
    const left = pen;
    out.push(...pathOutlines(g.path, (gx, gy) => ({ x: left + gx * scale, y: y - gy * scale })));
    pen += g.advance * scale;
  }
  return out;
}

/** `text` broken where it would be wider than `width`, between any two characters (overflow-wrap: anywhere). */
function wrap(face: Typeface, text: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text) {
    if (line !== "" && measure(face, line + ch, size) > width) {
      lines.push(line);
      line = "";
    }
    line += ch;
  }
  return [...lines, line];
}

/** The account's size on the card, in hundredths of its width (pages.css, .card-account.size-1 to size-4). */
const ACCOUNT_SIZE = { "size-1": 12, "size-2": 9, "size-3": 6.6, "size-4": 5 } as const;

/** The top and bottom margin around what is drawn, in pixels. */
const MARGIN = 36;

/**
 * The amber line's height and the space above it, on a card 600 wide
 * (pages.css, body.proof .stale): 16 above, 10 above and under its one line
 * of 14 with a line height of 1.7.
 */
const OVER_LINE = { gap: 16, padding: 10, left: 16, bar: 4, size: 14, lineHeight: 1.7 } as const;

/** The image, drawn: the card, and under it the amber line if there is one, in the middle of the image. */
export function drawCardImage({ words, face, over }: CardImage): Canvas {
  if (face !== ISLAND_FACE) throw new Error(`card image: the face ${face.name} is not drawn yet`);
  const c = (name: keyof typeof TOKENS): Colour => colour(TOKENS[name]);
  const ink = c(face.ink === "dark" ? "--ink" : "--bg");
  const canvas = new Canvas(IMAGE_WIDTH, IMAGE_HEIGHT, c("--bg"));
  const ratio = CARD_VIEW.height / CARD_VIEW.width;
  // Of the card's width: the card, and with the amber line the line and its gap (in units of a card 600 wide).
  const overHeight = over === "none" ? 0 : (OVER_LINE.gap + 2 * OVER_LINE.padding + OVER_LINE.size * OVER_LINE.lineHeight) / 600;
  const W = (IMAGE_HEIGHT - 2 * MARGIN) / (ratio + overHeight);
  const H = W * ratio;
  const k = W / 600;
  const x0 = (IMAGE_WIDTH - W) / 2;
  const y0 = (IMAGE_HEIGHT - W * (ratio + overHeight)) / 2;

  // The face (proof-card.ts, ISLAND_FACE): the field in the card's rounded corners, the island's dots.
  const radius = 14 * k;
  canvas.fill([roundedRect(x0, y0, W, H, radius)], c("--proof-soft"));
  const unit = W / CARD_VIEW.width;
  canvas.fill(islandDots().map((d) => circle(x0 + d.x * unit, y0 + d.y * unit, 6 * unit)), c("--proof"));
  // The frame, inside the card's edge (border-box).
  const border = 1.5 * k;
  canvas.fill(roundedRectBorder(x0, y0, W, H, radius, border), ink);

  // The words, in the content box, in its hundredths (cqw).
  const s = (W - 2 * border) / 100;
  const left = x0 + border + 5.6 * s;
  let y = y0 + border;
  const write = (typeface: Typeface, text: string, x: number, top: number, size: number, lineHeight: number, colourOf = ink): void => {
    canvas.fill(textOutlines(typeface, text, x, top + baseline(typeface, size, lineHeight), size), colourOf);
  };
  y += 5.6 * s;
  write(GLYPHS.display, CARD_NAME, left, y, 4.8 * s, 1.2);
  y += 4.8 * s * 1.2 + 3 * s;
  for (const line of CARD_SAY) {
    write(GLYPHS.regular, line, left, y, 3.2 * s, 1.5);
    y += 3.2 * s * 1.5;
  }
  y += 1.6 * s;
  const accountPx = ACCOUNT_SIZE[accountSize(words.account)] * s;
  for (const line of wrap(GLYPHS.heavy, `@${words.account}`, accountPx, 62 * s)) {
    write(GLYPHS.heavy, line, left, y, accountPx, 1.1);
    y += accountPx * 1.1;
  }

  // The two checked facts at the bottom, each after its check mark and day (pages.css, .card-checks, .tick).
  const checkSize = 2.5 * s;
  const checkLine = checkSize * 1.6;
  const bottom = y0 + H - border - 4.6 * s;
  const day = formatDay(words.checkedOn);
  CARD_CHECKS.forEach((check, i) => {
    const top = bottom - (CARD_CHECKS.length - i) * checkLine;
    const base = top + baseline(GLYPHS.regular, checkSize, 1.6);
    const box = 1.1 * checkSize;
    const tickTop = base + 0.2 * checkSize - box;
    const u = box / TICK_DRAWING.view;
    const at = (p: { readonly x: number; readonly y: number }) => ({ x: left + p.x * u, y: tickTop + p.y * u });
    const { x, y: by, size, radius: r } = TICK_DRAWING.box;
    const stroke = TICK_DRAWING.stroke * u;
    const half = stroke / 2;
    // The box's stroke is centred on its edge (SVG): a border just inside the box made larger by half the stroke.
    canvas.fill(
      [...roundedRectBorder(left + x * u - half, tickTop + by * u - half, size * u + stroke, size * u + stroke, r * u + half, stroke), ...roundLine(TICK_DRAWING.tick.map(at), stroke)],
      ink,
    );
    const text = `${day}　${check}`;
    canvas.fill(textOutlines(GLYPHS.regular, text, left + box + 0.4 * checkSize, base, checkSize), ink);
  });

  // The ordinal in the bottom right corner (pages.css, .card-ordinal).
  const ordinalSize = 3.6 * s;
  const ordinal = ordinalWords(words.ordinal);
  write(GLYPHS.display, ordinal, x0 + W - border - 5 * s - measure(GLYPHS.display, ordinal, ordinalSize), bottom - ordinalSize * 1.6, ordinalSize, 1.6);

  if (over !== "none") {
    // The amber line right under the card, as wide as it (pages.css, body.proof .stale).
    const top = y0 + H + OVER_LINE.gap * k;
    const size = OVER_LINE.size * k;
    const lines = wrap(GLYPHS.regular, overLine(words.checkedOn), size, W - (OVER_LINE.bar + 2 * OVER_LINE.left) * k);
    const height = 2 * OVER_LINE.padding * k + lines.length * size * OVER_LINE.lineHeight;
    canvas.fill([roundedRect(x0, top, W, height, 0)], c("--stale-soft"));
    canvas.fill([roundedRect(x0, top, OVER_LINE.bar * k, height, 0)], c("--stale-line"));
    lines.forEach((line, i) => write(GLYPHS.regular, line, x0 + (OVER_LINE.bar + OVER_LINE.left) * k, top + OVER_LINE.padding * k + i * size * OVER_LINE.lineHeight, size, OVER_LINE.lineHeight, c("--stale")));
  }
  return canvas;
}

/** The image, as a PNG. */
export async function cardImagePng(image: CardImage): Promise<Uint8Array> {
  return png(drawCardImage(image));
}
