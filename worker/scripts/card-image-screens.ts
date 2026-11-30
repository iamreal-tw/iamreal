// Writes the two examples of the link preview's image of a card into
// design/screens/ (design/copy/proof-page.md, section 7, 預覽圖), drawn by
// src/pages/card-image.ts with the copy's example values: @alice, last
// checked 2026-11-06, the 128th card (proof-og-image.png); and the same
// card last checked 2026-08-01, more than three months before
// (proof-og-image-over.png). Run it by hand after the drawing changes:
//
//   node --experimental-strip-types scripts/card-image-screens.ts
//
// test/card-image.test.ts checks that their pixels are the drawing's.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDay } from "iamreal-protocol/date.ts";
import { type CardImage, cardImagePng } from "../src/pages/card-image.ts";
import { ISLAND_FACE } from "../src/pages/proof-card.ts";

const SCREENS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "design", "screens");

/** Each example's file in design/screens/, and what it draws. */
export const CARD_IMAGE_SCREENS: Readonly<Record<string, CardImage>> = {
  "proof-og-image.png": { words: { account: "alice", checkedOn: parseDay("2026-11-06")!, ordinal: 128 }, face: ISLAND_FACE, over: "none" },
  "proof-og-image-over.png": { words: { account: "alice", checkedOn: parseDay("2026-08-01")!, ordinal: 128 }, face: ISLAND_FACE, over: "three-months" },
};
export const screenPath = (file: string): string => join(SCREENS, file);

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [file, image] of Object.entries(CARD_IMAGE_SCREENS)) writeFileSync(screenPath(file), await cardImagePng(image));
}
