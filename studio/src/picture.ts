// The picture of a work (#769): what is taken of the file a designer
// uploads, how its words are measured, and the card it is shown on. What a
// face is taken as, the check of the contrast and the drawing of the card
// are the back end's own (worker/src/png-read.ts, face-check.ts,
// pages/card-image.ts), the same source in both Workers: what passes here
// passes there.
//
// The file itself is never kept. Its pixels are read and written again as a
// new PNG (raster.ts, `png`), which holds a size and pixels and nothing
// else: whatever else the file held (text, a place, a profile, bytes after
// its end) is gone, whether this code knows of it or not.
import { type BlockContrast, checkWords, contrastsOf, tooFaint } from "../../worker/src/face-check.ts";
import { pageCopyOf, thumbnailOf } from "../../worker/src/face-copies.ts";
import { FACE_HEIGHT, FACE_WIDTH, PAGE_COPY_HEIGHT, PAGE_COPY_WIDTH } from "../../worker/src/face-list.ts";
import { TOKENS, type WordBlock, drawCardImage } from "../../worker/src/pages/card-image.ts";
import type { PictureFace } from "../../worker/src/pages/proof-card.ts";
import { type PngRefusal, PngRefused, readPng } from "../../worker/src/png-read.ts";
import { type Outline, type Pixels, colour, png, roundLine } from "../../worker/src/raster.ts";
import type { Pictures, WordsOn } from "./work.ts";

/** A work as the drawing takes a face: of the list's fields only how its words are drawn is drawn. */
const faceOf = ({ ink, shade }: WordsOn): PictureFace => ({ name: "work", ink, shade, sha256: "", listed: { name: "", credit: "", creditUrl: "" } });

/** What is kept of an uploaded file, and its words measured as `words` says; or why it is not taken. */
export async function takePicture(file: Uint8Array, words: WordsOn): Promise<{ pictures: Pictures; pixels: Pixels; contrasts: BlockContrast[] } | PngRefusal> {
  let pixels: Pixels;
  try {
    pixels = await readPng(file, FACE_WIDTH, FACE_HEIGHT);
  } catch (e) {
    if (e instanceof PngRefused) return e.why;
    throw e;
  }
  return { pictures: { whole: await png(pixels), copy: await pageCopyOf(pixels), thumbnail: await thumbnailOf(pixels) }, pixels, contrasts: measure(pixels, words) };
}

/** The contrast of every block of words on a picture, with each account. */
export const measure = (pixels: Pixels, words: WordsOn): BlockContrast[] => contrastsOf(faceOf(words), pixels);

/** The same, of the whole picture that is kept. */
export const measureKept = async (whole: Uint8Array, words: WordsOn): Promise<BlockContrast[]> => measure(await readPng(whole, FACE_WIDTH, FACE_HEIGHT), words);

/** How far the frame of a block is from its words, and how wide its line and the white around the line are, in pixels of the image. */
const FRAME = { away: 8, line: 3, around: 7 } as const;

/**
 * The card of `account` on a work, as the link preview of a card draws it
 * (card-image.ts), from the copy that is kept: the same image, and around
 * each block of words that cannot be read on this card a red frame.
 */
export async function previewOf(copy: Uint8Array, words: WordsOn, contrasts: readonly BlockContrast[], account: string): Promise<Uint8Array> {
  const picture = await readPng(copy, PAGE_COPY_WIDTH, PAGE_COPY_HEIGHT);
  const faint = new Set(tooFaint(contrasts.filter((c) => c.account === account)).map((c) => c.block));
  const points = new Map<WordBlock, Outline[]>();
  const canvas = drawCardImage(
    { words: checkWords(account), face: faceOf(words), over: "none", picture },
    { drawn: (block, outlines) => faint.has(block) && points.set(block, [...(points.get(block) ?? []), ...outlines]) },
  );
  for (const outlines of points.values()) {
    const all = outlines.flat();
    const [left, right] = [Math.min(...all.map((p) => p.x)) - FRAME.away, Math.max(...all.map((p) => p.x)) + FRAME.away];
    const [top, bottom] = [Math.min(...all.map((p) => p.y)) - FRAME.away, Math.max(...all.map((p) => p.y)) + FRAME.away];
    const round = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }, { x: left, y: top }];
    canvas.fill(roundLine(round, FRAME.around), colour(TOKENS["--bg"]));
    canvas.fill(roundLine(round, FRAME.line), colour(TOKENS["--you"]));
  }
  return png(canvas);
}
