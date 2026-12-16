// The picture of a work (#769): what is taken of the file a designer
// uploads, how its words are measured, and the card it is shown on. What a
// face is taken as, the check of the contrast and the drawing of the card
// are the back end's own (worker/src/png-read.ts, face-check.ts,
// pages/card-image.ts), the same source in both Workers: what passes here
// passes there.
//
// The file itself is never kept. Its pixels are read and written again as a
// new PNG (raster.ts, `png`), which holds a size and pixels and nothing
// else: whatever else the file held (text, a place, a profile) is
// gone, whether this code knows of it or not.
import { type BlockContrast, checkWords, contrastsForFaces, tooFaint } from "../../worker/src/face-check.ts";
import { pageCopyOf, smallOf, thumbnailOf } from "../../worker/src/face-copies.ts";
import { FACE_HEIGHT, FACE_WIDTH, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../../worker/src/face-list.ts";
import { TOKENS, type WordBlock, drawCardImage, layCardWords, lineOutlines, markShapes } from "../../worker/src/pages/card-image.ts";
import { CARD_VIEW, type PictureFace } from "../../worker/src/pages/proof-card.ts";
import { html, type Html } from "../../worker/src/pages/html.ts";
import { type PngRefusal, PngRefused, readPng } from "../../worker/src/png-read.ts";
import { type Outline, type Pixels, colour, png } from "../../worker/src/raster.ts";
import { APPEARANCES, type AppearanceContrasts, type Pictures, type Work, type WordsOn, completeAppearances, completeCheck, wordsForAppearance } from "./work.ts";

/** A work as the drawing takes a face: of the list's fields only how its words are drawn is drawn. */
export const faceOf = ({ ink, shade }: WordsOn): PictureFace => ({ name: "work", ink, shade, sha256: "", listed: { name: "", credit: "", designer: null } });

/** What is kept of an uploaded file, and its five appearance measurements; or why it is not taken. */
export async function takePicture(file: Uint8Array): Promise<{ pictures: Pictures; contrasts: AppearanceContrasts } | PngRefusal | "measurement"> {
  let pixels: Pixels;
  try {
    pixels = await readPng(file, FACE_WIDTH, FACE_HEIGHT);
  } catch (e) {
    if (e instanceof PngRefused) return e.why;
    throw e;
  }
  const contrasts = measureAppearances(pixels);
  if (!contrasts) return "measurement";
  const copy = await pageCopyOf(pixels);
  return { pictures: { whole: await png(pixels), copy, thumbnail: await thumbnailOf(await readPng(copy, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT)) }, contrasts };
}

/** All appearances, measured against the fixed accounts used for submission. */
export function measureAppearances(pixels: Pixels): AppearanceContrasts | null {
  const faces = APPEARANCES.map((appearance) => faceOf(wordsForAppearance(appearance)));
  try {
    const measurements = contrastsForFaces(faces, pixels);
    const results = Object.fromEntries(APPEARANCES.map((appearance, index) => [appearance, measurements[index]]));
    return completeAppearances(results) ? results : null;
  } catch {
    return null;
  }
}

export async function commentPreview(copy: Uint8Array, work: Work) {
  return smallOf(await readPng(copy, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT), work.crop);
}

export async function measureKept(whole: Uint8Array): Promise<AppearanceContrasts | null> {
  const pixels = await readPng(whole, FACE_WIDTH, FACE_HEIGHT).catch(() => null);
  return pixels && measureAppearances(pixels);
}

/** How far the frame of a block is from its words, and how wide its line and the white around the line are, in pixels of the image. */
const FRAME = { away: 6, line: 3, around: 7 } as const;

/** The smallest rectangle that has all of `outlines` in it, and its line's `width`, FRAME.away from them: its four sides. */
function boundsOf(outlines: readonly Outline[]): { left: number; top: number; right: number; bottom: number } {
  const all = outlines.flat();
  const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
  const [left, right] = [Math.min(...xs) - FRAME.away, Math.max(...xs) + FRAME.away];
  const [top, bottom] = [Math.min(...ys) - FRAME.away, Math.max(...ys) + FRAME.away];
  return { left, top, right, bottom };
}

function frameOf(outlines: readonly Outline[], width: number): Outline[] {
  const { left, top, right, bottom } = boundsOf(outlines);
  const half = width / 2;
  const side = (x0: number, y0: number, x1: number, y1: number): Outline => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  return [
    side(left - half, top - half, right + half, top + half),
    side(left - half, bottom - half, right + half, bottom + half),
    side(left - half, top + half, left + half, bottom - half),
    side(right - half, top + half, right + half, bottom - half),
  ];
}

const faintOn = (contrasts: readonly BlockContrast[], account: string) =>
  completeCheck(contrasts) ? tooFaint(contrasts.filter(c => c.account === account)) : [];

/** The frames for the HTML card, in its own coordinate system. */
export function previewFrames(contrasts: readonly BlockContrast[], account: string): Html[] {
  const faint = faintOn(contrasts, account);
  if (faint.length === 0) return [];
  const { mark, lines } = layCardWords(checkWords(account), 0, 0, CARD_VIEW.width);
  const ink = colour(TOKENS["--ink"]);
  return faint.map(({ block }) => {
    const outlines = block === "mark"
      ? markShapes(mark.x, mark.y, mark.size, { card: ink, chip: ink, island: ink, around: ink }).at(-1)!.outlines
      : lines.filter((line) => line.block === block).flatMap(lineOutlines);
    const { left, top, right, bottom } = boundsOf(outlines);
    return html`<rect x="${left}" y="${top}" width="${right - left}" height="${bottom - top}" data-block="${block}"/>`;
  });
}

/**
 * The card of `account` on a work, as the link preview of a card draws it
 * (card-image.ts), from the copy that is kept: the same image, and around
 * each block of words that cannot be read on this card a red frame.
 */
export async function previewOf(copy: Uint8Array, words: WordsOn, contrasts: readonly BlockContrast[], account: string): Promise<Uint8Array> {
  const picture = await readPng(copy, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
  const faint = new Set(faintOn(contrasts, account).map((c) => c.block));
  const points = new Map<WordBlock, Outline[]>();
  const canvas = drawCardImage(
    { words: checkWords(account), face: faceOf(words), over: "none", picture },
    { drawn: (block, outlines) => faint.has(block) && points.set(block, [...(points.get(block) ?? []), ...outlines]) },
  );
  // All of the white first: two blocks close to each other have frames that meet.
  for (const outlines of points.values()) canvas.fill(frameOf(outlines, FRAME.around), colour(TOKENS["--bg"]));
  for (const outlines of points.values()) canvas.fill(frameOf(outlines, FRAME.line), colour(TOKENS["--you"]));
  return png(canvas);
}
