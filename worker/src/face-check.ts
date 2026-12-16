// Whether the card's words can be read on a face that is a picture
// (design/DESIGN.md, 島民證明卡, 卡面的規格; #687, 定了的, 7): the check a face
// passes before it is listed (faces.ts).
//
// The card is drawn as the link preview draws it (pages/card-image.ts), the
// face with its shade and no words, once for a short account and once for
// one of 30 characters, the longest Threads has: a long account is written
// smaller and goes across the card's lower edge. Then, for every character
// that would be written and for the island of the mark, the contrast
// between the colour it is written in and what is under it: the WCAG
// contrast ratio (https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio) of the
// colour and the mean of what the character's own shape covers, each pixel
// by how much of it is covered, as relative luminance. The least of a
// block's characters is the block's; every block must come to CONTRAST_LEAST.
//
// CONTRAST_LEAST is 3 (#922): what WCAG 2 asks of large text and of the
// graphics of an interface, and less than the 4.5 it asks of text of an
// ordinary size. On a phone the account is large text; the ordinal, the day
// and the sentence are small, and at 3 they do not meet WCAG's level AA.
// That is this card's trade, written in design/DESIGN.md (無障礙): 4.5 had
// the sky of a picture of daytime darkened until it looked wrong. What the
// card says is therefore also said outside its picture, in the page's own
// words and to a screen reader.
//
// The mean under one character, not the darkest or lightest pixel under it:
// a picture has grain, and one pixel in a stroke does not make a character
// unreadable; a character half of which is on something as light as itself
// comes out near the middle and fails.
import contract from "../../design/face-contract.json" with { type: "json" };
import { parseDay } from "iamreal-protocol/date.ts";
import { REVERSED_MARK, TOKENS, type WordBlock, drawCardWords, pictureBackgrounds } from "./pages/card-image.ts";
import { type CardWords, type PictureFace, shadeUnderWords } from "./pages/proof-card.ts";
import { type Canvas, type Outline, type Pixels, colour } from "./raster.ts";

/** The least contrast between the card's words and the face: 3, under the 4.5 that WCAG's level AA asks of small text (above). */
export const CONTRAST_LEAST = contract.contrastMinimumRatio;

/** The two accounts the words are measured with: the examples' short one, and one of 30 characters. */
export const CHECK_ACCOUNTS = ["alice", "the.longest_threads.username30"] as const;

/** The ordinal and the day they are measured with: an ordinal of seven digits, wider at the top right than any the proof log will have for long. */
const CHECK_ORDINAL = 1_234_567;
const CHECK_DAY = parseDay("2026-12-02")!;

/** The blocks, in the order they are reported. */
export const WORD_BLOCKS: readonly WordBlock[] = ["mark", "name", "ordinal", "signed", "say", "account"];

/** The least contrast found in one block, and with which of the accounts. */
export interface BlockContrast {
  readonly block: WordBlock;
  readonly account: string;
  /** The contrast ratio, 1 to 21. */
  readonly contrast: number;
}

/** Both fixed accounts must have a reading for every block before taking minima. */
export function completeCheck(results: readonly BlockContrast[] | undefined): results is readonly BlockContrast[] {
  return Array.isArray(results) && results.length === CHECK_ACCOUNTS.length * WORD_BLOCKS.length &&
    CHECK_ACCOUNTS.every(account => WORD_BLOCKS.every(block =>
      results.some(c => c?.account === account && c.block === block && Number.isFinite(c.contrast) && c.contrast >= 1)));
}

/** The relative luminance of an sRGB colour (WCAG). */
function luminance(r: number, g: number, b: number): number {
  const linear = (v: number): number => (v <= 0.04045 * 255 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The contrast ratio of two relative luminances. */
const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The words a card of this account is measured with, and drawn with where the measure is shown (studio/src/picture.ts). */
export const checkWords = (account: string): CardWords => ({ account, checkedOn: CHECK_DAY, ordinal: CHECK_ORDINAL });

/** The least contrast of each block of one account's card on its rendered background: one entry a block, in the order of WORD_BLOCKS. */
function accountContrast(face: PictureFace, canvas: Canvas, account: string): BlockContrast[] {
  const ink = colour(face.ink === "dark" ? TOKENS["--ink"] : TOKENS["--bg"]);
  const island = face.ink === "dark" ? ink : colour(REVERSED_MARK.island);
  const least = new Map<WordBlock, BlockContrast>();
  const shapes: { block: WordBlock; outlines: readonly Outline[] }[] = [];
  drawCardWords(checkWords(account), face, "none", undefined, (block, outlines) => shapes.push({ block, outlines }));
  for (const { block, outlines } of shapes) {
    let [sum, covered] = [0, 0];
    canvas.under(outlines, (r, g, b, cover) => {
      sum += luminance(r, g, b) * cover;
      covered += cover;
    });
    // A shape that covers nothing (a space) has nothing to be read.
    if (covered === 0) continue;
    const written = block === "mark" ? island : ink;
    const contrast = ratio(luminance(written[0], written[1], written[2]), sum / covered);
    const before = least.get(block);
    if (before === undefined || contrast < before.contrast) least.set(block, { block, account, contrast });
  }
  return WORD_BLOCKS.map((block) => least.get(block)!);
}

/** Of the contrasts of several accounts' cards, the least of each block, in the order of WORD_BLOCKS; of two that are the same, the one that comes first. */
export const leastOf = (contrasts: readonly BlockContrast[]): BlockContrast[] => WORD_BLOCKS.map((block) => contrasts.filter((c) => c.block === block).reduce((least, c) => (c.contrast < least.contrast ? c : least)));

/** The contrast for each face, with each of the fixed accounts. Reuse an unshaded background for both ink colours. */
export function contrastsForFaces(faces: readonly PictureFace[], picture: Pixels): BlockContrast[][] {
  const background = pictureBackgrounds(picture, "none");
  let unshaded: Canvas | undefined;
  return faces.map((face) => {
    const canvas = shadeUnderWords(face) === "none" ? (unshaded ??= background(face)) : background(face);
    return CHECK_ACCOUNTS.flatMap((account) => accountContrast(face, canvas, account));
  });
}

export const contrastsOf = (face: PictureFace, picture: Pixels): BlockContrast[] => contrastsForFaces([face], picture)[0]!;

/**
 * The least contrast of each block of the card's words on `face`, whose
 * picture is `picture`: one entry a block, in the order of WORD_BLOCKS.
 */
export function faceContrast(face: PictureFace, picture: Pixels): BlockContrast[] {
  const readings = contrastsOf(face, picture);
  if (!completeCheck(readings)) throw new Error("incomplete contrast measurement");
  return leastOf(readings);
}

/** The blocks of `contrasts` that do not come to CONTRAST_LEAST. */
export const tooFaint = (contrasts: readonly BlockContrast[]): BlockContrast[] => contrasts.filter((c) => !Number.isFinite(c.contrast) || c.contrast < CONTRAST_LEAST);

/** A measured contrast as a page writes it: two places, cut and not rounded, so that 2.996 is not written as the 3.00 it does not come to. */
export const contrastShown = (contrast: number): string => (Math.floor(contrast * 100) / 100).toFixed(2);
